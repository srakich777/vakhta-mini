// Activated only after a trusted HTTPS Worker endpoint is configured.
import {setBack} from './telegram.js';
let base='',initData='',session=null,dialog,adminButton,privacyButton,busy=false,opened=false;
const aggregateKey='vakhta-aggregate-off';
function aggregateEnabled(){try{return localStorage.getItem(aggregateKey)!=='1';}catch{return true;}}
function aggregateEvent(kind,company=''){if(!base||!initData||!aggregateEnabled())return;void api('/event',{kind,company}).catch(()=>{});}
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e;};
async function api(path,extra={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
 const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData,...extra}),credentials:'omit',cache:'no-store',redirect:'error',keepalive:true,signal:controller.signal});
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
 box.append(el('p','','Общие счётчики запусков, просмотров, переходов и приблизительной уникальной аудитории включены автоматически. Сервер проверяет подписанные данные Telegram и обрабатывает ID для оценки числа разных аккаунтов, но в общих таблицах сохраняются только агрегаты, без ID, имён и индивидуальных профилей. Можно отключить общий учёт на этом устройстве. Добровольный персональный учёт ниже использует псевдоним и может быть удалён.'));
 const aggregateStatus=el('p','',aggregateEnabled()?'Общие счётчики включены.':'Общие счётчики отключены на этом устройстве.');box.append(aggregateStatus);
 box.append(button(aggregateEnabled()?'Отключить общие счётчики':'Включить общие счётчики',()=>{try{localStorage.setItem(aggregateKey,aggregateEnabled()?'1':'0');privacy();}catch{aggregateStatus.textContent='Не удалось сохранить выбор на этом устройстве.';}}));
 const status=el('p','',session?.consented?'Добровольный учёт включён.':'Добровольный учёт выключен.');box.append(status);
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
async function showStats(days=30){
 if(!session?.admin)return;
 const box=sheet('Статистика Вахты');box.append(el('p','analytics-status','Загрузка…'));
 try{
 const data=await api('/stats',{days});if(!dialog.open||!box.isConnected)return;
 box.querySelector('.analytics-status').remove();
 const aggregate=!!data.aggregate&&!!data.unique;
 box.append(el('p','',aggregate?'Общая статистика за выбранный период. Уникальные аккаунты — приблизительная оценка без сохранения ID; добровольный учёт и отметки о практике показаны отдельно. Даты по Москве.':'Общие счётчики ещё не подключены на сервере. Ниже только добровольный учёт.'));
 if(aggregate){
 const controls=el('div','analytics-controls');controls.append(button('7 дней',()=>showStats(7),days===7?'primary':'secondary'),button('30 дней',()=>showStats(30),days===30?'primary':'secondary'));box.append(controls);
 const cards=el('div','analytics-grid');
 for(const [label,value] of [['Уникальных за период (≈)',data.unique.period],['Уникальных сегодня (≈)',data.unique.today],['Уникальных всего (≈)',data.unique.all],['Запусков за период',data.aggregate.open],['Просмотров вакансий',data.aggregate.view],['Переходов к отклику',data.aggregate.apply]]){
 const card=el('div','analytics-cell');card.append(el('strong','',value),el('small','',label));cards.append(card);}
 box.append(cards,el('h3','','Запуски за '+days+' дней'));
 const chart=el('div','analytics-chart'),map=new Map(data.aggregateHistory.map(x=>[x.day,x.n])),max=Math.max(1,...data.aggregateHistory.map(x=>x.n));
 for(let i=days-1;i>=0;i--){const day=new Date(Date.parse(data.today+'T00:00:00Z')-i*86400000).toISOString().slice(0,10),n=map.get(day)||0;const row=el('div','analytics-row');row.append(el('span','',day.slice(8)+'.'+day.slice(5,7)));const track=el('div','analytics-track'),fill=el('i');fill.style.width=(100*n/max)+'%';track.append(fill);row.append(track,el('span','',n));chart.append(row);}
 box.append(chart,el('h3','','Популярные работодатели'));
 for(const employer of data.employers){box.append(el('p','',employer.company+': '+employer.views+' просмотров, '+employer.applies+' переходов'));}
 if(!data.employers.length)box.append(el('p','','Пока нет просмотров и переходов.'));
 box.append(el('h3','','Добровольный учёт'));
 }
 const grid=el('div','analytics-grid');
 for(const [label,value] of [['Согласились на учёт',data.total],['Активных сегодня',data.activeToday],['Новых сегодня',data.newUsers.today],['Новых за 7 дней',data.newUsers.week],['Новых за 30 дней',data.newUsers.month],['Уникальных переходов участников',data.clicks],['Нашли практику',data.found]]){
 const card=el('div','analytics-cell');card.append(el('strong','',value),el('small','',label));grid.append(card);
 }
 box.append(grid,el('h3','','Активность за 30 дней'));
 const chart=el('div','analytics-chart');const map=new Map(data.history.map(x=>[x.day,x.n]));const max=Math.max(1,...data.history.map(x=>x.n));
 for(let i=29;i>=0;i--){const day=new Date(Date.parse(data.today+'T00:00:00Z')-i*86400000).toISOString().slice(0,10),n=map.get(day)||0;const row=el('div','analytics-row');row.append(el('span','',day.slice(8)+'.'+day.slice(5,7)));const track=el('div','analytics-track');const fill=el('i');fill.style.width=(100*n/max)+'%';track.append(fill);row.append(track,el('span','',n));chart.append(row);}
 box.append(chart,button('Обновить',()=>showStats(days)));
 }catch{if(box.isConnected){const status=box.querySelector('.analytics-status')||el('p','analytics-status');status.textContent='Статистика недоступна. Закройте приложение и откройте снова.';if(!status.isConnected)box.append(status);}}
}
export async function initAnalytics(endpoint){
 if(!endpoint||!window.Telegram?.WebApp?.initData)return;
 try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')return;base=u.origin;initData=window.Telegram.WebApp.initData;
 session=await api('/session');
 if(!opened){opened=true;aggregateEvent('open');}
 const footer=document.querySelector('.footer');if(!footer)return;
 const controls=el('div','analytics-controls');privacyButton=button('Конфиденциальность',privacy);adminButton=button('Статистика',()=>showStats());privacyButton.hidden=true;adminButton.hidden=true;controls.append(privacyButton,adminButton);footer.after(controls);
 dialog=el('dialog','analytics-dialog');dialog.setAttribute('aria-label','Статистика и конфиденциальность');document.querySelector('#app').append(dialog);
 dialog.addEventListener('close',()=>{document.body.classList.remove('dialog-open');setBack(null);});
 dialog.addEventListener('click',e=>{if(e.target===dialog)close();});sync();
 }catch{session=null;/* Analytics must never interrupt the catalog. */}
}
export function recordView(company){aggregateEvent('view',company);}
export function recordApply(jobId,company){aggregateEvent('apply',company);if(!session?.consented||!base)return;void api('/click',{jobId}).catch(()=>{});}
