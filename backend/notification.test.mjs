// Run with Node.js 22.13+; actual SQLite transactions emulate D1's batch contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,webcrypto} from 'node:crypto';
import worker,{notificationStats,saveSubscription,removeSubscription,recordNotificationAccepted,makeReport} from './worker.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const nowDay=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
function database(){
 const sql=new DatabaseSync(':memory:');
 const db={prepare(query){return make(query,[]);},async batch(statements){
 sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(s.execute());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}
 }};
 function make(query,params){return {bind(...args){return make(query,args);},execute(){const st=sql.prepare(query);if(/^\s*SELECT/i.test(query))return {results:st.all(...params).map(x=>({...x}))};const r=st.run(...params);return {meta:{changes:Number(r.changes)},results:[]};},async run(){return this.execute();},async all(){return this.execute();},async first(){return this.execute().results[0]??null;}};}
 return {db,sql};
}
const admin='123',prefs={country:'Россия',region:'ЯНАО',category:'practice',experience:'entry',paid:1};
test('existing subscriptions survive migration; history begins at migration',async()=>{
 const {db,sql}=database();
 sql.exec("CREATE TABLE notify_subscribers(chat_id TEXT PRIMARY KEY,country TEXT NOT NULL,region TEXT NOT NULL,category TEXT NOT NULL,experience TEXT NOT NULL,paid INTEGER NOT NULL,consent_at INTEGER NOT NULL)");
 sql.prepare('INSERT INTO notify_subscribers VALUES(?,?,?,?,?,?,?)').run('456','Россия','ЯНАО','practice','entry',1,123);
 const result=await notificationStats(db,nowDay,7,admin);
 assert.equal(result.active,1);assert.equal(result.started,nowDay);assert.equal(result.totals.joins,0);assert.equal(result.filters.paid,1);
 assert.equal(result.filters.region[0].label,'ЯНАО');assert.deepEqual(result.series,[]);
 sql.close();
});
test('new, repeated, blocked, resubscribed and unsubscribed counts are atomic',async()=>{
 const {db,sql}=database();await notificationStats(db,nowDay,7,admin);
 await saveSubscription(db,'456',prefs,nowDay,100);
 await saveSubscription(db,'456',{...prefs,region:'ХМАО'},nowDay,200);
 assert.equal(sql.prepare("SELECT consent_at FROM notify_subscribers WHERE chat_id='456'").get().consent_at,100);
 await removeSubscription(db,'456',false,nowDay);await removeSubscription(db,'456',false,nowDay);
 await saveSubscription(db,'456',prefs,nowDay,300);await removeSubscription(db,'456',true,nowDay);
 await removeSubscription(db,'456',true,nowDay);await saveSubscription(db,'789',prefs,nowDay,400);
 const d=await notificationStats(db,nowDay,30,admin);
 assert.equal(d.active,1);assert.deepEqual(d.totals,{joins:3,leaves:1,blocked:1,sent:0});
 assert.equal(d.filters.country[0].n,1);
 assert.equal(d.filters.category[0].label,'practice');sql.close();
});
test('accepted student messages recorded; admin messages excluded; outbox removed',async()=>{
 const {db,sql}=database();await notificationStats(db,nowDay,7,admin);
 sql.prepare("INSERT INTO notify_outbox(chat_id,payload,created_at,status) VALUES(?,?,?,'sending')").run('456','[]',1);
 sql.prepare("INSERT INTO notify_outbox(chat_id,payload,created_at,status) VALUES(?,?,?,'sending')").run(admin,'[]',1);
 await recordNotificationAccepted(db,{id:1,chat_id:'456'},admin,nowDay);
 await recordNotificationAccepted(db,{id:2,chat_id:admin},admin,nowDay);
 const d=await notificationStats(db,nowDay,7,admin);assert.equal(d.totals.sent,1);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM notify_outbox').get().n,0);sql.close();
});
test('notification analytics endpoint rejects authenticated non-admin',async()=>{
 const token='123:TEST_ONLY',p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:456})});
 const data=[...p.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([k,v])=>k+'='+v).join('\n');
 const secret=createHmac('sha256','WebAppData').update(token).digest();p.set('hash',createHmac('sha256',secret).update(data).digest('hex'));
 const req=new Request('https://example.test/notify-stats',{method:'POST',headers:{Origin:'https://srakich777.github.io','Content-Type':'application/json'},body:JSON.stringify({initData:p.toString()})});
 const env={BOT_TOKEN:token,ADMIN_ID:admin,ANALYTICS_KEY:'test',DB:{prepare(){throw Error('unauthorized DB access');}}};
 assert.equal((await worker.fetch(req,env)).status,403);
});
test('daily report distinguishes active subscribers now from historical events',async()=>{
 const db={prepare(){return {bind(){return {};}}},async batch(){return [{results:[]},{results:[]},{results:[{n:0}]},{results:[]}];}};
 const msg=await makeReport(db,nowDay,false,{active:9,dayTracked:true,joins:2,leaves:1,sent:4});
 assert.match(msg,/Подписчики уведомлений сейчас: 9/);assert.match(msg,/Подписок за день: 2/);assert.match(msg,/Сообщений подписчикам принято Telegram: 4/);
 const early=await makeReport(db,nowDay,false,{active:9,dayTracked:false});
 assert.match(early,/ещё не велась/);assert.doesNotMatch(early,/Подписок за день:/);
});
