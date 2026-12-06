// Activated only after a trusted HTTPS Worker endpoint is configured.
import {setBack} from './telegram.js';
let base='',initData='',session=null,dialog,adminButton,privacyButton,busy=false;
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e;};
async function api(path,extra={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
 const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData,...extra}),credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
 if(!res.ok)throw Error('HTTP '+res.status);return await res.json();
 }finally{clearTimeout(timer);}
}
function sync(){if(adminButton)adminButton.hidden=session?.admin!==true;if(privacyButton)privacyButton.hidden=!session;}
function close(){if(dialog?.open)dialog.close();}
function sheet(title){
 const box=el('div','sheet');box.append(el('div','handle'));
 const head=el('div','detail-top');head.append(el('h2','',title));const b=el('button','icon-btn','×');b.type='button';b.setAttribute('aria-label','Закрыть');b.onclick=close;head.append(b);box.append(head);
 dialog.replaceChildren(box);if(!dialog.open){dialog.showModal();document.body.classList.add('dialog-open');setBack(close);}return box;
}
function button(text,fn,cls='secondary'){const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;}
function privacy(){
 const box=sheet('Конфиденциальность');
 box.append(el('p','','Статистика добровольная. При согласии сервер учитывает посещения, переходы к откликам и вашу отметку о найденной практике. Telegram ID используется для проверки подлинности и преобразуется в псевдоним; имя, ник, телефон и переписка не сохраняются. Сводные данные доступны только владельцу. Можно отключить участие и удалить свои записи.'));
 const status=el('p','',session?.consented?'Участие включено.':'Участие выключено.');box.append(status);
 const toggle=button(session?.consented?'Отключить и удалить мои данные':'Разрешить статистику',async()=>{
 if(busy)return;busy=true;toggle.disabled=true;
 try{session=await api('/consent',{enabled:!session.consented});sync();if(dialog.open&&box.isConnected)privacy();}
 catch{status.textContent='Не удалось сохранить настройку. Попробуйте ещё раз.';}
 finally{busy=false;toggle.disabled=false;}
 },'primary');box.append(toggle);
 if(session?.consented){
 const found=button(session.found?'Отменить отметку о практике':'Я нашёл практику!',async()=>{
 if(busy)return;busy=true;found.disabled=true;
 try{const r=await api('/found',{found:!session.found});session.found=r.found;if(dialog.open&&box.isConnected)privacy();}
 catch{status.textContent='Не удалось сохранить отметку.';}finally{busy=false;found.disabled=false;}
 });box.append(found);
 }
}
async function showStats(){
 if(!session?.admin)return;
 const box=sheet('Статистика Вахты');box.append(el('p','analytics-status','Загрузка…'));
 try{
 const data=await api('/stats');if(!dialog.open||!box.isConnected)return;
 box.querySelector('.analytics-status').remove();
 box.append(el('p','','Только участники, согласившиеся на статистику. Даты по Москве. Переходы считаются один раз на пользователя, вакансию и день. Практика — по самоотчёту.'));
 const grid=el('div','analytics-grid');
 for(const [label,value] of [['Пользователей',data.total],['Активных сегодня',data.activeToday],['Новых сегодня',data.newUsers.today],['Новых за 7 дней',data.newUsers.week],['Новых за 30 дней',data.newUsers.month],['Переходов к отклику',data.clicks],['Нашли практику',data.found]]){
 const card=el('div','analytics-cell');card.append(el('strong','',value),el('small','',label));grid.append(card);
 }
 box.append(grid,el('h3','','Активность за 30 дней'));
 const chart=el('div','analytics-chart');const map=new Map(data.history.map(x=>[x.day,x.n]));const max=Math.max(1,...data.history.map(x=>x.n));
 for(let i=29;i>=0;i--){const day=new Date(Date.parse(data.today+'T00:00:00Z')-i*86400000).toISOString().slice(0,10),n=map.get(day)||0;const row=el('div','analytics-row');row.append(el('span','',day.slice(8)+'.'+day.slice(5,7)));const track=el('div','analytics-track');const fill=el('i');fill.style.width=(100*n/max)+'%';track.append(fill);row.append(track,el('span','',n));chart.append(row);}
 box.append(chart,button('Обновить',showStats));
 }catch{if(box.isConnected){const status=box.querySelector('.analytics-status')||el('p','analytics-status');status.textContent='Статистика недоступна. Закройте приложение и откройте снова.';if(!status.isConnected)box.append(status);}}
}
export async function initAnalytics(endpoint){
 if(!endpoint||!window.Telegram?.WebApp?.initData)return;
 try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')return;base=u.origin;initData=window.Telegram.WebApp.initData;
 session=await api('/session');
 const footer=document.querySelector('.footer');if(!footer)return;
 const controls=el('div','analytics-controls');privacyButton=button('Конфиденциальность',privacy);adminButton=button('Статистика',showStats);privacyButton.hidden=true;adminButton.hidden=true;controls.append(privacyButton,adminButton);footer.after(controls);
 dialog=el('dialog','analytics-dialog');dialog.setAttribute('aria-label','Статистика и конфиденциальность');document.querySelector('#app').append(dialog);
 dialog.addEventListener('close',()=>{document.body.classList.remove('dialog-open');setBack(null);});
 dialog.addEventListener('click',e=>{if(e.target===dialog)close();});sync();
 }catch{session=null;/* Analytics must never interrupt the catalog. */}
}
export function recordApply(jobId){if(!session?.consented||!base)return;void api('/click',{jobId}).catch(()=>{});}
