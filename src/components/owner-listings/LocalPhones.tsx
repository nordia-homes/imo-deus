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
  const [offer,setOffer]=useState<{id:string;url:string}|null>(null);
  const dialog=useRef<HTMLDialogElement>(null),attempted=useRef(new Map<string,number>()),forced=useRef(new Set<string>());
  const generation=useRef(0),working=useRef(false),blocked=useRef(new Map<string,string>());
  useEffect(()=>{
    const current=++generation.current;
    setKey('');show('');setOffer(null);say('');blocked.current.clear();attempted.current.clear();forced.current.clear();
    const bridge=window.imodeusDesktop?.localPhone;
    enable(!!bridge);
    if(!bridge||!uid)return;
    api('prospecting','POST',{action:'imoradar',operation:'desktop',phones:true}).then(r=>{
      if(current===generation.current)setKey(r.key);
    }).catch(()=>say('Profil indisponibil. Reîncarcă pagina.'));
    return ()=>{generation.current++;};
  },[uid,api]);
  const pending=rows.filter(r=>r.uid===uid&&r.addedToProspects&&!r.test&&!r.phone&&!r.paused&&!r.jobId&&!r.closed&&!r.human&&!r.excluded&&!r.acceptedAt&&!r.directCallAt&&
    (!r.decision||r.decision==='pending')&&portal(r)!=='publi24'&&Object.hasOwn(names,portal(r))&&r.phoneStatus&&!['missing_link','source_review','cancelled','available','manual_empty'].includes(r.phoneStatus));
  useEffect(()=>{
    const bridge=window.imodeusDesktop?.localPhone;
    if(!bridge||!key||!refresh||working.current||open||document.hidden)return;
    const row=pending.find(r=>!blocked.current.has(portal(r))&&(attempted.current.get(r.id)||0)<=Date.now()&&r.phoneStatus!=='processing');
    if(!row)return;
    const current=generation.current,provider=portal(row),retry=forced.current.delete(row.id);
    working.current=true;lock(true);attempted.current.set(row.id,Date.now()+65000);
    void (async()=>{
      const claim=await api('prospecting','POST',{action:'localPhone',operation:'claim',id:row.id,retry});
      if(generation.current!==current)return;
      if(claim.skip){attempted.current.set(row.id,Date.now()+240000);return;}
      if(!claim.url||!claim.ticket||claim.provider!==provider)throw Error('Sursa nu corespunde.');
      const result=await bridge({operation:'read',key,url:claim.url,provider}).catch(()=>({status:'temporary',phone:undefined}));
      if(generation.current!==current)return;
      await api('prospecting','POST',{action:'localPhone',operation:'finish',id:row.id,ticket:claim.ticket,status:result.status,phone:result.phone});
      attempted.current.set(row.id,Date.now()+(['temporary','busy'].includes(result.status)?300000:86400000));
      if(['login','challenge','attention'].includes(result.status)){
        blocked.current.set(provider,result.status);
        say('Verificarea pe '+(row.portalLabel||provider)+' este în pauză. Deschide anunțul „'+row.title+'” pentru a continua.');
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
  async function act(operation:'open'|'disconnect'|'confirm'|'dismiss',row?:Candidate){
    const bridge=window.imodeusDesktop?.localPhone;
    if(!bridge||!key||busy||working.current)return;
    if(operation==='disconnect'&&!window.confirm('Ștergi sesiunea acestui portal de pe calculator?'))return;
    const current=generation.current;
    const url=row?(row.originalLink||row.link):offer?.url;
    working.current=true;lock(true);
    try{
      const answer=await bridge({key,operation,provider:selected,url});
      if(generation.current!==current)return;
      if(answer.status==='opened'){
        show(selected);setOffer(row&&url?{id:row.id,url}:null);
        say(row?'În anunț, apasă „Arată”. Când vezi numărul, lasă fereastra deschisă, revino aici și apasă „Preia numărul”.':'După autentificare sau verificare, revino și apasă „Am terminat”.');
      }else if(operation==='disconnect'||operation==='dismiss'||answer.status==='closed'){
        show('');setOffer(null);
        if(operation==='disconnect'){blocked.current.set(selected,'login');say('Sesiunea locală a fost ștearsă.');}
        else say(answer.status==='closed'&&operation==='confirm'?'Fereastra a fost închisă. Redeschide anunțul și lasă numărul vizibil.':'');
      }else if(answer.status==='retry'){
        show('');setOffer(null);retry();
      }else if(offer&&operation==='confirm'&&answer.status==='available'&&answer.phone&&refresh){
        const id=offer.id;
        const claim=await api('prospecting','POST',{action:'localPhone',operation:'claim',id,retry:true});
        if(generation.current!==current)return;
        if(claim.skip){say('Oferta este în curs de verificare. Lasă numărul vizibil și reîncearcă peste câteva secunde.');return;}
        const source=new URL(offer.url);
        source.search='';source.hash='';
        const same=claim.provider===selected&&claim.url===source.href;
        const saved=await api('prospecting','POST',{action:'localPhone',operation:'finish',id,ticket:claim.ticket,
          status:same?'available':'mismatch',phone:same?answer.phone:undefined});
        if(generation.current!==current)return;
        if(!saved.saved){say('Linkul s-a schimbat. Închide fereastra și verifică anunțul din fișă.');return;}
        attempted.current.set(id,Date.now()+86400000);
        show('');setOffer(null);say('Numărul a fost salvat în fișa proprietății.');
        await bridge({key,operation:'dismiss',provider:selected}).catch(()=>{});
        await refresh();
      }else{
        const messages:Record<string,string>={
          login:'Finalizează autentificarea în fereastra portalului.',
          challenge:'Finalizează personal verificarea de securitate pe portal, apoi reia preluarea.',
          attention:'Portalul cere o alegere. Verifică fereastra anunțului.',
          missing:'Numărul nu este încă vizibil. Apasă „Arată” în anunț și lasă pagina deschisă.',
          ambiguous:'Sunt afișate mai multe numere. Nu s-a salvat niciunul.',
          unavailable:'Acest anunț nu mai este disponibil.',
          busy:'Închide mai întâi cealaltă fereastră a portalului.',
          mismatch:'Pagina deschisă nu mai corespunde ofertei. Revino la anunțul inițial.'
        };
        say(messages[answer.status]||'Verifică fereastra portalului și reîncearcă.');
      }
    }catch{say('Nu am putut verifica oferta. Actualizează lista și reîncearcă.');}
    finally{working.current=false;if(generation.current===current){lock(false);pulse(n=>n+1);}}
  }
  return <div className="pd-connect">
    <button className="pd-connect-button" onClick={()=>dialog.current?.showModal()}><Phone size={15}/>{busy?'Se verifică telefonul':refresh?(info?'Telefoane locale · Verifică':'Telefoane locale'):'Conectează OLX local'}</button>
    <dialog className="pd-dialog" ref={dialog} aria-label="Telefoane locale">
      <header><strong><Phone size={17}/> Telefoane · Pe acest calculator</strong><button aria-label="Închide" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
      <div className="pd-body">
        <div className="pd-actions">{Object.entries(names).filter(([id])=>id!=='publi24').map(([id,name])=><button key={id} disabled={busy||!!open&&open!==id} className={'wa-btn '+(selected===id?'wa-primary':'')} onClick={()=>{select(id);say('');}}>{name}</button>)}</div>
        <p>Autentifică-te direct pe portal. Profilul rămâne pe acest calculator. Lasă pagina „Proprietăți adăugate” deschisă pentru verificarea automată a ofertelor afișate. Publi24 este verificat direct pe server.</p>
        <div className="pd-actions">
          <button className="wa-btn wa-primary" disabled={!key||busy} onClick={()=>act(open?'confirm':'open')}>{open?(offer?'Preia numărul':'Am terminat'):'Deschide '+names[selected as keyof typeof names]}</button>
          {open&&<button className="wa-btn" disabled={busy} onClick={()=>act('dismiss')}>Închide fereastra</button>}
          {refresh&&<button className="wa-btn" disabled={busy||!!open||!matches.length} onClick={retry}>Reverifică telefoanele ({matches.length})</button>}
          <button className="wa-btn" disabled={!key||busy} onClick={()=>act('disconnect')}>Deconectează</button>
        </div>
        {info&&<p role="status">{info}</p>}
        {matches.map(r=><div key={r.id} className="pd-local"><strong>{r.title}</strong><p>{r.phoneInfo}</p>
          {(r.originalLink||r.source===selected)&&<button className="wa-btn" disabled={busy||!!open} onClick={()=>act('open',r)}>Deschide anunțul în profilul local</button>}</div>)}
      </div>
    </dialog>
  </div>;
}
