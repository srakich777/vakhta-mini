import {normalizeExtras,advancedMatch} from './features.js?v=0110';
export const statuses = Object.freeze({
  confirmed: {label:'Подтверждённая практика в буровой бригаде', short:'В составе бригады', tone:'green'},
  unconfirmed: {label:'Практика (без подтверждения бригады)', short:'Практика (без подтверждения)', tone:'amber'},
  vacancy: {label:'Обычная вакансия помбура', short:'Вакансия помбура', tone:'blue'},
  adjacent: {label:'Смежная вакансия', short:'Смежные вакансии', tone:'purple'}
});
export function safeUrl(value){try{const u=new URL(value);return u.protocol==='https:' && !u.username && !u.password ? u.href : null;}catch{return null;}}
const nonempty=v=>typeof v==='string' && v.trim().length>0;
export function normalizeCatalog(raw, {demo=false}={}){
  if(!Array.isArray(raw)) throw new Error('Ожидался массив записей каталога');
  const ids=new Set();
  return raw.map((r,i)=>{
    const fail=()=>{throw new Error(`Некорректная запись каталога №${i+1}`);};
    if(!r || !['id','title','company','region','location','description','status','statusEvidence'].every(k=>nonempty(r[k]))) fail();
    if(ids.has(r.id)||!Object.hasOwn(statuses,r.status)||!Array.isArray(r.requirements)||!r.requirements.every(nonempty)) fail();
    const sourceUrl=safeUrl(r.sourceUrl), applyUrl=safeUrl(r.applyUrl);
    if(!sourceUrl||!applyUrl) fail();
    ids.add(r.id);
    return {...normalizeExtras(r),country:nonempty(r.country)?r.country:'Страна не указана',checked:nonempty(r.checked)?r.checked:'',sourceName:nonempty(r.sourceName)?r.sourceName:'',format:nonempty(r.format)?r.format:'',id:r.id,title:r.title,company:r.company,region:r.region,location:r.location,description:r.description,status:r.status,statusEvidence:r.statusEvidence,requirements:[...r.requirements],sourceUrl,applyUrl,demo:demo||r.demo===true};
  });
}
export function filterCatalog(items,filters={}){
  const {query='',country='',region='',status=''}=filters;
  const q=query.toLocaleLowerCase('ru').trim().split(/\s+/).filter(Boolean);
  return items.filter(r=>advancedMatch({...r,...normalizeExtras(r)},filters)&&(!country||r.country===country)&&(!region||r.region===region)&&(!status||r.status===status)&&q.every(w=>[r.title,r.company,r.country,r.region,r.location,r.description,r.format,...r.requirements].join(' ').toLocaleLowerCase('ru').includes(w)));
}
export function getRegions(items){return [...new Set(items.map(r=>r.region))].sort((a,b)=>a.localeCompare(b,'ru'));}

export function getCountries(items){return [...new Set(items.map(r=>r.country))].sort((a,b)=>a.localeCompare(b,'ru'));}
