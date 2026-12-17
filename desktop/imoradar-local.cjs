// Isolated Chromium profile. Only an authenticated ImoDeus page may request a listing URL.
const {BrowserWindow,ipcMain,session}=require('electron');
const {createHash}=require('node:crypto');
const site='https://www.imoradar24.ro';
const profiles=new Map();
function readPage(html){
  const payload=html.match(/\bdata-page="([^"]+)"/i)?.[1];
  try{return JSON.parse(payload.replaceAll('&quot;','"').replaceAll('&#039;',"'").replaceAll('&amp;','&')).props;}catch{return null;}
}
function destination(raw,provider){
  try{
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.port||u.username||u.password||![provider+'.ro','www.'+provider+'.ro'].includes(u.hostname))return '';
    if(!(provider==='anuntul'?/^\/anunt-[^/]+-[a-z\d]{4,}\/?$/i.test(u.pathname):provider==='olx'?/\/oferta\/[^/]+/i.test(u.pathname):/\/anunt(?:uri)?\/.+\.html\/?$/i.test(u.pathname)))return '';
    return u.origin+u.pathname;
  }catch{return '';}
}
function original(props,id,provider){
  if(String(props?.listingMeta?.id)!==id)return '';
  const items=props.sections?.find(x=>x.type==='listing-sources')?.data?.items||[];
  const valid=new Set();
  for(const item of items){
    try{
      const url=new URL(item.inlineAction.href);
      if(destination(url.href,provider))valid.add(destination(url.href,provider));
      else if(url.origin===site&&!url.username&&!url.password&&url.pathname==='/link-extern/'+id&&url.searchParams.get('source')===provider+'.ro')valid.add(url.href);
    }catch{continue;}
  }
  return valid.size===1?[...valid][0]:'';
}
function portalWindow(profile,visible){
  const win=new BrowserWindow({show:visible,title:'Imoradar24 · ImoDeus',width:1120,height:820,autoHideMenuBar:true,
    webPreferences:{session:profile,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  return win;
}
async function resolveRedirect(profile,action,provider){
  const direct=destination(action,provider);if(direct)return direct;
  const win=portalWindow(profile,false);
  try{
    return await new Promise(resolve=>{
      const timer=setTimeout(()=>finish(''),15000);
      function finish(url){clearTimeout(timer);resolve(url);}
      function handle(event,raw){
        try{
          if(new URL(raw).origin===site)return;
          event.preventDefault();finish(destination(raw,provider));
        }catch{event.preventDefault();finish('');}
      }
      win.webContents.on('will-redirect',handle);
      win.webContents.on('will-navigate',handle);
      win.webContents.setWindowOpenHandler(({url})=>{finish(destination(url,provider));return {action:'deny'};});
      win.loadURL(action).catch(()=>finish(''));
    });
  }finally{if(!win.isDestroyed())win.destroy();}
}
function registerImoradar(main){
  ipcMain.handle('imoradar:local',async(event,{key,operation,offer,provider})=>{
    if(event.sender!==main()?.webContents||event.senderFrame!==event.sender.mainFrame||!['https://imodeus.ro','https://studio--studio-652232171-42fb6.us-central1.hosted.app'].includes(new URL(event.senderFrame.url).origin)||
       !/^[a-f0-9]{64}$/.test(key))throw Error('Acces indisponibil.');
    const id=createHash('sha256').update(key).digest('hex');
    let state=profiles.get(id);
    if(!state){
      const profile=session.fromPartition('persist:imoradar-'+id);
      profile.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
      profile.setPermissionCheckHandler(()=>false);
      profile.on('will-download',event=>event.preventDefault());
      state={profile,active:false};profiles.set(id,state);
    }
    const {profile}=state;

    if(operation==='disconnect'){
      state.active=false;
      if(state.win&&!state.win.isDestroyed())state.win.destroy();
      await profile.clearStorageData();await profile.clearCache();return {connected:false};
    }
    if(operation==='start'){
      if(!state.win||state.win.isDestroyed()){
        state.win=portalWindow(profile,true);
        await state.win.loadURL(site+'/cont/autentificare');
      }
      state.win.show();state.win.focus();
      return {connecting:true};
    }
    const load=async link=>{
      const res=await profile.fetch(link,{credentials:'include',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000)});
      return res.ok?readPage(await res.text()):null;
    };
    if(operation==='status'){
      if(!state.active&&!state.checked){
        state.checked=true;
        state.active=(await load(site+'/').catch(()=>null))?.auth?.authenticated===true;
      }
      return {connected:state.active};
    }
    if(operation==='confirm'){
      state.active=(await load(site+'/'))?.auth?.authenticated===true;
      if(state.active&&state.win&&!state.win.isDestroyed())state.win.close();
      return {connected:state.active};
    }
    if(!state.active||operation!=='resolve'||!['olx','publi24','anuntul'].includes(provider))return {connected:false};
    const url=new URL(offer);
    const listingId=url.pathname.match(/^\/oferta\/[^/]+-(\d+)\/?$/)?.[1];
    if(url.origin!==site||!listingId||url.username||url.password||url.search||url.hash)throw Error('Adresă nevalidă.');
    const props=await load(url.href);
    if(props?.auth?.authenticated!==true){state.active=false;return {connected:false};}
    const action=original(props,listingId,provider);
    const urlFound=action?await resolveRedirect(profile,action,provider):'';
    const conflict=!action&&['olx','publi24','anuntul'].some(p=>p!==provider&&original(props,listingId,p));
    return {connected:true,url:urlFound,reason:conflict?'conflict':action?'redirect':'missing'};
  });
}
module.exports={registerImoradar,original,destination};
