'use strict';
const {createHash}=require('node:crypto');
const portals={
  olx:'https://www.olx.ro/myaccount/',
  publi24:'https://www.publi24.ro/',
  anuntul:'https://www.anuntul.ro/login'
};
function link(raw,provider) {
  if(!Object.hasOwn(portals,provider))return '';
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.port||u.username||u.password||![provider+'.ro','www.'+provider+'.ro'].includes(u.hostname))return '';
    const pattern={olx:/^\/(?:d\/)?oferta\/[^/]+-ID[\da-z]+\.html\/?$/i,
      publi24:/^\/anunt(?:uri)?\/.+\.html\/?$/i,anuntul:/^\/anunt-[^/]+-[a-z\d]{4,}\/?$/i}[provider];
    if(pattern.test(u.pathname))return u.origin+u.pathname;
  }catch{}
  return '';
}
function sameListing(before,after,provider) {
  const a=link(before,provider),b=link(after,provider);
  if(!a||!b)return false;
  const id=url=>new URL(url).pathname.replace(/\/$/,'').split('/').pop();
  return provider==='olx'?id(a).split('-ID').pop()===id(b).split('-ID').pop():id(a)===id(b);
}
// Runs in an isolated JS world. Only visible listing contact controls are eligible.
function inspect(provider,allowClick){
  const shown=e=>!!e&&!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).opacity!=='0'
    &&!e.closest('footer,nav,header,[aria-hidden="true"],[class*="recommend" i],[data-testid*="recommend" i],.similar-ads');
  const visible=s=>Array.from(document.querySelectorAll(s)).filter(shown);
  const clean=t=>String(t||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
  const text=clean(document.body?.innerText);
  if(/verifica daca esti om|verifica ca esti om|verify you are human|security verification|just a moment|acces restrictionat|confirmati ca nu sunteti un robot|too many requests/.test(text)||visible('iframe[src*="captcha" i],#challenge-running').length)return {status:'challenge'};
  if(/acest anunt nu mai este disponibil|acest anunt a expirat|anuntul a fost dezactivat|anuntul a fost sters/.test(text))return {status:'unavailable'};
  if(visible('input[type="password"]').length||/pentru a vedea numarul.{0,60}(autentifi|conect)|autentifica-te pentru a (vedea|afisa)/.test(text))return {status:'login'};
  const selector={
    olx:'[data-testid*="phone" i], [data-cy*="phone" i], [data-testid*="contact" i] a[href^="tel:"], [data-testid*="seller" i] a[href^="tel:"],main a[href^="tel:"]',
    publi24:'.show-phone, .showPhone, #showPhone, [class*="phone" i], [id*="telefon" i], .contact-data a[href^="tel:"], main a[href^="tel:"]',
    anuntul:'.anunt_tel a,.anunt_tel [data-setcount="telefon"]'
  }[provider];
  const numbers=new Set();
  for(const node of visible(selector)){
    const value=node.getAttribute('href')?.startsWith('tel:')?node.getAttribute('href').slice(4):node.innerText;
    const compact=clean(value).replace(/[\s.()-]/g,'').replace(/^(?:\+40|0040)/,'0');
    if(/^0[237]\d{8}$/.test(compact))numbers.add(compact);
  }
  if(numbers.size>1)return {status:'ambiguous'};
  if(numbers.size===1)return {status:'available',phone:[...numbers][0]};
  if(visible('[role="dialog"],#onetrust-banner-sdk,#didomi-host .didomi-popup-container').length)return {status:'attention'};
  if(allowClick){
    const candidates=visible('button,[role="button"],a[href="#"],.anunt_tel [data-setcount="telefon"],.show-phone, [data-testid="show-phone"]');
    const btn=candidates.find(e=>{
      if(e.disabled||e.closest('a[href]:not([href="#"]),form,[class*="whatsapp" i]'))return false;
      const label=clean(e.innerText||e.getAttribute('aria-label'));
      if(/suna|whatsapp|mesaj|trimite|apeleaza|call now/.test(label))return false;
      return provider==='olx'&&e.matches('[data-testid="show-phone"]')||
        provider==='anuntul'&&e.matches('.anunt_tel [data-setcount="telefon"]')||
        /^(?:arata|afiseaza|vezi|dezvaluie|show)\s+(?:numar(?:ul)?(?: de telefon)?|telefon(?:ul)?|phone(?: number)?)\s*$/i.test(label);
    });
    if(btn){btn.click();return {status:'clicked'};}
  }
  return {status:'missing'};
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function registerPhones(main){
  const {BrowserWindow,ipcMain,session}=require('electron');
  const profiles=new Map();
  ipcMain.handle('phones:local',async(event,{key,operation,provider,url})=>{
    if(event.sender!==main()?.webContents||event.senderFrame!==event.sender.mainFrame||
      !['https://imodeus.ro','https://studio--studio-652232171-42fb6.us-central1.hosted.app'].includes(new URL(event.senderFrame.url).origin)||
      !/^[a-f0-9]{64}$/.test(key)||!Object.hasOwn(portals,provider))throw Error('Acces indisponibil.');
    const id=createHash('sha256').update(key+':'+provider).digest('hex');
    let state=profiles.get(id);
    if(!state){
      const profile=session.fromPartition('persist:phone-'+id);
      profile.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
      profile.setPermissionCheckHandler(()=>false);
      profile.on('will-download',event=>event.preventDefault());
      profiles.set(id,state={profile});
    }
    const {profile}=state;
    const popup=show=>{
      const w=new BrowserWindow({width:1150,height:840,show,autoHideMenuBar:true,webPreferences:{
        session:profile,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:false}});
      w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      const guard=(ev,dest)=>{
        let ok=false;
        try{const u=new URL(dest);ok=u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
          (u.hostname===provider+'.ro'||u.hostname.endsWith('.'+provider+'.ro')||provider==='olx'&&['auth.olx.com','accounts.olx.com'].includes(u.hostname));}catch{}
        if(!ok)ev.preventDefault();
      };
      w.webContents.on('will-navigate',guard);w.webContents.on('will-redirect',guard);
      return w;
    };
    const close=()=>{if(state.win&&!state.win.isDestroyed())state.win.destroy();state.win=null;};
    if(operation==='disconnect'){
      close();state.generation=(state.generation||0)+1;
      if(state.reader&&!state.reader.isDestroyed())state.reader.destroy();
      await profile.clearStorageData();await profile.clearCache();return {status:'disconnected'};
    }
    if(operation==='open'){
      const target=url?link(url,provider):portals[provider];if(!target)throw Error('Ofertă invalidă');
      if(state.win&&!state.win.isDestroyed()){state.win.show();state.win.focus();return {status:'opened'};}
      const w=state.win=popup(true);
      w.loadURL(target).catch(()=>{});return {status:'opened'};
    }
    if(operation==='confirm'){
      if(state.win&&!state.win.isDestroyed()&&provider==='olx'){
        const address=new URL(state.win.webContents.getURL());
        if(!['www.olx.ro','olx.ro'].includes(address.hostname)||/\/(?:login|auth|account\/login)/.test(address.pathname))return {status:'login'};
      }
      close();return {status:'retry'};
    }
    const target=link(url,provider);
    if(operation!=='read'||!target)throw Error('Link indisponibil.');
    if(state.busy||state.win&&!state.win.isDestroyed())return {status:'busy'};
    state.busy=true;
    const w=state.reader=popup(false),wc=w.webContents;
    let timer;
    try{
      const read=async()=>{
        await w.loadURL(target);let clicked=false;
        for(let i=0;i<13;i++){
          await delay(i===0?1700:650);
          const actual=wc.getURL();
          if(!sameListing(target,actual,provider))return {status:/\/(?:login|auth|myaccount|cont|account)(?:[/?#]|$)/i.test(actual)?'login':'mismatch'};
          const code='('+inspect.toString()+')('+JSON.stringify(provider)+','+(!clicked&&i>=1)+')';
          const result=await wc.executeJavaScriptInIsolatedWorld(997,[{code}]);
          if(!sameListing(target,wc.getURL(),provider))return {status:'mismatch'};
          if(result.status==='clicked')clicked=true;
          else if(result.status!=='missing')return result;
        }
        return {status:'missing'};
      };
      return await Promise.race([read(),new Promise(done=>{timer=setTimeout(()=>done({status:'temporary'}),32000);})]);
    }catch{return {status:'temporary'};}
    finally{clearTimeout(timer);state.busy=false;state.reader=null;if(!w.isDestroyed())w.destroy();}
  });
}
module.exports={registerPhones,inspect,link,sameListing};
