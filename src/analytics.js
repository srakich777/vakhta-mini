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
let statsDays=7,statsMetric='open';
function drawChart(container,series,today,days){
 container.replaceChildren();
 const map=new Map(series.map(x=>[x.day,Number(x.n)||0]));
 const values=Array.from({length:days},(_,i)=>{const day=new Date(Date.parse(today+'T00:00:00Z')-(days-1-i)*86400000).toISOString().slice(0,10);return {day,n:map.get(day)||0};});
 const max=Math.max(1,...values.map(x=>x.n));
 const plot=el('div','analytics-plot');plot.style.setProperty('--bars',days);
 for(const {day,n} of values){
 const bar=el('div','analytics-bar');bar.title=day+': '+n;bar.setAttribute('aria-label',day+': '+n);
 const track=el('div','analytics-bar-track'),fill=el('i');fill.style.height=(100*n/max)+'%';track.append(fill);
 bar.append(el('span','analytics-bar-number',n),track);plot.append(bar);
 }
 const axis=el('div','analytics-axis');axis.append(el('span','',values[0].day.slice(8)+'.'+values[0].day.slice(5,7)),el('span','',values.at(-1).day.slice(8)+'.'+values.at(-1).day.slice(5,7)));
 container.append(plot,axis);
}
async function showStats(days=statsDays){
 if(!session?.admin)return;
 statsDays=days===30?30:7;days=statsDays;
 const box=sheet('Статистика Вахты');box.append(el('p','analytics-status','Загрузка…'));
 try{
 const data=await api('/stats',{days});if(!dialog.open||!box.isConnected)return;
 box.querySelector('.analytics-status').remove();
 if(!data.aggregate||!data.unique){
 box.append(el('p','','Общие счётчики ещё не подключены на сервере.'),button('Обновить',()=>showStats(days)));return;
 }
 const periods=el('div','analytics-period');for(const d of [7,30]){const b=button(d+' дней',()=>showStats(d),days===d?'primary':'secondary');b.setAttribute('aria-pressed',String(days===d));periods.append(b);}box.append(periods);
 const cards=el('div','analytics-grid');
 for(const [label,value] of [['Уникальных за период (≈)',data.unique.period],['Уникальных сегодня (≈)',data.unique.today],['Запусков за период',data.aggregate.open],['Просмотров вакансий',data.aggregate.view],['Переходов к отклику',data.aggregate.apply],['Нашли практику · всего',data.found]]){
 const card=el('div','analytics-cell');card.append(el('strong','',Number(value).toLocaleString('ru-RU')),el('small','',label));cards.append(card);}
 box.append(cards,el('p','analytics-note','Уникальных аккаунтов за всё время: ≈ '+Number(data.unique.all).toLocaleString('ru-RU')+'. Отметки о практике — добровольные, за всё время.'));
 const heading=el('h3','','Динамика за '+days+' дней'),controls=el('div','analytics-metrics'),chart=el('div','analytics-unified-chart');
 box.append(heading,controls,chart);
 const available=data.metricHistory||{open:data.aggregateHistory||[]};
 const metrics=[['open','Запуски'],['unique','Уникальные'],['view','Просмотры'],['apply','Переходы']];
 if(!Array.isArray(available[statsMetric]))statsMetric='open';
 function select(metric){statsMetric=metric;for(const b of controls.children){const selected=b.dataset.metric===metric;b.className=selected?'primary':'secondary';b.setAttribute('aria-pressed',String(selected));}drawChart(chart,available[metric],data.today,days);}
 for(const [key,label] of metrics){const b=button(label,()=>select(key));b.dataset.metric=key;b.disabled=!Array.isArray(available[key]);controls.append(b);}
 select(statsMetric);
 if(!data.metricHistory)box.append(el('p','analytics-note','Для остальных графиков требуется обновление кода Worker. Запуски и общие показатели уже доступны.'));
 box.append(el('h3','','Популярные работодатели'));
 const employers=el('div','analytics-employers'),maxViews=Math.max(1,...data.employers.map(e=>e.views));
 for(const employer of data.employers){const row=el('div','analytics-employer'),head=el('div','analytics-employer-head');head.append(el('strong','',employer.company),el('span','',employer.views+' просм. · '+employer.applies+' перех.'));const track=el('div','analytics-track'),fill=el('i');fill.style.width=(100*employer.views/maxViews)+'%';track.append(fill);row.append(head,track);employers.append(row);}
 if(!data.employers.length)employers.append(el('p','','Пока нет просмотров и переходов.'));
 box.append(employers,el('p','analytics-note','Даты по Москве. Уникальная аудитория — приблизительная оценка без сохранения ID в общих таблицах.'),button('Обновить',()=>showStats(days)));
 const reportStatus=el('p','analytics-note','Ежедневный отчёт в Telegram: 09:00 МСК за предыдущие сутки после настройки расписания Worker.');
 const reportButton=button('Отправить тестовый отчёт',async()=>{
 reportButton.disabled=true;reportStatus.textContent='Отправка…';
 try{const r=await api('/report-test');reportStatus.textContent=r.duplicate?'Тест уже был запрошен сегодня. Проверь чат с ботом.':'Telegram принял сообщение. Проверь чат с ботом.';}
 catch{reportStatus.textContent='Не удалось подтвердить отправку. Проверь обновление Worker и запусти бота через /start.';}
 finally{reportButton.disabled=false;}
 });
 box.append(el('h3','','Личные уведомления'),reportStatus,reportButton);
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
