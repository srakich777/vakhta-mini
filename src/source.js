import {config} from './config.js';
import {normalizeCatalog,safeUrl} from './model.js?v=0110';
const snapshotUrl=new URL('../data/catalog.json',import.meta.url);
const feedConfigUrl=new URL('../data/feed.json',import.meta.url);
export function validDate(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;}
export function decodeCatalog(raw,{demo=false}={}){
  const envelope=Array.isArray(raw)?{items:raw}:raw;
  if(!envelope||!Array.isArray(envelope.items))throw new Error('Ожидался массив или объект items');
  if(!Array.isArray(raw)&&envelope.schemaVersion!==1)throw new Error('Неподдерживаемая версия каталога');
  const items=normalizeCatalog(envelope.items,{demo});
  if(!demo&&items.some(r=>r.demo))throw new Error('Демозаписи запрещены в реальном каталоге');
  const snapshotDate=validDate(envelope.snapshotDate)?envelope.snapshotDate:'';
  return {items,demo,...(snapshotDate?{snapshotDate}:{})};
}
export function decodePublishedCatalog(raw){
  if(!raw||Array.isArray(raw)||!validDate(raw.snapshotDate))throw new Error('У публичного каталога должна быть корректная дата снимка');
  const result=decodeCatalog(raw);
  if(result.items.some(x=>!validDate(x.checked)||x.checked>result.snapshotDate||!x.sourceName))throw new Error('Нужны корректные даты проверки и источники всех записей');
  return result;
}
export function decodeFeedConfig(raw){
  if(raw?.schemaVersion!==1)throw new Error('Неподдерживаемая версия настройки источника');
  if(raw.catalogUrl===null||raw.catalogUrl==='')return null;
  const url=safeUrl(raw.catalogUrl);if(!url)throw new Error('Нужен публичный HTTPS URL каталога');return url;
}
async function readJson(url,fetcher,signal,ms=5000){
  const c=new AbortController();const abort=()=>c.abort();if(signal?.aborted)c.abort();else signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,ms);
  try{const response=await fetcher(url,{signal:c.signal,cache:'no-store',credentials:'omit'});if(!response.ok)throw new Error(`Источник вернул HTTP ${response.status}`);return await response.json();}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
// Last successful remote response, only for this running app; never mix demo and live data.
let lastRemote;
export async function loadCatalog({signal,settings=config,scenario='',fetcher=fetch}={}){
  const demo=settings.mode==='demo';
  if(!['demo','snapshot','json','auto'].includes(settings.mode))throw new Error('Неизвестный источник каталога');
  if(demo&&scenario==='error')throw new Error('Демонстрационная ошибка источника');
  if(demo&&scenario==='empty')return {items:[],demo};
  if(settings.mode!=='auto'){
    const url=demo?new URL('../data/demo.json',import.meta.url):settings.mode==='snapshot'?snapshotUrl:safeUrl(settings.catalogUrl);
    if(!url)throw new Error('Адрес экспорта не настроен');
    return decodeCatalog(await readJson(url,fetcher,signal),{demo});
  }
  let url=null, warning='';
  try{url=decodeFeedConfig(await readJson(feedConfigUrl,fetcher,signal,2500));}
  catch(e){if(signal?.aborted)throw e;warning='Настройка онлайн-каталога недоступна. Показываем сохранённый каталог.';}
  if(url){
    try{
      const result=decodePublishedCatalog(await readJson(url,fetcher,signal,4500));
      if(lastRemote?.url===url&&result.snapshotDate<lastRemote.result.snapshotDate)throw new Error('Дата каталога пошла назад');
      lastRemote={url,result};return {...result,sourceKind:'remote'};
    }catch(e){if(signal?.aborted)throw e;warning='Онлайн-каталог недоступен. Показываем последнюю доступную копию.';if(lastRemote?.url===url)return {...lastRemote.result,sourceKind:'fallback',sourceWarning:warning};}
  }
  const saved=decodePublishedCatalog(await readJson(snapshotUrl,fetcher,signal,3500));
  return {...saved,sourceKind:warning?'fallback':'snapshot',...(warning?{sourceWarning:warning}:{})};
}
