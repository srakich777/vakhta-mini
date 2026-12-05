const tg=window.Telegram?.WebApp;
export const inTelegram=Boolean(tg && ((tg.platform&&tg.platform!=='unknown')||tg.initData));
function call(fn){try{return fn();}catch{return undefined;}}
export function initTelegram(){
  if(!inTelegram)return;
  const sync=()=>{
    document.documentElement.dataset.theme=tg.colorScheme==='dark'?'dark':'light';
    const root=document.documentElement;
    for(const side of ['top','right','bottom','left']){
      const a=Number(tg.safeAreaInset?.[side]||0), b=Number(tg.contentSafeAreaInset?.[side]||0);
      root.style.setProperty(`--safe-${side}`,`${Math.max(0,a+b)}px`);
    }
  };
  sync();call(()=>tg.onEvent('themeChanged',sync));call(()=>tg.onEvent('safeAreaChanged',sync));call(()=>tg.onEvent('contentSafeAreaChanged',sync));
  call(()=>tg.ready());call(()=>tg.expand());
}
let backHandler;
export function setBack(handler){
  if(!inTelegram)return;
  if(backHandler)call(()=>tg.BackButton.offClick(backHandler));
  backHandler=handler;
  if(handler){call(()=>tg.BackButton.onClick(handler));call(()=>tg.BackButton.show());}
  else call(()=>tg.BackButton.hide());
}
export function openExternal(url){if(inTelegram){try{tg.openLink(url);return;}catch{}}window.open(url,'_blank','noopener,noreferrer');}
