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

let catalogProvider=()=>[],notifyRevision=0,attentionTimer=0,attentionInvited=false;
function stopNotifyAttention(){
 clearTimeout(attentionTimer);attentionTimer=0;
 document.querySelector('#notify-top')?.classList.remove('notify-attention');
}
function attentionVisible(b){
 if(!b||b.hidden||document.hidden||document.querySelector('#launch-screen')||document.querySelector('dialog[open]'))return false;
 const rect=b.getBoundingClientRect();return rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<window.innerHeight;
}
function scheduleNotifyAttention(delay=1000){
 stopNotifyAttention();
 if(!attentionInvited||session?.admin||document.hidden||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 attentionTimer=setTimeout(()=>{
  attentionTimer=0;const b=document.querySelector('#notify-top');
  if(!attentionInvited||session?.admin||document.hidden)return;
  if(!attentionVisible(b)){scheduleNotifyAttention(1000);return;}
  b.classList.remove('notify-attention');void b.offsetWidth;b.classList.add('notify-attention');
  attentionTimer=setTimeout(()=>scheduleNotifyAttention(0),30000);
 },delay);
}
function updateNotifyTop(data){
 const b=document.querySelector('#notify-top');if(!b)return;
 const invite=data?.enabled===false&&!session?.admin;
 const active=data?.enabled===true;
 b.classList.toggle('notify-invite',invite);
 b.classList.toggle('notify-active',active);
 b.querySelector('.notify-label').hidden=!invite;
 const label=invite?'Подписаться на вакансии':active?'Настройки уведомлений':'Уведомления о вакансиях';
 b.setAttribute('aria-label',label);b.title=label;
 const changed=attentionInvited!==invite;attentionInvited=invite;
 if(!invite)stopNotifyAttention();
 else if(changed&&!document.querySelector('#launch-screen'))scheduleNotifyAttention();
}
async function refreshNotifyTop(){
 const rev=++notifyRevision;
 try{const data=await api('/notify-status');if(rev===notifyRevision)updateNotifyTop(data);}catch{/* Unknown state: keep neutral bell, never guess subscription. */}
}
function choice(label,options,value){
 const wrap=el('label','notify-field'),select=el('select','');
 wrap.append(el('span','',label),select);
 for(const [v,t] of options){const o=el('option','',t);o.value=v;select.append(o);}
 if(value&&!Array.from(select.options).some(o=>o.value===value)){const o=el('option','',value);o.value=value;select.append(o);}
 select.value=value||'';return {wrap,select};
}
async function notifications(){
 stopNotifyAttention();const box=sheet('Уведомления');const status=el('p','analytics-status','Загрузка…');box.append(status);
 let data;const rev=++notifyRevision;
 try{data=await api('/notify-status');if(rev===notifyRevision)updateNotifyTop(data);}catch{status.textContent='Уведомления пока недоступны. Проверьте обновление приложения.';return;}
 if(!dialog.open||!box.isConnected)return;
 if(data.admin){status.textContent='Вам как владельцу приходят все новые предложения без фильтров. Отчёт по статистике остаётся отдельным сообщением в 09:00 МСК.';return;}
 status.textContent=data.enabled?'Подписка включена.':'Подписка выключена.';
 box.append(el('p','','Бот присылает подборки новых предложений, подходящих под ваши настройки. Для доставки сохраняются ваш Telegram ID, выбранные фильтры и время согласия. Можно отписаться в любое время: подписка и ожидающие сообщения удаляются.'));
 const items=catalogProvider().filter(r=>!r.demo);
 const values=(rows,k)=>[...new Set(rows.map(r=>r[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
 const country=choice('Страна',[['','Все страны'],...values(items,'country').map(x=>[x,x])],data.country);
 const region=choice('Регион',[['','Все регионы'],...values(items.filter(r=>!data.country||r.country===data.country),'region').map(x=>[x,x])],data.region);
 country.select.onchange=()=>{
 region.select.replaceChildren();for(const x of ['',...values(items.filter(r=>!country.select.value||r.country===country.select.value),'region')]){const o=el('option','',x||'Все регионы');o.value=x;region.select.append(o);}
 };
 const category=choice('Тип предложения',[['','Все предложения'],['practice','Любая практика'],['confirmed','Подтверждённая практика'],['unconfirmed','Практика (без подтверждения бригады)'],['vacancy','Вакансии помбура'],['adjacent','Смежные вакансии']],data.category);
 const experience=choice('Опыт',[['','Любой'],['none','Без опыта'],['entry','Начальный уровень'],['required','Нужен опыт'],['unknown','Не указано']],data.experience);
 const paid=el('input');paid.type='checkbox';paid.checked=!!data.paid;const paidLabel=el('label','notify-check');paidLabel.append(paid,el('span','','Только оплачиваемая практика'));
 box.append(country.wrap,region.wrap,category.wrap,experience.wrap,paidLabel);
 const save=button(data.enabled?'Сохранить фильтры':'Подписаться на вакансии',async()=>{
 save.disabled=true;
 const finish=async(allowed)=>{
 if(!allowed){status.textContent='Разрешите боту присылать сообщения или откройте его чат и нажмите /start.';save.disabled=false;return;}
 try{const result=await api('/notify-subscribe',{enabled:true,country:country.select.value,region:region.select.value,category:category.select.value,experience:experience.select.value,paid:paid.checked});++notifyRevision;updateNotifyTop(result);if(box.isConnected&&dialog.open)void notifications();}
 catch{status.textContent='Не удалось сохранить подписку. Попробуйте ещё раз.';save.disabled=false;}
 };
 if(data.enabled){await finish(true);return;}
 const tg=window.Telegram?.WebApp;
 try{if(typeof tg?.requestWriteAccess==='function'&&tg.isVersionAtLeast?.('6.9')){tg.requestWriteAccess(allowed=>void finish(allowed));}else{status.textContent='Для подписки обновите Telegram до актуальной версии.';save.disabled=false;}}
 catch{status.textContent='Не удалось запросить разрешение Telegram.';save.disabled=false;}
 },'primary');
 box.append(save);
 if(data.enabled)box.append(button('Отписаться',async()=>{
 try{const result=await api('/notify-subscribe',{enabled:false});++notifyRevision;updateNotifyTop(result);if(box.isConnected&&dialog.open)void notifications();}
 catch{status.textContent='Не удалось отписаться. Попробуйте снова.';}
 }));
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
let notifyMetric='joins';
const notifyLabels={category:{'':'Все предложения',practice:'Любая практика',confirmed:'Подтверждённая практика',unconfirmed:'Практика без подтверждения бригады',vacancy:'Вакансии помбура',adjacent:'Смежные вакансии'},experience:{'':'Любой опыт',none:'Без опыта',entry:'Начальный уровень',required:'Нужен опыт',unknown:'Не указано'}};
async function showSubscriptionStats(container,days){
 container.replaceChildren(el('p','analytics-note','Загрузка статистики подписок…'));
 try{
 const d=await api('/notify-stats',{days});if(!container.isConnected||!dialog.open)return;
 container.replaceChildren();
 const grid=el('div','analytics-grid');
 for(const [label,n] of [['Активных подписчиков сейчас',d.active],['Подписок за период',d.totals.joins],['Отписок за период',d.totals.leaves],['Автоматически отключено',d.totals.blocked],['Сообщений принято Telegram',d.totals.sent],['Только оплачиваемая практика',d.filters.paid]]){
 const cell=el('div','analytics-cell');cell.append(el('strong','',Number(n).toLocaleString('ru-RU')),el('small','',label));grid.append(cell);
 }
 container.append(grid);
 const tracked=Math.max(1,Math.min(days,Math.floor((Date.parse(d.today+'T00:00:00Z')-Date.parse(d.started+'T00:00:00Z'))/86400000)+1));
 container.append(el('p','analytics-note','История с '+d.started.split('-').reverse().join('.')+'. Доступно дней: '+tracked+' из '+days+'. Подписки и отписки — события, повторная подписка учитывается снова. Владелец исключён. Принято Telegram не означает прочитано.'));
 const choices=el('div','analytics-metrics'),chart=el('div','analytics-unified-chart');
 const metrics=[['joins','Подписки'],['leaves','Отписки'],['blocked','Отключения'],['sent','Отправки']];
 function select(metric){notifyMetric=metric;for(const b of choices.children){const selected=b.dataset.metric===metric;b.className=selected?'primary':'secondary';b.setAttribute('aria-pressed',String(selected));}drawChart(chart,d.series.map(r=>({day:r.day,n:r[metric]})),d.today,tracked);}
 for(const [key,label] of metrics){const b=button(label,()=>select(key));b.dataset.metric=key;choices.append(b);}
 container.append(choices,chart);select(notifyMetric);
 const filterGroups=[['Страны',d.filters.country,r=>r.label||'Все страны'],['Регионы',d.filters.region,r=>[r.country||'Все страны',r.label||'Все регионы'].join(' · ')],['Типы предложений',d.filters.category,r=>notifyLabels.category[r.label]??r.label],['Опыт',d.filters.experience,r=>notifyLabels.experience[r.label]??r.label]];
 container.append(el('h3','','Популярные фильтры подписки'));
 for(const [label,rows,format] of filterGroups){
 const group=el('div','analytics-employers');group.append(el('strong','',label));
 for(const r of rows){const row=el('div','analytics-employer'),head=el('div','analytics-employer-head');head.append(el('span','',format(r)),el('strong','',r.n));const track=el('div','analytics-track'),fill=el('i');fill.style.width=(100*r.n/Math.max(1,d.active))+'%';track.append(fill);row.append(head,track);group.append(row);}
 if(!rows.length)group.append(el('p','analytics-note','Нет активных подписок.'));
 container.append(group);
 }
 }catch{if(container.isConnected)container.replaceChildren(el('p','analytics-note','Статистика подписок недоступна. Обновите Worker до v0.11.1 и повторите.'),button('Повторить',()=>showSubscriptionStats(container,days)));}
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
 const subscriptions=el('div','analytics-subscriptions');box.append(el('h3','','Подписки на уведомления'),subscriptions);void showSubscriptionStats(subscriptions,days);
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
 box.append(el('h3','','Личные уведомления'),reportStatus,reportButton,button('Уведомления о вакансиях',notifications));
 }catch{if(box.isConnected){const status=box.querySelector('.analytics-status')||el('p','analytics-status');status.textContent='Статистика недоступна. Закройте приложение и откройте снова.';if(!status.isConnected)box.append(status);}}
}
export async function initAnalytics(endpoint,provider=()=>[]){
 catalogProvider=provider;
 if(!endpoint||!window.Telegram?.WebApp?.initData)return;
 try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')return;base=u.origin;initData=window.Telegram.WebApp.initData;
 session=await api('/session');
 if(!opened){opened=true;aggregateEvent('open');}
 const footer=document.querySelector('.footer');if(!footer)return;
 const controls=el('div','analytics-controls');privacyButton=button('Конфиденциальность',privacy);adminButton=document.querySelector('#stats-top');privacyButton.hidden=true;if(adminButton){adminButton.hidden=true;adminButton.onclick=()=>{if(session?.admin===true)void showStats();};}controls.append(privacyButton);footer.after(controls);
 dialog=el('dialog','analytics-dialog');dialog.setAttribute('aria-label','Статистика и конфиденциальность');document.querySelector('#app').append(dialog);
 dialog.addEventListener('close',()=>{document.body.classList.remove('dialog-open');setBack(null);if(attentionInvited)scheduleNotifyAttention(1000);});
 dialog.addEventListener('click',e=>{if(e.target===dialog)close();});sync();
 const notifyTop=document.querySelector('#notify-top');if(notifyTop){
 notifyTop.onclick=()=>void notifications();notifyTop.hidden=false;
 window.addEventListener('vakhta:launch-finished',()=>{if(attentionInvited)scheduleNotifyAttention();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopNotifyAttention();else if(attentionInvited&&!document.querySelector('#launch-screen'))scheduleNotifyAttention();});
 window.addEventListener('pagehide',stopNotifyAttention);
 window.addEventListener('pageshow',()=>{if(attentionInvited&&!document.querySelector('#launch-screen'))scheduleNotifyAttention();});
 if(session.admin)updateNotifyTop({enabled:true});else void refreshNotifyTop();
 }
 }catch{session=null;/* Analytics must never interrupt the catalog. */}
}
export function recordView(company){aggregateEvent('view',company);}
export function recordApply(jobId,company){aggregateEvent('apply',company);if(!session?.consented||!base)return;void api('/click',{jobId}).catch(()=>{});}
