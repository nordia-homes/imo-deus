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
  const shown=e=>!!e&&Array.from(e.getClientRects()).some(r=>r.width>0&&r.height>0)&&
    (e.checkVisibility?e.checkVisibility({opacityProperty:true,visibilityProperty:true}):getComputedStyle(e).visibility==='visible'&&getComputedStyle(e).opacity!=='0')
    &&!e.closest('footer,nav,header,[aria-hidden="true"],[class*="recommend" i],[data-testid*="recommend" i],.similar-ads');
  const visible=s=>Array.from(document.querySelectorAll(s)).filter(shown);
  const clean=t=>String(t||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
  const text=clean(document.body?.innerText);
  if(/verifica daca esti om|verificare de securitate|nu sunt robot|confirm[a-z]* ca esti om|activitate neobisnuita|unusual traffic|verifica ca esti om|verify you are human|security verification|just a moment|acces restrictionat|confirmati ca nu sunteti un robot|too many requests/.test(text)||visible('iframe[src*="captcha" i],#challenge-running').length)return {status:'challenge'};
  if(/acest anunt nu mai este disponibil|acest anunt a expirat|anuntul a fost dezactivat|anuntul a fost sters/.test(text))return {status:'unavailable'};
  if(visible('input[type="password"]').length||/pentru a vedea numarul.{0,60}(autentifi|conect)|autentifica-te pentru a (vedea|afisa)/.test(text))return {status:'login'};
  const selector={
    olx:'[data-testid*="phone" i], [data-cy*="phone" i], [data-testid*="contact" i] a[href^="tel:"], [data-testid*="seller" i] a[href^="tel:"],main a[href^="tel:"]',
    publi24:'.show-phone, .showPhone, #showPhone, [class*="phone" i], [id*="telefon" i], .contact-data a[href^="tel:"], main a[href^="tel:"]',
    anuntul:'.anunt_tel a,.anunt_tel [data-setcount="telefon"]'
  }[provider];
  const numbers=new Set();
  // Parse only complete numbers within a contact control. A label, a copy
  // button or a line break can share the same OLX phones-container.
  function collect(value){
    const text=clean(value).replace(/[\u200b\u200e\u200f\u2060\ufeff]/g,'').replace(/[‐‑‒–—−]/g,'-');
    const sep='[\\s.()\\-]*';
    const match=new RegExp('(?:0|(?:\\+40|0040)'+sep+'(?:\\(0\\)'+sep+')?)'+sep+'[237](?:'+sep+'\\d){8}','g');
    for(const part of text.split(/\n+(?=\s*(?:0[237]|0040|\+40))/))for(const m of part.matchAll(match)){
      const left=part.slice(0,m.index),right=part.slice(m.index+m[0].length);
      if(/[\d+x*#][\s.()\-]*$|[a-z]$/.test(left)||/^[\s.()\-]*[\dx*#]|^[a-z]/.test(right))continue;
      numbers.add('0'+m[0].replace(/\D/g,'').slice(-9));
    }
  }
  for(const node of visible(selector)){
    const href=node.getAttribute('href');
    if(/^tel:/i.test(href||''))collect(href.slice(4));
    if(provider==='olx'||!href||/^tel:/i.test(href))collect(node.innerText);
  }
  if(numbers.size>1)return {status:'ambiguous'};
  if(numbers.size===1)return {status:'available',phone:[...numbers][0]};
  if(visible('[role="dialog"],#onetrust-banner-sdk,#didomi-host .didomi-popup-container').length)return {status:'attention'};
  if(allowClick){
    const candidates=visible('button,[role="button"],a[href="#"],.anunt_tel [data-setcount="telefon"],.show-phone, [data-testid="show-phone"]');
    const btn=candidates.find(e=>{
      if(e.disabled||e.getAttribute('aria-disabled')==='true'||e.closest('a[href]:not([href="#"]),form,[class*="whatsapp" i]'))return false;
      const label=clean(e.innerText||e.getAttribute('aria-label'));
      if(/suna|whatsapp|mesaj|trimite|apeleaza|call now/.test(label))return false;
      if(provider==='olx')return (e.matches('[data-testid="show-phone"]')||e.closest('[data-testid="phones-container"]'))&&
        /^(?:arata|afiseaza|vezi|show)(?:\s+(?:numar(?:ul)?(?: de telefon)?|telefon(?:ul)?|phone(?: number)?))?$/.test(label);
      return provider==='anuntul'&&e.matches('.anunt_tel [data-setcount="telefon"]')||
        /^(?:arata|afiseaza|vezi|dezvaluie|show)\s+(?:numar(?:ul)?(?: de telefon)?|telefon(?:ul)?|phone(?: number)?)\s*$/i.test(label);
    });
    if(btn){
      btn.scrollIntoView({block:'center',inline:'nearest'});
      const r=btn.getBoundingClientRect();
      const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      if(!top||!btn.contains(top))return {status:'attention'};
      btn.click();return {status:'clicked'};
    }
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
    const inspectWindow=async(w,target,allowClick)=>{
      const wc=w.webContents,actual=wc.getURL();
      const login=/\/(?:login|auth|myaccount|cont|account)(?:[/?#]|$)/i.test(actual)||/^https:\/\/(?:auth|accounts)\.olx\.com\//.test(actual);
      if(!sameListing(target,actual,provider))return {status:login?'login':'mismatch'};
      const code='('+inspect.toString()+')('+JSON.stringify(provider)+','+allowClick+')';
      const result=await wc.executeJavaScriptInIsolatedWorld(997,[{code}]);
      return !w.isDestroyed()&&sameListing(target,wc.getURL(),provider)?result:{status:'mismatch'};
    };
    const close=()=>{if(state.win&&!state.win.isDestroyed())state.win.destroy();state.win=null;state.opened='';};
    if(operation==='disconnect'){
      close();state.generation=(state.generation||0)+1;
      if(state.reader&&!state.reader.isDestroyed())state.reader.destroy();
      await profile.clearStorageData();await profile.clearCache();return {status:'disconnected'};
    }
    if(operation==='dismiss'){close();return {status:'closed'};}
    if(operation==='open'){
      const target=url?link(url,provider):portals[provider];if(!target)throw Error('Ofertă invalidă');
      if(state.win&&!state.win.isDestroyed()){
        if(state.opened!==target)return {status:'busy'};
        state.win.show();state.win.focus();return {status:'opened'};
      }
      const w=state.win=popup(true);state.opened=target;
      w.loadURL(target).catch(()=>{});return {status:'opened'};
    }
    if(operation==='confirm'){
      if(url){
        const target=link(url,provider),w=state.win;
        if(!w||w.isDestroyed())return {status:'closed'};
        if(!target||!sameListing(target,state.opened,provider))return {status:'mismatch'};
        try{return await inspectWindow(w,target,false);}catch{return {status:'temporary'};}
      }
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
    const w=state.reader=popup(false);
    let timer;
    try{
      const read=async()=>{
        await w.loadURL(target);let clicked=false;
        for(let i=0;i<19;i++){
          await delay(i===0?1450:700);
          if(w.isDestroyed())return {status:'temporary'};
          const result=await inspectWindow(w,target,!clicked&&i>=2);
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
