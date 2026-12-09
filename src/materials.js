import {inTelegram,openExternal,setBack} from './telegram.js';
export const materials=Object.freeze([
 {id:'resume_template',kind:'РЕЗЮМЕ',title:'Шаблон резюме',description:'Редактируемые поля для образования, квалификации и опыта. Место для фотографии по желанию.'},
 {id:'resume_example',kind:'ПРИМЕР',title:'Заполненный пример резюме',description:'Условный пример студента Иванова Ивана. Все индивидуальные сведения вымышлены.'},
 {id:'cover_letter_template',kind:'ПИСЬМО',title:'Сопроводительное письмо',description:'Шаблон обращения к работодателю о производственной практике. Замените поля своими данными.'},
 {id:'internship_checklist',kind:'ЧЕК-ЛИСТ',title:'Чек-лист документов',description:'Отклик, оформление практики, допуск, выезд и зачёт. Перечень условный: уточняйте требования у работодателя и в вузе.'}
]);
const paths={pdf:'<path d="M6 3h8l4 4v14H6zM14 3v5h5M9 13h6m-6 4h6"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',doc:'<path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6m-6 4h6"/>',folder:'<path d="M3 7V5h7l3 3h8v13H3z"/>'};
const ico=(k,n=20)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[k]+'</svg>';
export function materialsMarkup(){
 return '<section id="materials-panel" class="materials-panel" aria-labelledby="materials-title" hidden><div class="materials-intro"><span class="kicker">КАРЬЕРНЫЙ ЦЕНТР</span><h2 id="materials-title">Подготовься к трудоустройству<span>.</span></h2><p>Бесплатные материалы для студентов нефтегазовых направлений. DOCX можно редактировать, PDF — открыть для ознакомления.</p></div><div class="materials-grid">'+materials.map(m=>'<article class="material-card"><div class="material-heading"><span class="material-icon">'+ico('doc',24)+'</span><div><span class="kicker">'+m.kind+'</span><h3>'+m.title+'</h3></div></div><p>'+m.description+'</p><div class="material-actions"><a class="material-download" href="./materials/'+m.id+'.docx" download="'+m.id+'.docx">'+ico('download',17)+' Скачать DOCX</a><button type="button" class="material-preview" data-preview="'+m.id+'">'+ico('pdf',17)+' Смотреть PDF</button></div></article>').join('')+'</div><p class="materials-note">Используйте только достоверные данные о себе. PDF открываются здесь. При необходимости скачайте оригинал для печати.</p></section>';
}
// All four approved materials have exactly one page. Local high-resolution
// previews avoid PDF plug-ins and external viewers in mobile WebViews.
const viewerMarkup=`
<dialog id="material-viewer" class="material-viewer" aria-labelledby="viewer-title">
  <header class="viewer-header">
    <button type="button" id="viewer-back" class="icon-btn viewer-back" aria-label="Назад" autofocus>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
    </button>
    <div class="viewer-heading"><span class="kicker">МАТЕРИАЛЫ · PDF</span><h2 id="viewer-title"></h2></div>
    <a id="viewer-download" class="viewer-download" download target="_blank" rel="noopener noreferrer" aria-label="Скачать оригинальный PDF">${ico('download',19)}<span>Скачать</span></a>
  </header>
  <div class="viewer-controls" aria-label="Масштаб страницы">
    <span class="viewer-page">1 из 1</span>
    <div class="viewer-zoom"><button type="button" id="viewer-minus" aria-label="Уменьшить">−</button><button type="button" id="viewer-reset" aria-label="Вернуть исходный масштаб">100%</button><button type="button" id="viewer-plus" aria-label="Увеличить">+</button></div>
  </div>
  <div class="viewer-scroll">
    <div id="viewer-status" class="viewer-status" role="status">Загрузка страницы…</div>
    <div id="viewer-error" class="viewer-status" hidden>Не удалось загрузить страницу.<button type="button" id="viewer-retry">Повторить</button><a id="viewer-original" target="_blank" rel="noopener noreferrer">Открыть оригинал</a></div>
    <div id="viewer-paper" class="viewer-paper" hidden><img id="viewer-image" draggable="false" alt=""></div>
  </div>
  <footer class="viewer-footer">Просмотр документа · оригинал доступен для скачивания</footer>
</dialog>`;
export function initMaterials(){
 const panel=document.querySelector('#materials-panel');if(!panel)return;
 if(document.querySelector('#material-viewer'))return;
 // Preserve existing DOCX downloads. PDF preview never calls an external viewer.
 if(inTelegram)panel.querySelectorAll('a.material-download').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();openExternal(a.href);}));
 panel.insertAdjacentHTML('afterend',viewerMarkup);
 const dialog=document.querySelector('#material-viewer');
 const get=id=>dialog.querySelector('#viewer-'+id);
 const scroll=dialog.querySelector('.viewer-scroll'),paper=get('paper'),img=get('image');
 const status=get('status'),error=get('error'),minus=get('minus'),plus=get('plus'),reset=get('reset');
 let active=null,origin=null,zoom=100;
 function scale(next){
   zoom=Math.max(100,Math.min(300,next));
   paper.style.width=zoom+'%';
   reset.textContent=zoom+'%';
   minus.disabled=zoom<=100;plus.disabled=zoom>=300;
   if(zoom===100)scroll.scrollLeft=0;
 }
 function loadPage(){
   if(!active)return;
   paper.hidden=true;status.hidden=false;error.hidden=true;
   img.onload=()=>{if(!dialog.open)return;status.hidden=true;error.hidden=true;paper.hidden=false;};
   img.onerror=()=>{if(!dialog.open)return;status.hidden=true;paper.hidden=true;error.hidden=false;};
   img.src='./materials/previews/'+active.id+'.png?v=0121';
   if(img.complete&&img.naturalWidth>0)img.onload();
 }
 function close(){if(dialog.open)dialog.close();}
 function open(item,button){
   if(dialog.open)return;
   active=item;origin=button;
   get('title').textContent=item.title;
   const pdf='./materials/'+item.id+'.pdf';
   get('download').href=pdf;get('download').download=item.id+'.pdf';
   get('original').href=pdf;
   img.alt=item.title+' — страница 1';
   scale(100);
   dialog.showModal();
   document.body.classList.add('dialog-open');
   setBack(close);
   scroll.scrollTop=0;scroll.scrollLeft=0;
   loadPage();
 }
 panel.querySelectorAll('button[data-preview]').forEach(button=>button.addEventListener('click',()=>{
   const item=materials.find(m=>m.id===button.dataset.preview);if(item)open(item,button);
 }));
 get('back').addEventListener('click',close);
 minus.addEventListener('click',()=>scale(zoom-25));
 plus.addEventListener('click',()=>scale(zoom+25));
 reset.addEventListener('click',()=>scale(100));
 get('retry').addEventListener('click',()=>{img.removeAttribute('src');loadPage();});
 // On WebViews that do not support native downloads, the original-file link
 // remains available. Only an explicit download/fallback action can leave the app.
 if(inTelegram)get('original').addEventListener('click',e=>{e.preventDefault();openExternal(get('original').href);});
 dialog.addEventListener('close',()=>{
   img.onload=null;img.onerror=null;img.removeAttribute('src');
   paper.hidden=true;active=null;
   document.body.classList.remove('dialog-open');setBack(null);
   origin?.focus({preventScroll:true});origin=null;
 });
}
