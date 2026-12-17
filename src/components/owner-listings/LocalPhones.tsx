'use client';
import {useEffect,useRef,useState} from 'react';
import {Phone, X} from 'lucide-react';
import {useCommunications} from '@/components/communications/useCommunications';

type Candidate={id:string;uid:string;source:string;link:string;title?:string;portalLabel?:string;phone?:string;phoneStatus?:string;phoneInfo?:string;directCallAt?:string;originalLink?:string;acceptedAt?:string;paused?:boolean;excluded?:boolean;test?:boolean;jobId?:string;human?:boolean;addedToProspects?:boolean;closed?:boolean;decision?:string};
const names={olx:'OLX',publi24:'Publi24',anuntul:'Anunțul.ro'};
function portal(r:Candidate){return (r.portalLabel||r.source).toLowerCase().replace(/\.ro$/,'');}
const none:Candidate[]=[];
export function LocalPhones({uid,rows=none,refresh}:{uid:string;rows?:Candidate[];refresh?:()=>Promise<unknown>}){
  const api=useCommunications();
  const [key,setKey]=useState(''),[enabled,enable]=useState(false),[selected,select]=useState('olx');
  const [info,say]=useState(''),[busy,lock]=useState(false),[open,show]=useState(''),[tick,pulse]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null),attempted=useRef(new Map<string,number>()),forced=useRef(new Set<string>());
  const generation=useRef(0),working=useRef(false),blocked=useRef(new Map<string,string>());
  useEffect(()=>{
    const current=++generation.current;
    setKey('');blocked.current.clear();attempted.current.clear();forced.current.clear();
    const bridge=window.imodeusDesktop?.localPhone;
    enable(!!bridge);
    if(!bridge||!uid)return;
    api('prospecting','POST',{action:'imoradar',operation:'desktop',phones:true}).then(r=>{
      if(current===generation.current)setKey(r.key);
    }).catch(()=>say('Profil indisponibil. Reîncarcă pagina.'));
    return ()=>{generation.current++;};
  },[uid,api]);
  const pending=rows.filter(r=>r.uid===uid&&r.addedToProspects&&!r.test&&!r.phone&&!r.paused&&!r.jobId&&!r.closed&&!r.human&&!r.excluded&&!r.acceptedAt&&!r.directCallAt&&
    (!r.decision||r.decision==='pending')&&Object.hasOwn(names,portal(r))&&r.phoneStatus&&!['missing_link','source_review','cancelled','available'].includes(r.phoneStatus));
  useEffect(()=>{
    const bridge=window.imodeusDesktop?.localPhone;
    if(!bridge||!key||!refresh||working.current||open||document.hidden)return;
    const row=pending.find(r=>(attempted.current.get(r.id)||0)<=Date.now()&&r.phoneStatus!=='processing');
    if(!row)return;
    const current=generation.current,provider=portal(row),retry=forced.current.delete(row.id);
    working.current=true;lock(true);attempted.current.set(row.id,Date.now()+65000);
    void (async()=>{
      const claim=await api('prospecting','POST',{action:'localPhone',operation:'claim',id:row.id,retry});
      if(generation.current!==current)return;
      if(claim.skip){attempted.current.set(row.id,Date.now()+240000);return;}
      if(!claim.url||!claim.ticket||claim.provider!==provider)throw Error('Sursa nu corespunde.');
      const stop=blocked.current.get(provider);
      const result=stop?{status:stop,phone:undefined}:await bridge({operation:'read',key,url:claim.url,provider}).catch(()=>({status:'temporary',phone:undefined}));
      if(generation.current!==current)return;
      await api('prospecting','POST',{action:'localPhone',operation:'finish',id:row.id,ticket:claim.ticket,status:result.status,phone:result.phone});
      attempted.current.set(row.id,Date.now()+(['temporary','busy'].includes(result.status)?300000:86400000));
      if(['login','challenge','attention'].includes(result.status)){
        blocked.current.set(provider,result.status);
        say('Deschide profilul '+row.portalLabel+' pentru a continua verificarea.');
      }
      await refresh();
    })().catch(()=>{if(generation.current===current)say('Verificarea unei oferte nu a reușit. Reîncearcă din profilul portalului.');})
      .finally(()=>{working.current=false;if(generation.current===current){lock(false);pulse(n=>n+1);}});
  },[rows,key,tick,open,api,refresh]);
  useEffect(()=>{if(enabled&&new URLSearchParams(location.search).get('localPhones')==='olx')dialog.current?.showModal();},[enabled]);
  if(!enabled)return null;
  const matches=pending.filter(r=>portal(r)===selected);
  const retry=()=>{
    blocked.current.delete(selected);
    for(const row of matches){attempted.current.delete(row.id);forced.current.add(row.id);}
    say('');
    pulse(n=>n+1);
  };
  async function act(operation:'open'|'disconnect'|'confirm',url?:string){
    const bridge=window.imodeusDesktop?.localPhone;
    if(!bridge||!key||busy)return;
    if(operation==='disconnect'&&!window.confirm('Ștergi sesiunea acestui portal de pe calculator?'))return;
    try{
      const answer=await bridge({key,operation,provider:selected,url});
      if(answer.status==='opened'){show(selected);say('După autentificare sau verificare, revino și apasă „Am terminat”.');}
      else if(answer.status==='login')say('Finalizează autentificarea în fereastra portalului.');
      else if(operation==='disconnect'){show('');blocked.current.set(selected,'login');say('Sesiunea locală a fost ștearsă.');}
      else{show('');retry();}
    }catch{say('Pagina nu s-a putut deschide. Verifică sursa și linkul anunțului.');}
  }
  return <div className="pd-connect">
    <button className="pd-connect-button" onClick={()=>dialog.current?.showModal()}><Phone size={15}/>{busy?'Se verifică telefonul':refresh?(info?'Telefoane locale · Verifică':'Telefoane locale'):'Conectează OLX local'}</button>
    <dialog className="pd-dialog" ref={dialog} aria-label="Telefoane locale">
      <header><strong><Phone size={17}/> Telefoane · Pe acest calculator</strong><button aria-label="Închide" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
      <div className="pd-body">
        <div className="pd-actions">{Object.entries(names).map(([id,name])=><button key={id} disabled={!!open&&open!==id} className={'wa-btn '+(selected===id?'wa-primary':'')} onClick={()=>{select(id);say('');}}>{name}</button>)}</div>
        <p>Autentifică-te direct pe portal. Profilul rămâne pe acest calculator. Lasă pagina „Proprietăți adăugate” deschisă pentru verificarea automată a ofertelor afișate.</p>
        <div className="pd-actions">
          <button className="wa-btn wa-primary" disabled={!key||busy} onClick={()=>act(open?'confirm':'open')}>{open?'Am terminat':'Deschide '+names[selected as keyof typeof names]}</button>
          {refresh&&<button className="wa-btn" disabled={busy||!!open||!matches.length} onClick={retry}>Reverifică telefoanele ({matches.length})</button>}
          <button className="wa-btn" disabled={!key||busy} onClick={()=>act('disconnect')}>Deconectează</button>
        </div>
        {info&&<p role="status">{info}</p>}
        {matches.map(r=><div key={r.id} className="pd-local"><strong>{r.title}</strong><p>{r.phoneInfo}</p>
          {(r.originalLink||r.source===selected)&&<button className="wa-btn" disabled={busy||!!open} onClick={()=>act('open',r.originalLink||r.link)}>Deschide anunțul în profilul local</button>}</div>)}
      </div>
    </dialog>
  </div>;
}
