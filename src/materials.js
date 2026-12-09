import {inTelegram,openExternal} from './telegram.js';
export const materials=Object.freeze([
 {id:'resume_template',kind:'РЕЗЮМЕ',title:'Шаблон резюме',description:'Редактируемые поля для образования, квалификации и опыта. Место для фотографии по желанию.'},
 {id:'resume_example',kind:'ПРИМЕР',title:'Заполненный пример резюме',description:'Условный пример студента Иванова Ивана. Все индивидуальные сведения вымышлены.'},
 {id:'cover_letter_template',kind:'ПИСЬМО',title:'Сопроводительное письмо',description:'Шаблон обращения к работодателю о производственной практике. Замените поля своими данными.'},
 {id:'internship_checklist',kind:'ЧЕК-ЛИСТ',title:'Чек-лист документов',description:'Отклик, оформление практики, допуск, выезд и зачёт. Перечень условный: уточняйте требования у работодателя и в вузе.'}
]);
const paths={pdf:'<path d="M6 3h8l4 4v14H6zM14 3v5h5M9 13h6m-6 4h6"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',doc:'<path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6m-6 4h6"/>',folder:'<path d="M3 7V5h7l3 3h8v13H3z"/>'};
const ico=(k,n=20)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[k]+'</svg>';
export function materialsMarkup(){
 return '<section id="materials-panel" class="materials-panel" aria-labelledby="materials-title" hidden><div class="materials-intro"><span class="kicker">КАРЬЕРНЫЙ ЦЕНТР</span><h2 id="materials-title">Подготовься к трудоустройству<span>.</span></h2><p>Бесплатные материалы для студентов нефтегазовых направлений. DOCX можно редактировать, PDF — открыть для ознакомления.</p></div><div class="materials-grid">'+materials.map(m=>'<article class="material-card"><div class="material-heading"><span class="material-icon">'+ico('doc',24)+'</span><div><span class="kicker">'+m.kind+'</span><h3>'+m.title+'</h3></div></div><p>'+m.description+'</p><div class="material-actions"><a class="material-download" href="./materials/'+m.id+'.docx" download="'+m.id+'.docx">'+ico('download',17)+' Скачать DOCX</a><a class="material-preview" href="./materials/'+m.id+'.pdf" target="_blank" rel="noopener noreferrer">'+ico('pdf',17)+' Смотреть PDF</a></div></article>').join('')+'</div><p class="materials-note">Используйте только достоверные данные о себе. Если файл не открывается в Telegram, откройте приложение во внешнем браузере.</p></section>';
}
export function initMaterials(){
 const panel=document.querySelector('#materials-panel');if(!panel)return;
 // Direct same-origin downloads in browsers; external HTTPS links for Telegram WebViews.
 // GitHub Pages does not promise attachment headers required by native Telegram downloadFile.
 if(inTelegram)panel.querySelectorAll('a[href]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();openExternal(a.href);}));
}
