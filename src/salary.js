// Optional salary field. No inference from job schedule, payment status or country.
export function normalizeSalary(s){
 if(!s||typeof s!=='object')return null;
 const n=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e9?v:null;
 const min=n(s.min),max=n(s.max);
 if((min===null&&max===null)||(min!==null&&max!==null&&min>max)||!['RUB','USD','CAD','GBP','EUR','KZT','QAR','SAR','KWD','AED','NOK','AUD','OMR','BHD'].includes(s.currency))return null;
 const period=['month','rotation','hour','day','year','shift','unknown'].includes(s.period)?s.period:'unknown';
 const tax=['net','gross','unknown'].includes(s.tax)?s.tax:'unknown';
 const days=Number.isInteger(s.days)&&s.days>0&&s.days<=366?s.days:null;
 return {min,max,currency:s.currency,period,tax,days};
}
export function salaryText(s){
 s=normalizeSalary(s);if(!s)return null;
 const f=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v);
 const unit={RUB:'₽',USD:'USD',CAD:'CAD',GBP:'£',EUR:'€',KZT:'₸'}[s.currency]||s.currency;
 const amount=s.min!==null&&s.max!==null?(s.min===s.max?f(s.min):f(s.min)+'–'+f(s.max)):s.min!==null?'от '+f(s.min):'до '+f(s.max);
 const p=s.days?'за '+s.days+(s.period==='shift'?' рабочих смен':' рабочих дней'):({month:'за месяц',rotation:'за вахту',hour:'в час',day:'в день',year:'за год',shift:'за смену',unknown:'период не указан'}[s.period]);
 return {amount:amount+' '+unit,details:p+' · '+({net:'на руки',gross:'до вычета налогов',unknown:'налоги не указаны'}[s.tax])};
}
export function salaryComparable(s,group){
 s=normalizeSalary(s);return s&&s.min!==null&&group===salaryGroup(s)?s.min:null;
}
export function salaryGroup(s){
 s=normalizeSalary(s);if(!s||s.period==='unknown')return '';
 return [s.currency,s.period,s.days||0,s.tax].join('|');
}
export function salaryGroupLabel(g){
 const [currency,period,days,tax]=g.split('|');
 return currency+' · '+(Number(days)?'за '+days+(period==='shift'?' рабочих смен':' рабочих дней'):({month:'месяц',rotation:'вахта',hour:'час',day:'день',year:'год',shift:'смена'}[period]||period))+' · '+({net:'на руки',gross:'до налогов',unknown:'налоги не указаны'}[tax]||tax);
}
