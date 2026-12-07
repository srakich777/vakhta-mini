// Run with Node.js 20+: node --test backend/worker.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,webcrypto} from 'node:crypto';
import worker,{authenticate,sketchRegister,estimateUnique,reportDate,makeReport,normalizeSubscription,notificationCatalog,vacancyMessage,fetchNoRedirect} from './worker.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const token='123456:TEST_TOKEN_NOT_REAL',now=Math.floor(Date.now()/1000);
function signed(id,date=now){
 const p=new URLSearchParams({auth_date:String(date),user:JSON.stringify({id,first_name:'Test'}),query_id:'test'});
 const check=[...p.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([k,v])=>k+'='+v).join('\n');
 const key=createHmac('sha256','WebAppData').update(token).digest();
 p.set('hash',createHmac('sha256',key).update(check).digest('hex'));return p.toString();
}
test('valid Telegram data',async()=>assert.equal(await authenticate(signed(123),token,now),'123'));
test('modified ID rejected',async()=>{
 const p=new URLSearchParams(signed(123));p.set('user',JSON.stringify({id:456}));assert.equal(await authenticate(p.toString(),token,now),null);
});
test('expired and future data rejected',async()=>{
 assert.equal(await authenticate(signed(123,now-86401),token,now),null);
 assert.equal(await authenticate(signed(123,now+61),token,now),null);
});
test('duplicate parameters and bad token rejected',async()=>{
 assert.equal(await authenticate(signed(123)+'&user=x',token,now),null);
 assert.equal(await authenticate(signed(123),'wrong-token',now),null);
});
const env={BOT_TOKEN:token,ADMIN_ID:'123',ANALYTICS_KEY:'test-only-not-real-secret-123456789',DB:{prepare(){throw Error('must not access DB before authorization');}}};
const req=(data,origin='https://srakich777.github.io')=>new Request('https://example.com/stats',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({initData:data})});
test('unauthenticated stats rejected',async()=>assert.equal((await worker.fetch(req(''),env)).status,401));
test('ordinary authenticated user cannot read stats',async()=>assert.equal((await worker.fetch(req(signed(456)),env)).status,403));
test('foreign origin rejected',async()=>assert.equal((await worker.fetch(req(signed(123),'https://example.org'),env)).status,403));
test('missing configuration rejected',async()=>assert.equal((await worker.fetch(req(signed(123)),{})).status,503));

test('unique sketch ignores repeated accounts',()=>{
 const rows=Array.from({length:100},()=>({bucket:123,rank:3}));
 assert.equal(estimateUnique(rows),1);
 assert.equal(estimateUnique([]),0);
});
test('register uses first 12 bits and remaining leading zeros',()=>{
 const hash=new Uint8Array(32);hash[0]=0xab;hash[1]=0xc4;
 assert.deepEqual(sketchRegister(hash),{bucket:0xabc,rank:2});
});
test('merged sketches deduplicate registers',()=>{
 const first=[{bucket:1,rank:2},{bucket:2,rank:1}],second=[{bucket:1,rank:4},{bucket:3,rank:1}];
 assert.equal(estimateUnique([...first,...second]),3);
});

test('daily report uses previous Moscow calendar day',()=>{
 assert.equal(reportDate(Date.parse('2026-12-07T06:00:00Z')),'2026-12-06');
 assert.equal(reportDate(Date.parse('2026-12-31T21:00:00Z')),'2026-12-31');
});
test('report test endpoint is owner-only',async()=>{
 const r=new Request('https://example.com/report-test',{method:'POST',headers:{Origin:'https://srakich777.github.io','Content-Type':'application/json'},body:JSON.stringify({initData:signed(456)})});
 assert.equal((await worker.fetch(r,env)).status,403);
});
test('report correctly separates period and lifetime metrics',async()=>{
 const db={prepare(){return {bind(){return {};}}},async batch(){return [{results:[{kind:'open',n:10},{kind:'apply',n:3}]},{results:[{bucket:12,rank:3}]},{results:[{n:2}]},{results:[{company:'Test',n:5}]}];}};
 const msg=await makeReport(db,'2026-12-06');
 assert.match(msg,/06.12.2026/);assert.match(msg,/Запусков: 10/);assert.match(msg,/Просмотров вакансий: 0/);assert.match(msg,/Переходов к отклику: 3/);assert.match(msg,/Test/);
});

