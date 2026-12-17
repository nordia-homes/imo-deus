'use client';
import {useEffect,useRef,useState} from 'react';
import {Link2,RefreshCw,X,ShieldCheck,ArrowUpRight} from 'lucide-react';
import {useCommunications} from '@/components/communications/useCommunications';

type Candidate={id:string;uid:string;source:string;link:string;portalLabel?:string;phone?:string;phoneStatus?:string;directCallAt?:string;originalLink?:string;acceptedAt?:string;paused?:boolean;excluded?:boolean;test?:boolean};
export function ImoradarConnect({refresh,rows,uid}:{refresh:()=>Promise<unknown>;rows:Candidate[];uid:string}){
  const api=useCommunications();
  const [status,setStatus]=useState(''),[view,setView]=useState(''),[info,setInfo]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const connected=status==='connected';
  const [desktop,detect]=useState(false),[local,activate]=useState(false),[waiting,wait]=useState(false),[result,setResult]=useState('');
  const key=useRef(''),attempts=useRef(new Set<string>()),syncing=useRef(false);
  useEffect(()=>{
    key.current='';activate(false);wait(false);attempts.current.clear();
    const bridge=window.imodeusDesktop?.imoradarLocal;
    detect(!!bridge);
    if(!bridge)return;
    let alive=true;
    api('prospecting','POST',{action:'imoradar',operation:'desktop'}).then(async v=>{
      if(!alive)return;
      key.current=v.key;
      const state=await bridge({operation:'status',key:v.key});
      if(alive)activate(!!state.connected);
    }).catch(()=>{if(alive)warn('Nu am putut verifica profilul local.');});
    return ()=>{alive=false;};
  },[uid,api]);
  async function localAction(operation:string){
    const bridge=window.imodeusDesktop?.imoradarLocal;
    if(!bridge||busy)return;
    lock(true);warn('');
    try{
      if(!key.current)key.current=(await api('prospecting','POST',{action:'imoradar',operation:'desktop'})).key;
      const response=await bridge({key:key.current,operation});
      if(operation==='start'){wait(true);return;}
      if(operation==='confirm'&&!response.connected){warn('Sesiunea nu a fost confirmată. Finalizează autentificarea în fereastra Imoradar24.');return;}
      activate(!!response.connected);wait(false);attempts.current.clear();setResult('');
      if(response.connected)ref.current?.close();
    }catch{warn('Conectarea locală nu a reușit. Verifică fereastra Imoradar24.');}finally{lock(false);}
  }
  useEffect(()=>{
    const bridge=window.imodeusDesktop?.imoradarLocal;
    if(!local||!bridge||!key.current||syncing.current||connected||document.hidden)return;
    const batch=rows.filter(r=>r.uid===uid&&!r.test&&r.source==='imoradar24'&&!r.phone&&!r.paused&&!r.excluded&&!r.acceptedAt&&!r.directCallAt&&!r.originalLink&&
      !!r.link&&['missing_link','source_review'].includes(r.phoneStatus||'')&&['olx','publi24','anuntul'].includes(r.portalLabel?.toLowerCase().replace(/\.ro$/,'')||'')&&!attempts.current.has(r.id)).slice(0,3);
    if(!batch.length)return;
    const sessionKey=key.current;
    syncing.current=true;
    void (async()=>{
      let saved=0;
      for(const row of batch){
        if(key.current!==sessionKey)break;
        attempts.current.add(row.id);
        try{
          const answer=await bridge({key:sessionKey,operation:'resolve',offer:row.link,provider:row.portalLabel?.toLowerCase().replace(/\.ro$/,'')});
          if(!answer.connected){activate(false);warn('Sesiunea locală a expirat. Reconectează Imoradar24.');break;}
          if(answer.url&&key.current===sessionKey){
            await api('prospecting','POST',{action:'originalLink',mode:window.imodeusDesktop?.localPhone?'local':'desktop',id:row.id,link:answer.url});saved++;
          }else if(answer.reason&&key.current===sessionKey){
            await api('prospecting','POST',{action:'localPhone',operation:'review',id:row.id,reason:answer.reason});
          }
        }catch{warn('Unele linkuri necesită verificare manuală în fișă.');}
      }
      setResult('Ultima verificare locală · '+saved+' linkuri confirmate din '+batch.length+'.');
      await refresh();
    })().catch(()=>warn('Reîncearcă sincronizarea locală.')).finally(()=>{syncing.current=false;});
  },[rows,local,connected,uid,api,refresh]);
  useEffect(()=>{
    let active=true;
    const get=()=>api('prospecting','POST',{action:'imoradar',operation:'status'}).then(v=>{
      if(active){setStatus(v.status||'disconnected');setInfo(v.message||'');}
    }).catch(()=>{if(active)setStatus('unknown');});
    void get();
    const timer=setInterval(()=>{if(!document.hidden&&!view&&!busy)void get();},65000);
    return ()=>{active=false;clearInterval(timer);};
  },[api,view,busy]);
  async function act(operation:string){
    if(busy)return;
    if(operation==='disconnect'&&!window.confirm('Deconectezi profilul Imoradar24 și ștergi sesiunea salvată pentru contul tău?'))return;
    warn('');lock(true);
    try{
      const data=await api('prospecting','POST',{action:'imoradar',operation});
      setStatus(data.status);setView(data.liveViewUrl||'');
      if(['confirm','retry'].includes(operation)){setInfo('Verificare programată.');await refresh();}
      if(operation!=='start')ref.current?.close();
    }catch(e){warn(e instanceof Error?e.message:'Nu am putut verifica sesiunea.');}finally{lock(false);}
  }
  function show(){warn('');ref.current?.showModal();}
  return <div className="pd-connect">
    <button className="pd-connect-button" data-ok={connected||local} onClick={show}><Link2 size={15}/>{local?'Imoradar24 · Local':connected?'Imoradar24 conectat':status==='expired'?'Reconectează Imoradar24':'Conectează Imoradar24'}</button>
    <dialog className="pd-dialog" ref={ref} aria-label="Cont Imoradar24" onClose={()=>setView('')}>
      <header><strong><ShieldCheck size={18}/> Imoradar24 · Profilul meu</strong><button aria-label="Închide" onClick={()=>ref.current?.close()}><X size={20}/></button></header>
      <div className="pd-body">
        {!view&&desktop&&!connected&&<div className="pd-local"><strong>Pe acest calculator · fără Browserbase</strong>
        <p>După autentificare, revino aici pentru confirmare. Lasă pagina de prospectare deschisă pentru verificarea automată a ofertelor tale de pe pagina curentă.</p>
        <div className="pd-actions">{local?<><button className="wa-btn" disabled={busy} onClick={()=>localAction('disconnect')}>Deconectează</button><button className="wa-btn wa-primary" disabled={busy} onClick={()=>{attempts.current.clear();void refresh();}}>Reverifică linkurile</button></>:<>
        <button disabled={busy} className="wa-btn wa-primary" onClick={()=>localAction(waiting?'confirm':'start')}>{waiting?'Am terminat conectarea':'Conectează local'}</button>
        {waiting&&<button className="wa-btn" onClick={()=>localAction('start')}>Redeschide</button>}</>}</div>{result&&<small>{result}</small>}</div>}
        {!view&&!local&&<><h3>{connected?'Cont conectat':'Conectare în cloud'}</h3>
        {!desktop&&!connected&&<p>Pentru conectare locală fără minute Browserbase, folosește ImoDeus Desktop 0.1.15. Poți și să introduci linkul direct din „Vezi fișa”.</p>}
        <p>Autentifică-te direct pe Imoradar24 în fereastra Browserbase. Profilul cloud îți aparține doar ție. ImoDeus nu îți cere parola.</p>
        <p>După confirmare, ImoDeus verifică automat anunțurile tale existente și viitoare, apoi caută numerele prin OLX sau Publi24. În Desktop poți folosi și „Telefoane locale”.</p>
        {info&&<p role="status">{info}</p>}</>}
        {view&&<iframe className="pd-frame" title="Autentificare Imoradar24" src={view} referrerPolicy="no-referrer" sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"/>}
        {error&&<p role="alert">{error}</p>}
        <div className="pd-actions">
          {connected&&<button disabled={busy} className="wa-btn" onClick={()=>act('disconnect')}>Deconectează</button>}
          {connected&&<button disabled={busy} className="wa-btn wa-primary" onClick={()=>act('retry')}><RefreshCw size={16}/> Reverifică linkurile</button>}
          {!connected&&!local&&<button disabled={busy} className="wa-btn wa-primary" onClick={()=>act(view?'confirm':'start')}>{busy?'Se verifică…':view?'Am terminat conectarea':'Deschide Imoradar24 în cloud'} <ArrowUpRight size={16}/></button>}
        </div>
      </div>
    </dialog>
  </div>;
}
