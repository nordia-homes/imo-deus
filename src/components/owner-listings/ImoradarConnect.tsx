'use client';
import {useEffect,useRef,useState} from 'react';
import {Link2,RefreshCw,X,ShieldCheck,ArrowUpRight} from 'lucide-react';
import {useCommunications} from '@/components/communications/useCommunications';

export function ImoradarConnect({refresh}:{refresh:()=>Promise<unknown>}){
  const api=useCommunications();
  const [status,setStatus]=useState(''),[view,setView]=useState(''),[info,setInfo]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const connected=status==='connected';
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
    <button className="pd-connect-button" data-ok={connected} onClick={show}><Link2 size={15}/>{connected?'Imoradar24 conectat':status==='expired'?'Reconectează Imoradar24':'Conectează Imoradar24'}</button>
    <dialog className="pd-dialog" ref={ref} aria-label="Cont Imoradar24" onClose={()=>setView('')}>
      <header><strong><ShieldCheck size={18}/> Imoradar24 · Profilul meu</strong><button aria-label="Închide" onClick={()=>ref.current?.close()}><X size={20}/></button></header>
      <div className="pd-body">
        {!view&&<><h3>{connected?'Cont conectat':'Acces la anunțurile originale'}</h3>
        <p>Autentifică-te direct pe Imoradar24 în fereastra Browserbase. Profilul cloud îți aparține doar ție. ImoDeus nu îți cere parola.</p>
        <p>După confirmare, ImoDeus verifică automat anunțurile tale existente și viitoare, apoi caută numerele prin OLX sau Publi24. Pentru OLX, conectează și contul din „Anunțuri proprietari”.</p>
        {info&&<p role="status">{info}</p>}</>}
        {view&&<iframe className="pd-frame" title="Autentificare Imoradar24" src={view} referrerPolicy="no-referrer" sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"/>}
        {error&&<p role="alert">{error}</p>}
        <div className="pd-actions">
          {connected&&<button disabled={busy} className="wa-btn" onClick={()=>act('disconnect')}>Deconectează</button>}
          {connected&&<button disabled={busy} className="wa-btn wa-primary" onClick={()=>act('retry')}><RefreshCw size={16}/> Reverifică linkurile</button>}
          {!connected&&<button disabled={busy} className="wa-btn wa-primary" onClick={()=>act(view?'confirm':'start')}>{busy?'Se verifică…':view?'Am terminat conectarea':'Deschide Imoradar24'} <ArrowUpRight size={16}/></button>}
        </div>
      </div>
    </dialog>
  </div>;
}
