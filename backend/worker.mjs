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
export async function makeReport(db,date,test=false,notification=null){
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
 ...(notification?['','🔔 Подписчики уведомлений сейчас: '+notification.active,...(notification.dayTracked?['Подписок за день: '+notification.joins,'Отписок за день: '+notification.leaves,'Сообщений подписчикам принято Telegram: '+notification.sent]:['История подписок за этот день ещё не велась.'])]:[]),
 ...(top.results.length?['','Популярные работодатели:',...top.results.map((r,i)=>(i+1)+'. '+r.company+' — '+r.n)]:[]),
 '', 'Уникальные аккаунты — приблизительная оценка.'].join('\n');
}
// Compatible with earlier Workers runtimes: never follow redirects containing a bot token.
function safeErrorType(e){return ['TypeError','TimeoutError','AbortError','SyntaxError','Error'].includes(e?.name)?e.name:'OtherError';}
export async function fetchNoRedirect(url,options={},send=fetch){
 const res=await send(url,{...options,redirect:'manual'});
 if(res.status>=300&&res.status<400)throw Error('upstream_redirect');
 return res;
}
async function sendReport(env,date,test=false,send=fetch){
 if(!env.DB||!env.BOT_TOKEN||!/^\d+$/.test(String(env.ADMIN_ID||'').trim()))throw Error('report_not_configured');
 let notification=null;try{notification=await notificationReport(env.DB,date,String(env.ADMIN_ID).trim());}catch(e){console.warn('Subscription report counters unavailable',safeErrorType(e));}
 const message=await makeReport(env.DB,date,test,notification);
 const db=env.DB,reportKey=(test?'test:':'daily:')+(test?day():date);
 await db.prepare('CREATE TABLE IF NOT EXISTS report_delivery (report_key TEXT PRIMARY KEY, status TEXT NOT NULL, created_at INTEGER NOT NULL)').run();
 // Atomic reservation prevents concurrent deliveries and repeated test taps.
 const claim=await q(db,"INSERT OR IGNORE INTO report_delivery(report_key,status,created_at) VALUES(?,'sending',?)",reportKey,Date.now()).run();
 if(claim.meta.changes!==1){
  const previous=await q(db,'SELECT status FROM report_delivery WHERE report_key=?',reportKey).first();
  if(previous?.status!=='sent')throw Error('report_previous_'+(previous?.status==='unknown'?'unknown':'pending'));
  return {ok:true,duplicate:true};
 }
 let response,payload;
 try{
  response=await fetchNoRedirect('https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:String(env.ADMIN_ID).trim(),text:message}),signal:AbortSignal.timeout(10000)},send);
  payload=await response.json();
 }catch(e){
  console.warn('Report transport failed',safeErrorType(e),e?.message==='upstream_redirect'?'redirect':'transport_or_decode');
  // Ambiguous delivery: do not automatically resend and risk duplicate messages.
  await q(db,"UPDATE report_delivery SET status='unknown' WHERE report_key=?",reportKey).run();
  throw Error('telegram_delivery_unknown');
 }
 if(!response.ok||payload?.ok!==true){
  console.warn('Report Telegram rejection',response.status,Number(payload?.error_code)||0);
  // Explicit Telegram rejection permits a later retry; never log token or body.
  if(payload?.ok===false)await q(db,'DELETE FROM report_delivery WHERE report_key=?',reportKey).run();
  else await q(db,"UPDATE report_delivery SET status='unknown' WHERE report_key=?",reportKey).run();
  throw Error('telegram_rejected');
 }
 await q(db,"UPDATE report_delivery SET status='sent' WHERE report_key=?",reportKey).run();
 return {ok:true,duplicate:false};
}

const VACANCY_CRON='*/15 * * * *';
const CATALOG_URL='https://raw.githubusercontent.com/srakich777/vakhta-mini/main/data/catalog.json';
const MINI_URL='https://srakich777.github.io/vakhta-mini/';
const INITIAL_IDS=["tracker-0dbf9ccf8a7ba8f1","tracker-ae12bf2fee30cc7f","tracker-edfe0055074692fe","tracker-14b621347fb50da2","tracker-74b3668d81acb3bc","tracker-9290ca52625846ca","tracker-b4c8057a87cc15f3","tracker-f4591b4037d352a6","tracker-49e41901ab86fd2b","tracker-e88178c65b771c8f","tracker-db2783d1dde85cfa","tracker-472bd56612fecfcc","tracker-48649190c5b89748","tracker-7232e2f3d0a81559","tracker-0873c177e7d8389e","tracker-549f78c7b3f18274","tracker-c56250c615acaaa4","tracker-ff2bd1b2db1abde4","tracker-74e9fd5f96edf3fc","tracker-5653327eddd247e8","tracker-7aa2521cd6c18efc","tracker-7bf554df329261ca","tracker-e66aa5f6805e7cec","tracker-b4d0d8763be53e4e","tracker-778e5a3f0ae58305","tracker-4a31eb7f913293e4","tracker-0c4da3b519afbd1f","tracker-86a4b532fb91251e","tracker-a5284b25f3e177c3","tracker-c23b043a1498850a","tracker-98c3d32bed55c845","tracker-754352b8e8eeb870","tracker-9ca5433e9ddacbac","tracker-604a943c52062be6","tracker-2d96b2a4342c260d","tracker-fb6897c661d45d7b","tracker-413b1c9ec2d6be85","tracker-99d8c310ac1bb65a","tracker-4a055ed8ccfa5348","tracker-446673eaf9c24361","tracker-590a2faf543923d3","tracker-c0d12d9b702178a1","tracker-310edded2caaa863","tracker-ccab51412ab6516b","tracker-28eac17e1d8a1793","tracker-8512f5f0e2d9e6fa","tracker-00b42e224ad39fb4","tracker-2c6ad0ac088a73ec","tracker-0433894141753017","tracker-e77bb0a50f38df84","tracker-d8bd100e075e9dbf","tracker-5764c875700a6b62","tracker-767da2d090abfe2b","tracker-251b7e9579514163","tracker-5da48ff8512280a8","tracker-ae214a74ecc0726f","tracker-a94ad1d38772b32c","tracker-2c4e9922dc6a074d","tracker-c6d83ae0f993217b","tracker-f9ecd8b89847ac5b","tracker-98e7f102408b8484","tracker-4605f766f3c09825","tracker-f2bcd836766da849","tracker-0ac2ff1c7f4ed952"];
const TYPES={confirmed:'Подтверждённая практика',unconfirmed:'Практика (без подтверждения бригады)',vacancy:'Вакансия помбура',adjacent:'Смежная вакансия'};
async function notifySchema(db){
 await db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS notify_subscribers (chat_id TEXT PRIMARY KEY, country TEXT NOT NULL, region TEXT NOT NULL, category TEXT NOT NULL, experience TEXT NOT NULL, paid INTEGER NOT NULL, consent_at INTEGER NOT NULL)'),
 db.prepare('CREATE TABLE IF NOT EXISTS notify_seen (id TEXT PRIMARY KEY)'),
 db.prepare('CREATE TABLE IF NOT EXISTS notify_meta (name TEXT PRIMARY KEY)'),
 db.prepare("CREATE TABLE IF NOT EXISTS notify_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0)"),
 db.prepare('CREATE INDEX IF NOT EXISTS notify_pending ON notify_outbox(status,next_at,id)'),
 db.prepare('CREATE TABLE IF NOT EXISTS notify_analytics_daily (day TEXT PRIMARY KEY, joins INTEGER NOT NULL DEFAULT 0, leaves INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0)'),
 db.prepare('CREATE TABLE IF NOT EXISTS notify_analytics_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)'),
 q(db,"INSERT OR IGNORE INTO notify_analytics_meta(name,value) VALUES('started_day',?)",day())
 ]);
}
// Aggregate subscription events only. No chat identifiers in analytics tables.
// D1 batch is transactional; existence is evaluated before changing the subscriber row.
const notifyCounter=(db,kind,date,conditionSql,...args)=>{
 if(!['joins','leaves','blocked','sent'].includes(kind))throw Error('invalid_counter');
 return q(db,`INSERT INTO notify_analytics_daily(day,${kind}) SELECT ?,1 WHERE ${conditionSql} ON CONFLICT(day) DO UPDATE SET ${kind}=${kind}+1`,date,...args);
};
export async function saveSubscription(db,telegramId,prefs,today=day(),now=Date.now()){
 await db.batch([
 notifyCounter(db,'joins',today,'NOT EXISTS(SELECT 1 FROM notify_subscribers WHERE chat_id=?)',telegramId),
 q(db,'INSERT INTO notify_subscribers(chat_id,country,region,category,experience,paid,consent_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(chat_id) DO UPDATE SET country=excluded.country,region=excluded.region,category=excluded.category,experience=excluded.experience,paid=excluded.paid',telegramId,prefs.country,prefs.region,prefs.category,prefs.experience,prefs.paid,now),
 q(db,"DELETE FROM notify_outbox WHERE chat_id=? AND status='pending'",telegramId)
 ]);
}
export async function removeSubscription(db,telegramId,blocked=false,today=day()){
 await db.batch([
 notifyCounter(db,blocked?'blocked':'leaves',today,'EXISTS(SELECT 1 FROM notify_subscribers WHERE chat_id=?)',telegramId),
 q(db,'DELETE FROM notify_subscribers WHERE chat_id=?',telegramId),
 q(db,'DELETE FROM notify_outbox WHERE chat_id=?',telegramId)
 ]);
}
export async function recordNotificationAccepted(db,row,admin,today=day()){
 const statements=[];
 // The outbox was claimed exclusively before sending; count only explicit Telegram ok=true.
 // If an unsubscribe removed the row during the network call, this still records the actual accepted message.
 if(row.chat_id!==admin)statements.push(notifyCounter(db,'sent',today,'1=1'));
 statements.push(q(db,'DELETE FROM notify_outbox WHERE id=?',row.id));
 await db.batch(statements);
}
const subscriptionCounts=r=>({joins:Number(r?.joins)||0,leaves:Number(r?.leaves)||0,blocked:Number(r?.blocked)||0,sent:Number(r?.sent)||0});
export async function notificationStats(db,today,days,admin){
 await notifySchema(db);
 const since=ago(today,days-1);
 const [active,meta,history,country,region,category,experience,paid]=await db.batch([
 q(db,'SELECT count(*) AS n FROM notify_subscribers WHERE chat_id<>?',admin),
 q(db,"SELECT value FROM notify_analytics_meta WHERE name='started_day'"),
 q(db,'SELECT day,joins,leaves,blocked,sent FROM notify_analytics_daily WHERE day>=? AND day<=? ORDER BY day',since,today),
 q(db,'SELECT country AS label,count(*) AS n FROM notify_subscribers WHERE chat_id<>? GROUP BY country ORDER BY n DESC,country LIMIT 10',admin),
 q(db,'SELECT country,region AS label,count(*) AS n FROM notify_subscribers WHERE chat_id<>? GROUP BY country,region ORDER BY n DESC,country,region LIMIT 10',admin),
 q(db,'SELECT category AS label,count(*) AS n FROM notify_subscribers WHERE chat_id<>? GROUP BY category ORDER BY n DESC,category',admin),
 q(db,'SELECT experience AS label,count(*) AS n FROM notify_subscribers WHERE chat_id<>? GROUP BY experience ORDER BY n DESC,experience',admin),
 q(db,'SELECT count(*) AS n FROM notify_subscribers WHERE chat_id<>? AND paid=1',admin)
 ]);
 const started=meta.results[0]?.value||today,series=history.results.filter(r=>r.day>=started).map(r=>({day:r.day,...subscriptionCounts(r)}));
 const totals=subscriptionCounts();for(const r of series)for(const k of Object.keys(totals))totals[k]+=r[k];
 return {active:active.results[0].n,started,days,today,totals,series,filters:{country:country.results,region:region.results,category:category.results,experience:experience.results,paid:paid.results[0].n}};
}
async function notificationReport(db,date,admin){
 await notifySchema(db);
 const [active,meta,counts]=await db.batch([
 q(db,'SELECT count(*) AS n FROM notify_subscribers WHERE chat_id<>?',admin),
 q(db,"SELECT value FROM notify_analytics_meta WHERE name='started_day'"),
 q(db,'SELECT joins,leaves,blocked,sent FROM notify_analytics_daily WHERE day=?',date)
 ]);
 return {active:active.results[0].n,dayTracked:date>=(meta.results[0]?.value||day()),...subscriptionCounts(counts.results[0])};
}
export function normalizeSubscription(body){
 const valid=v=>typeof v==='string'&&v.length<=200&&!/[\u0000-\u001f\u007f]/.test(v);
 const country=body.country??'',region=body.region??'',category=body.category??'',experience=body.experience??'';
 if(!valid(country)||!valid(region)||!['','practice','confirmed','unconfirmed','vacancy','adjacent'].includes(category)||!['','none','entry','required','unknown'].includes(experience)||typeof body.paid!=='boolean')return null;
 return {country,region,category,experience,paid:body.paid?1:0};
}
// Optional salary field. No inference from job schedule, payment status or country.
export function normalizeSalary(s){
 if(!s||typeof s!=='object')return null;
 const n=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e9?v:null;
 const min=n(s.min),max=n(s.max);
 if((min===null&&max===null)||(min!==null&&max!==null&&min>max)||!['RUB','USD','CAD','GBP','EUR','KZT','QAR','SAR','KWD','AED','NOK','AUD','OMR','BHD'].includes(s.currency))return null;
 const period=['month','rotation','hour','day','year','shift','unknown'].includes(s.period)?s.period:'unknown';
 const tax=['net','gross','unknown'].includes(s.tax)?s.tax:'unknown';
 const days=Number.isInteger(s.days)&&s.days>0&&s.days<=366?s.days:null;
 return {min,max,currency:s.currency,period,tax,days};
}
export function salaryText(s){
 s=normalizeSalary(s);if(!s)return null;
 const f=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v);
 const unit={RUB:'₽',USD:'USD',CAD:'CAD',GBP:'£',EUR:'€',KZT:'₸'}[s.currency]||s.currency;
 const amount=s.min!==null&&s.max!==null?(s.min===s.max?f(s.min):f(s.min)+'–'+f(s.max)):s.min!==null?'от '+f(s.min):'до '+f(s.max);
 const p=s.days?'за '+s.days+(s.period==='shift'?' рабочих смен':' рабочих дней'):({month:'за месяц',rotation:'за вахту',hour:'в час',day:'в день',year:'за год',shift:'за смену',unknown:'период не указан'}[s.period]);
 return {amount:amount+' '+unit,details:p+' · '+({net:'на руки',gross:'до вычета налогов',unknown:'налоги не указаны'}[s.tax])};
}

