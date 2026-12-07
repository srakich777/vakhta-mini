import {normalizeSalary,salaryComparable} from './salary.js?v=0110';
export const experienceLabels=Object.freeze({none:'Без опыта',entry:'Начальный уровень',required:'Нужен опыт',unknown:'Не указано'});
export const payLabels=Object.freeze({paid:'Оплата подтверждена',stated:'Оплата указана',negotiated:'По договорённости',unpaid:'Без оплаты',unknown:'Оплата не указана'});
export function validPublication(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';const d=new Date(value+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value?value:'';}
export function normalizeExtras(r){return {salary:normalizeSalary(r.salary),experienceLevel:Object.hasOwn(experienceLabels,r.experienceLevel)?r.experienceLevel:'unknown',experience:typeof r.experience==='string'?r.experience:'',minRank:Number.isInteger(r.minRank)&&r.minRank>0&&r.minRank<=8?r.minRank:null,certificates:Array.isArray(r.certificates)?[...new Set(r.certificates.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))]:[],compensationStatus:Object.hasOwn(payLabels,r.compensationStatus)?r.compensationStatus:'unknown',published:validPublication(r.published)};}
export function isNew(r,now=new Date()){if(!validPublication(r.published)||r.demo)return false;const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());const days=(today-Date.parse(r.published+'T00:00:00Z'))/86400000;return days>=0&&days<7;}
export function isPaidPractice(r){return ['confirmed','unconfirmed'].includes(r.status)&&['paid','stated'].includes(r.compensationStatus);}
export function advancedMatch(r,{experienceLevel='',rank='',certificate='',paidOnly=false,newOnly=false,favoritesOnly=false,favorites=new Set(),salaryKnown=false,salaryGroupFilter='',salaryMin=''}={},now=new Date()){
 const comparable=salaryComparable(r.salary,salaryGroupFilter);
 return (!salaryKnown||!!r.salary)&&(!salaryGroupFilter||comparable!==null)&&(!salaryMin||(comparable!==null&&comparable>=Number(salaryMin)))&&(!experienceLevel||r.experienceLevel===experienceLevel)&&(!rank||(rank==='unknown'?r.minRank===null:String(r.minRank)===rank))&&(!certificate||(certificate==='@listed'?r.certificates.length>0:certificate==='@unknown'?r.certificates.length===0:r.certificates.includes(certificate)))&&(!paidOnly||isPaidPractice(r))&&(!newOnly||isNew(r,now))&&(!favoritesOnly||favorites.has(r.id));
}
export const favoriteKey='vakhta-mini:favorites:v1';
export function loadFavorites(storage){try{const a=JSON.parse(storage.getItem(favoriteKey)||'[]');return new Set(Array.isArray(a)?a.filter(x=>typeof x==='string'):[]);}catch{return new Set();}}
export function saveFavorites(storage,ids){try{storage.setItem(favoriteKey,JSON.stringify([...ids]));return true;}catch{return false;}}