test('subscription filters are validated',()=>{
 assert.deepEqual(normalizeSubscription({country:'Россия',region:'',category:'practice',experience:'entry',paid:true}),{country:'Россия',region:'',category:'practice',experience:'entry',paid:1});
 assert.equal(normalizeSubscription({category:'invalid',paid:false}),null);
 assert.equal(normalizeSubscription({paid:'true'}),null);
});
const live={id:'tracker-test',title:'Практика',company:'Компания',country:'Россия',region:'ЯНАО',status:'unconfirmed',experienceLevel:'entry',compensationStatus:'paid'};
test('notification catalog excludes demo and rejects duplicate live IDs',()=>{
 const rows=notificationCatalog({schemaVersion:1,items:[live,{...live,demo:true}]});
 assert.equal(rows.length,1);assert.equal(rows[0].paid,1);
 assert.throws(()=>notificationCatalog({schemaVersion:1,items:[live,live]}));
 assert.throws(()=>notificationCatalog({schemaVersion:1,items:[]}));
});
test('digest preserves unconfirmed practice distinction and limits length',()=>{
 const rows=notificationCatalog({schemaVersion:1,items:[live]});
 assert.match(vacancyMessage(rows),/без подтверждения бригады/);
 assert.match(vacancyMessage(rows),/Новых в каталоге: 1/);
 assert.ok(vacancyMessage(Array(100).fill(rows[0])).length<=3900);
});

test('outbound fetch uses compatible manual redirect and rejects redirects',async()=>{
 let calls=0;
 const fake=async(url,options)=>{calls++;assert.equal(options.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.invalid'}});};
 await assert.rejects(fetchNoRedirect('https://example.test',{redirect:'error'},fake),/upstream_redirect/);
 assert.equal(calls,1);
 const res=await fetchNoRedirect('https://example.test',{},async()=>new Response('ok'));
 assert.equal(await res.text(),'ok');
});

test('vacancy digest includes salary only when valid',()=>{
 const raw={id:'tracker-pay',title:'Помощник',company:'Компания',country:'Россия',region:'ЯНАО',status:'vacancy',salary:{min:170000,max:180000,currency:'RUB',period:'shift',days:30,tax:'unknown'}};
 const rows=notificationCatalog({schemaVersion:1,items:[raw]});
 assert.match(vacancyMessage(rows),/💰/);assert.match(vacancyMessage(rows),/за 30 рабочих смен/);
 assert.doesNotMatch(vacancyMessage(notificationCatalog({schemaVersion:1,items:[{...raw,salary:{min:-5,currency:'RUB'}}]})),/💰/);
});

test('vacancy digest escapes HTML, separates offers and preserves complete markup',()=>{
 const raw={id:'tracker-html',title:'A < B & C',company:'<Example & Co>',country:'Россия',region:'ЯНАО',status:'vacancy',salary:{min:260000,max:null,currency:'RUB',period:'unknown',tax:'unknown'}};
 const rows=notificationCatalog({schemaVersion:1,items:[raw,{...raw,id:'tracker-html2'}]});
 const msg=vacancyMessage(rows);
 assert.match(msg,/<b>&lt;Example &amp; Co&gt;<\/b>/);
 assert.match(msg,/A &lt; B &amp; C/);
 assert.match(msg,/\n\n<b>&lt;Example/);
 assert.match(msg,/💰 <b>от 260/);
 assert.doesNotMatch(msg,/<Example/);
 const long=vacancyMessage(Array(100).fill({...rows[0],company:'&'.repeat(500),title:'<'.repeat(500)}));
 assert.ok(long.length<=3900);assert.match(long,/Ещё предложений:/);
 assert.equal((long.match(/<b>/g)||[]).length,(long.match(/<\/b>/g)||[]).length);
});