export function notificationCatalog(data){
 if(data?.schemaVersion!==1||!Array.isArray(data.items)||!data.items.length||data.items.length>1000)throw Error('catalog_invalid');
 const seen=new Set(),out=[];
 for(const r of data.items){
 if(r?.demo===true)continue;
 if(!r||!/^tracker-[a-zA-Z0-9_-]{1,100}$/.test(r.id||'')||seen.has(r.id)||!Object.hasOwn(TYPES,r.status)||!['title','company','region','country'].every(k=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=500))throw Error('catalog_invalid');
 seen.add(r.id);
 out.push({id:r.id,title:r.title.slice(0,200),company:r.company.slice(0,180),country:r.country,region:r.region,status:r.status,salary:normalizeSalary(r.salary),experience:['none','entry','required','unknown'].includes(r.experienceLevel)?r.experienceLevel:'unknown',paid:['paid','stated'].includes(r.compensationStatus)&&['confirmed','unconfirmed'].includes(r.status)?1:0});
 }
 if(!out.length)throw Error('catalog_empty');return out;
}
async function loadNotificationCatalog(){
 const res=await fetchNoRedirect(CATALOG_URL,{headers:{Accept:'application/json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
 if(!res.ok){console.warn('Catalog HTTP status',res.status);throw Error('catalog_http');}const raw=await res.text();if(raw.length>2000000)throw Error('catalog_size');return notificationCatalog(JSON.parse(raw));
}
async function enqueueVacancies(db,items,admin){
 const json=JSON.stringify(items),now=Date.now();
 // One D1 transaction: seed existing catalog once; enqueue only unseen IDs; then remember them.
 await db.batch([
 q(db,"INSERT OR IGNORE INTO notify_seen(id) SELECT value FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM notify_meta WHERE name='seeded-v1')",JSON.stringify(INITIAL_IDS)),
 db.prepare("INSERT OR IGNORE INTO notify_meta(name) VALUES('seeded-v1')"),
 q(db,`INSERT INTO notify_outbox(chat_id,payload,created_at,status)
 SELECT r.chat_id,json_group_array(json(j.value)),?,'pending'
 FROM (SELECT chat_id,country,region,category,experience,paid FROM notify_subscribers WHERE chat_id<>?
 UNION ALL SELECT ?,'','','','',0) r
 JOIN json_each(?) j ON (r.country='' OR r.country=json_extract(j.value,'$.country'))
 AND (r.region='' OR r.region=json_extract(j.value,'$.region'))
 AND (r.category='' OR r.category=json_extract(j.value,'$.status') OR (r.category='practice' AND json_extract(j.value,'$.status') IN ('confirmed','unconfirmed')))
 AND (r.experience='' OR r.experience=json_extract(j.value,'$.experience'))
 AND (r.paid=0 OR json_extract(j.value,'$.paid')=1)
 LEFT JOIN notify_seen s ON s.id=json_extract(j.value,'$.id')
 WHERE s.id IS NULL GROUP BY r.chat_id`,now,admin,admin,json),
 q(db,"INSERT OR IGNORE INTO notify_seen(id) SELECT json_extract(value,'$.id') FROM json_each(?)",json)
 ]);
}
const telegramEscape=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function vacancyMessage(items){
 const head=['🛢 <b>Вахта · новые предложения</b>','Новых в каталоге: '+items.length];
 const counts=Object.keys(TYPES).map(k=>[k,items.filter(x=>x.status===k).length]).filter(x=>x[1]);
 for(const [k,n] of counts)head.push(telegramEscape(TYPES[k])+': '+n);
 const blocks=[head.slice(0,2).join('\n'),head.slice(2).join('\n')].filter(Boolean);
 const footer='Откройте каталог, чтобы посмотреть условия.\nОтписка: Вахта → Уведомления.';
 let shown=0;
 for(const item of items.slice(0,5)){
  const v=salaryText(item.salary);
  const block=['<b>'+telegramEscape(item.company)+'</b>',telegramEscape(item.title),'📍 '+telegramEscape(item.country)+' · '+telegramEscape(item.region),telegramEscape(TYPES[item.status]||'Предложение'),...(v?['💰 <b>'+telegramEscape(v.amount)+'</b>','   '+telegramEscape(v.details)]:[])].join('\n');
  // Reserve space for the footer and omitted count; never cut an HTML tag or entity.
  if([...blocks,block,footer].join('\n\n').length>3800)break;
  blocks.push(block);shown++;
 }
 if(items.length>shown)blocks.push('Ещё предложений: '+(items.length-shown));
 blocks.push(footer);
 return blocks.join('\n\n');
}
async function deliverVacancies(env,admin){
 const db=env.DB,now=Date.now();
 await q(db,"DELETE FROM notify_outbox WHERE created_at<?",now-7*86400000).run();
 const pending=await q(db,"SELECT id,chat_id,payload,attempts FROM notify_outbox WHERE status='pending' AND next_at<=? ORDER BY (chat_id=?) DESC,id LIMIT 6",now,admin).all();
 for(const row of pending.results){
  // Claim only if still subscribed (owner is always eligible). Concurrent cron executions cannot both claim.
  const claim=await q(db,"UPDATE notify_outbox SET status='sending',attempts=attempts+1 WHERE id=? AND status='pending' AND (chat_id=? OR EXISTS(SELECT 1 FROM notify_subscribers s WHERE s.chat_id=notify_outbox.chat_id))",row.id,admin).run();
  if(claim.meta.changes!==1)continue;
  let res,payload;
  try{
   res=await fetchNoRedirect('https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:row.chat_id,text:vacancyMessage(JSON.parse(row.payload)),parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:'Открыть Вахту',web_app:{url:MINI_URL}}]]}}),signal:AbortSignal.timeout(10000)});
   payload=await res.json();
  }catch(e){console.warn('Vacancy transport failed',safeErrorType(e),e?.message==='upstream_redirect'?'redirect':'transport_or_decode');await q(db,"UPDATE notify_outbox SET status='unknown' WHERE id=?",row.id).run();continue;}
  if(res.ok&&payload?.ok===true){await recordNotificationAccepted(db,row,admin);continue;}
  const err=Number(payload?.error_code||res.status);console.warn('Vacancy Telegram rejection',res.status,err);
  if(payload?.ok===false&&(err===403||(err===400&&/chat not found/i.test(String(payload?.description||''))))&&row.chat_id!==admin){await removeSubscription(db,row.chat_id,true);continue;}
  if(payload?.ok===false&&(err===429||err>=500)&&row.attempts<2){const delay=Math.max(900000,Math.min(86400000,Number(payload?.parameters?.retry_after||0)*1000||0));await q(db,"UPDATE notify_outbox SET status='pending',next_at=? WHERE id=?",Date.now()+delay,row.id).run();}
  else await q(db,"UPDATE notify_outbox SET status='failed' WHERE id=?",row.id).run();
 }
}
async function pollVacancies(env){
 if(!env.DB||!env.BOT_TOKEN||!/^\d+$/.test(String(env.ADMIN_ID||'').trim()))throw Error('notify_not_configured');
 const admin=String(env.ADMIN_ID).trim();await notifySchema(env.DB);
 // A temporary source outage must not erase seen IDs or block previously queued messages.
 let items;
 try{items=await loadNotificationCatalog();}catch(e){console.warn('Vacancy catalog fetch failed',safeErrorType(e),['catalog_http','catalog_size','catalog_invalid','catalog_empty','upstream_redirect'].includes(e?.message)?e.message:'transport_or_decode');}
 if(items)try{await enqueueVacancies(env.DB,items,admin);console.info('Vacancy catalog checked',items.length);}catch(e){console.warn('Vacancy queue database failed',safeErrorType(e));}
 await deliverVacancies(env,admin);
}

export default {async scheduled(event,env){
 if(event.cron===VACANCY_CRON){await pollVacancies(env);return;}
 if(event.cron!==REPORT_CRON)return;
 await sendReport(env,reportDate(event.scheduledTime));
},async fetch(req,env){
 if(req.headers.get('Origin')!==ORIGIN)return reply({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'method'},405);
 if(!env.DB||!env.BOT_TOKEN||!env.ADMIN_ID||!env.ANALYTICS_KEY)return reply({error:'not_configured'},503);
 const route=new URL(req.url).pathname;
 try{
  if(!['/session','/consent','/click','/found','/stats','/event','/report-test','/notify-status','/notify-subscribe','/notify-stats'].includes(route))return reply({error:'not_found'},404);
  if(Number(req.headers.get('Content-Length')||0)>20000)return reply({error:'size'},413);
  const raw=await req.text();if(raw.length>20000)return reply({error:'size'},413);
  let body;try{body=JSON.parse(raw);}catch{return reply({error:'json'},400);}
  const telegramId=await authenticate(body?.initData,env.BOT_TOKEN);
  if(!telegramId)return reply({error:'unauthorized'},401);
  const admin=telegramId===String(env.ADMIN_ID).trim();
  if(route==='/stats')return admin?reply(await stats(env.DB,day(),body.days===7?7:30)):reply({error:'forbidden'},403);
  if(route==='/notify-stats')return admin?reply(await notificationStats(env.DB,day(),body.days===7?7:30,telegramId)):reply({error:'forbidden'},403);
  if(route==='/report-test'){
   if(!admin)return reply({error:'forbidden'},403);
   try{return reply(await sendReport(env,day(),true));}catch(e){const code=['report_previous_unknown','report_previous_pending','telegram_delivery_unknown','telegram_rejected'].includes(e?.message)?e.message:'report_failed';console.warn('Report test failed',code);return reply({error:code},502);}
  }
  if(route==='/notify-status'||route==='/notify-subscribe'){
   await notifySchema(env.DB);
   if(admin)return reply({enabled:true,admin:true,country:'',region:'',category:'',experience:'',paid:false});
   if(route==='/notify-status'){
    const sub=await q(env.DB,'SELECT country,region,category,experience,paid FROM notify_subscribers WHERE chat_id=?',telegramId).first();
    return reply(sub?{...sub,paid:!!sub.paid,enabled:true}:{enabled:false});
   }
   if(typeof body.enabled!=='boolean')return reply({error:'invalid'},400);
   if(!body.enabled){await removeSubscription(env.DB,telegramId);return reply({enabled:false});}
   const prefs=normalizeSubscription(body);if(!prefs)return reply({error:'invalid_filters'},400);
   // Explicit subscription only; identity comes solely from verified Telegram initData.
   await saveSubscription(env.DB,telegramId,prefs);
   return reply({...prefs,paid:!!prefs.paid,enabled:true});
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
