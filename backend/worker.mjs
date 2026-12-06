// Separate Worker: never installs or changes the existing bot webhook.
const ORIGIN='https://srakich777.github.io';
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
async function key(bytes){return crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function sign(k,s){return crypto.subtle.sign('HMAC',k,enc.encode(s));}
export async function authenticate(raw,token,now=Math.floor(Date.now()/1000)){
 if(typeof raw!=='string'||raw.length>16384||!token)return null;
 try{
  const p=new URLSearchParams(raw),seen=new Set();
  for(const [k] of p){if(seen.has(k))return null;seen.add(k);}
  const hash=p.get('hash'),date=p.get('auth_date');
  if(!/^[a-f0-9]{64}$/i.test(hash||'')||!/^\d+$/.test(date||''))return null;
  const age=now-Number(date);if(age< -60||age>86400)return null;
  const check=[...p.entries()].filter(([k])=>k!=='hash').sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0).map(([k,v])=>k+'='+v).join('\n');
  const secret=await sign(await key(enc.encode('WebAppData')),token);
  const bytes=Uint8Array.from(hash.match(/../g),x=>parseInt(x,16));
  if(!await crypto.subtle.verify('HMAC',await key(secret),bytes,enc.encode(check)))return null;
  const user=JSON.parse(p.get('user')||'null');
  return Number.isSafeInteger(user?.id)&&user.id>0?String(user.id):null;
 }catch{return null;}
}
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin','X-Content-Type-Options':'nosniff'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const day=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const ago=(today,n)=>new Date(Date.parse(today+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
async function touch(db,id,today){await db.batch([q(db,'UPDATE users SET last_day=? WHERE uid=?',today,id),q(db,'INSERT OR IGNORE INTO activity(uid,day) SELECT uid,? FROM users WHERE uid=?',today,id)]);}
// HyperLogLog: store only aggregate register maxima, never per-account hashes.
const HLL_BITS=12,HLL_SIZE=1<<HLL_BITS;
export function sketchRegister(bytes){
 const bucket=(bytes[0]<<4)|(bytes[1]>>>4);
 let rank=1;for(let bit=HLL_BITS;bit<bytes.length*8;bit++){if(bytes[bit>>>3]&(128>>(bit&7)))break;rank++;}
 return {bucket,rank};
}
export function estimateUnique(rows){
 const regs=new Uint8Array(HLL_SIZE);
 for(const row of rows)if(Number.isInteger(row.bucket)&&row.bucket>=0&&row.bucket<HLL_SIZE&&Number.isInteger(row.rank)&&row.rank>0&&row.rank<=245)regs[row.bucket]=Math.max(regs[row.bucket],row.rank);
 let zeros=0,sum=0;for(const r of regs){if(!r)zeros++;sum+=2**(-r);}
 let estimate=(0.7213/(1+1.079/HLL_SIZE))*HLL_SIZE*HLL_SIZE/sum;
 if(zeros&&estimate<=2.5*HLL_SIZE)estimate=HLL_SIZE*Math.log(HLL_SIZE/zeros);
 return Math.max(0,Math.round(estimate));
}
async function stats(db,today,days=30){
 const week=ago(today,6),month=ago(today,29);
 const [total,active,newUsers,clicks,found,history]=await db.batch([
 q(db,'SELECT count(*) AS n FROM users'),
 q(db,'SELECT count(*) AS n FROM activity WHERE day=?',today),
 q(db,'SELECT coalesce(sum(first_day=?),0) AS today,coalesce(sum(first_day>=?),0) AS week,coalesce(sum(first_day>=?),0) AS month FROM users',today,week,month),
 q(db,'SELECT count(*) AS n FROM clicks'),
 q(db,'SELECT count(*) AS n FROM users WHERE found=1'),
 q(db,'SELECT day,count(*) AS n FROM activity WHERE day>=? GROUP BY day ORDER BY day',month)
 ]);
 const since=ago(today,days-1);
 const [events,series,employers,uniqueRange,uniqueToday,uniqueAll,metricSeries]=await db.batch([
 q(db,'SELECT kind,sum(n) AS n FROM aggregate_daily WHERE day>=? GROUP BY kind',since),
 q(db,"SELECT day,n FROM aggregate_daily WHERE kind='open' AND day>=? ORDER BY day",since),
 q(db,"SELECT company,sum(CASE WHEN kind='view' THEN n ELSE 0 END) AS views,sum(CASE WHEN kind='apply' THEN n ELSE 0 END) AS applies FROM aggregate_employer WHERE day>=? GROUP BY company ORDER BY views DESC,applies DESC LIMIT 10",since),
 q(db,'SELECT bucket,max(rank) AS rank FROM aggregate_unique WHERE day>=? AND day<=? GROUP BY bucket',since,today),
 q(db,'SELECT bucket,rank FROM aggregate_unique WHERE day=?',today),
 q(db,"SELECT bucket,rank FROM aggregate_unique WHERE day='all'"),
 q(db,"SELECT day,kind,n FROM aggregate_daily WHERE day>=? AND day<=? ORDER BY day",since,today)
 ]);
 // Query each day's sketch via grouped D1 batch: at most 30 small result sets.
 const calendar=Array.from({length:days},(_,i)=>ago(today,days-1-i));
 const dailySketches=await db.batch(calendar.map(d=>q(db,'SELECT bucket,rank FROM aggregate_unique WHERE day=?',d)));
 const dailyUnique=calendar.map((day,i)=>({day,n:estimateUnique(dailySketches[i].results)}));
 const aggregate={open:0,view:0,apply:0};for(const row of events.results)if(Object.hasOwn(aggregate,row.kind))aggregate[row.kind]=row.n;
 return {total:total.results[0].n,activeToday:active.results[0].n,newUsers:newUsers.results[0],clicks:clicks.results[0].n,found:found.results[0].n,history:history.results,today,days,aggregate,aggregateHistory:series.results,metricHistory:{open:series.results,view:metricSeries.results.filter(r=>r.kind==='view').map(({day,n})=>({day,n})),apply:metricSeries.results.filter(r=>r.kind==='apply').map(({day,n})=>({day,n})),unique:dailyUnique},employers:employers.results,unique:{period:estimateUnique(uniqueRange.results),today:estimateUnique(uniqueToday.results),all:estimateUnique(uniqueAll.results)}};
}
// Owner-only reports. No subscriber IDs or credentials added to D1.
const REPORT_CRON='0 6 * * *';
export function reportDate(time=Date.now()){return ago(new Date(time+3*3600000).toISOString().slice(0,10),1);}
export async function makeReport(db,date,test=false){
 const [events,sketch,found,top]=await db.batch([
 q(db,'SELECT kind,n FROM aggregate_daily WHERE day=?',date),
 q(db,'SELECT bucket,rank FROM aggregate_unique WHERE day=?',date),
 q(db,'SELECT count(*) AS n FROM users WHERE found=1'),
 q(db,"SELECT company,n FROM aggregate_employer WHERE day=? AND kind='view' ORDER BY n DESC,company LIMIT 3",date)
 ]);
 const counts={open:0,view:0,apply:0};for(const r of events.results)if(Object.hasOwn(counts,r.kind))counts[r.kind]=r.n;
 return [test?'🧪 Вахта · тестовый отчёт':'📊 Вахта · ежедневный отчёт',
 'За '+date.split('-').reverse().join('.')+' (МСК)','',
 'Уникальных аккаунтов: ≈ '+estimateUnique(sketch.results),
 'Запусков: '+counts.open,'Просмотров вакансий: '+counts.view,'Переходов к отклику: '+counts.apply,
 'Нашли практику (всего, самоотчёт): '+found.results[0].n,
 ...(top.results.length?['','Популярные работодатели:',...top.results.map((r,i)=>(i+1)+'. '+r.company+' — '+r.n)]:[]),
 '', 'Уникальные аккаунты — приблизительная оценка.'].join('\n');
}
async function sendReport(env,date,test=false,send=fetch){
 if(!env.DB||!env.BOT_TOKEN||!/^\d+$/.test(String(env.ADMIN_ID||'').trim()))throw Error('report_not_configured');
 const message=await makeReport(env.DB,date,test);
 const db=env.DB,reportKey=(test?'test:':'daily:')+(test?day():date);
 await db.prepare('CREATE TABLE IF NOT EXISTS report_delivery (report_key TEXT PRIMARY KEY, status TEXT NOT NULL, created_at INTEGER NOT NULL)').run();
 // Atomic reservation prevents concurrent deliveries and repeated test taps.
 const claim=await q(db,"INSERT OR IGNORE INTO report_delivery(report_key,status,created_at) VALUES(?,'sending',?)",reportKey,Date.now()).run();
 if(claim.meta.changes!==1)return {ok:true,duplicate:true};
 let response,payload;
 try{
  response=await send('https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:String(env.ADMIN_ID).trim(),text:message}),signal:AbortSignal.timeout(10000),redirect:'error'});
  payload=await response.json();
 }catch{
  // Ambiguous delivery: do not automatically resend and risk duplicate messages.
  await q(db,"UPDATE report_delivery SET status='unknown' WHERE report_key=?",reportKey).run();
  throw Error('telegram_delivery_unknown');
 }
 if(!response.ok||payload?.ok!==true){
  // Explicit Telegram rejection permits a later retry; never log token or body.
  if(payload?.ok===false)await q(db,'DELETE FROM report_delivery WHERE report_key=?',reportKey).run();
  else await q(db,"UPDATE report_delivery SET status='unknown' WHERE report_key=?",reportKey).run();
  throw Error('telegram_rejected');
 }
 await q(db,"UPDATE report_delivery SET status='sent' WHERE report_key=?",reportKey).run();
 return {ok:true,duplicate:false};
}
export default {async scheduled(event,env){
 if(event.cron!==REPORT_CRON)return;
 await sendReport(env,reportDate(event.scheduledTime));
},async fetch(req,env){
 if(req.headers.get('Origin')!==ORIGIN)return reply({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'method'},405);
 if(!env.DB||!env.BOT_TOKEN||!env.ADMIN_ID||!env.ANALYTICS_KEY)return reply({error:'not_configured'},503);
 const route=new URL(req.url).pathname;
 try{
  if(!['/session','/consent','/click','/found','/stats','/event','/report-test'].includes(route))return reply({error:'not_found'},404);
  if(Number(req.headers.get('Content-Length')||0)>20000)return reply({error:'size'},413);
  const raw=await req.text();if(raw.length>20000)return reply({error:'size'},413);
  let body;try{body=JSON.parse(raw);}catch{return reply({error:'json'},400);}
  const telegramId=await authenticate(body?.initData,env.BOT_TOKEN);
  if(!telegramId)return reply({error:'unauthorized'},401);
  const admin=telegramId===String(env.ADMIN_ID).trim();
  if(route==='/stats')return admin?reply(await stats(env.DB,day(),body.days===7?7:30)):reply({error:'forbidden'},403);
  if(route==='/report-test'){
   if(!admin)return reply({error:'forbidden'},403);
   try{return reply(await sendReport(env,day(),true));}catch{return reply({error:'report_failed'},502);}
  }
  // Aggregate events: authenticate transiently, but never store a user identifier in these tables.
  if(route==='/event'){
   const kind=body.kind,company=typeof body.company==='string'?body.company.trim():'';
   if(!['open','view','apply'].includes(kind))return reply({error:'invalid_event'},400);
   if(kind!=='open'&&(!company||company.length>180||/[\u0000-\u001f\u007f]/.test(company)))return reply({error:'invalid_company'},400);
   const today=day(),db=env.DB;
   const statements=[q(db,'INSERT INTO aggregate_daily(day,kind,n) VALUES(?,?,1) ON CONFLICT(day,kind) DO UPDATE SET n=n+1',today,kind)];
   if(kind==='open'){
    const hash=new Uint8Array(await sign(await key(enc.encode(env.ANALYTICS_KEY)),'vakhta-hll-v1:'+telegramId));
    const {bucket,rank}=sketchRegister(hash);
    for(const period of [today,'all'])statements.push(q(db,'INSERT INTO aggregate_unique(day,bucket,rank) VALUES(?,?,?) ON CONFLICT(day,bucket) DO UPDATE SET rank=max(rank,excluded.rank)',period,bucket,rank));
   }
   if(kind!=='open')statements.push(q(db,'INSERT INTO aggregate_employer(day,company,kind,n) VALUES(?,?,?,1) ON CONFLICT(day,company,kind) DO UPDATE SET n=n+1',today,company,kind));
   await db.batch(statements);return reply({ok:true});
  }
  const uid=hex(await sign(await key(enc.encode(env.ANALYTICS_KEY)),'vakhta:'+telegramId));
  const today=day(),db=env.DB;
  if(route==='/consent'){
   if(typeof body.enabled!=='boolean')return reply({error:'invalid'},400);
   if(body.enabled){await q(db,'INSERT OR IGNORE INTO users(uid,first_day,last_day) VALUES(?,?,?)',uid,today,today).run();await touch(db,uid,today);}
   else await db.batch([q(db,'DELETE FROM clicks WHERE uid=?',uid),q(db,'DELETE FROM activity WHERE uid=?',uid),q(db,'DELETE FROM users WHERE uid=?',uid)]);
   return reply({admin,consented:body.enabled,found:body.enabled?Boolean((await q(db,'SELECT found FROM users WHERE uid=?',uid).first())?.found):false});
  }
  const user=await q(db,'SELECT found FROM users WHERE uid=?',uid).first();
  if(route==='/session'){if(user)await touch(db,uid,today);return reply({admin,consented:!!user,found:!!user?.found});}
  if(!user)return reply({error:'consent_required'},403);
  if(route==='/click'){
   if(typeof body.jobId!=='string'||!/^tracker-[a-zA-Z0-9_-]{1,100}$/.test(body.jobId))return reply({error:'invalid_job'},400);
   await q(db,'INSERT OR IGNORE INTO clicks(uid,job_id,day) SELECT uid,?,? FROM users WHERE uid=?',body.jobId,today,uid).run();
   return reply({ok:true});
  }
  if(route==='/found'){
   if(typeof body.found!=='boolean')return reply({error:'invalid'},400);
   await q(db,'UPDATE users SET found=? WHERE uid=?',Number(body.found),uid).run();return reply({ok:true,found:body.found});
  }
  return reply({error:'not_found'},404);
 }catch{return reply({error:'server_error'},500);}
}};
