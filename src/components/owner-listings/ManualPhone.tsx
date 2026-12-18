'use client';
import {useEffect,useState,useRef} from 'react';
import {Phone,History,ExternalLink,KeyRound,Trash2,ArrowRight} from 'lucide-react';
import {useCommunications} from '@/components/communications/useCommunications';

type Change={at:string;operator:string;source:string;link:string;before:string;after:string;from:string;to:string;via:string};
type Offer={id:string;phone?:string;portalLabel?:string;source:string;originalLink?:string;link:string;phoneInfo?:string};
const label=(s:string)=>({phone:'Fără telefon',selected:'Telefon completat',queued:'Invitație în coadă',ready:'Gata de trimitere',blocked:'Blocat',consent:'Acord în așteptare',connection:'Conectare necesară'} as Record<string,string>)[s]||s;
export function ManualPhone({row,edit,refresh}:{row:Offer;edit:boolean;refresh:()=>Promise<unknown>}){
  const api=useCommunications();
  const [value,setValue]=useState(row.phone||''),[busy,lock]=useState(false),[error,fail]=useState(''),[note,say]=useState('');
  const [changes,setChanges]=useState<Change[]>([]),[revision,bump]=useState(0);
  const old=useRef(row.phone||'');
  const link=row.originalLink||row.link;
  useEffect(()=>{
    let current=true;
    api('prospecting','POST',{action:'phoneHistory',id:row.id}).then(r=>{if(current)setChanges(r.changes||[]);})
      .catch(()=>{if(current)fail('Istoricul nu este disponibil momentan.');});
    return ()=>{current=false;};
  },[api,row.id,revision]);
  useEffect(()=>{
    if(!value&&!old.current&&row.phone){old.current=row.phone;setValue(row.phone);}
  },[row.phone,value]);
  async function save(clear=false){
    if(busy)return;
    const phone=clear?null:value.trim();
    if(!clear&&!/^(?:0|\+40|0040)7\d{8}$/.test((phone||'').replace(/[\s.()-]/g,''))){
      fail('Introdu un număr mobil românesc complet, de exemplu 07xx xxx xxx.');say('');return;
    }
    const expected=old.current;
    if(expected&&!window.confirm((clear?'Ștergi numărul':'Înlocuiești numărul')+' din această fișă? Orice invitație în așteptare va fi anulată.'))return;
    lock(true);fail('');say('');
    try{
      const payload={action:'manualPhone',id:row.id,phone,expected,replace:!!expected};
      let result=await api('prospecting','POST',payload);
      if(result.confirm==='duplicate'){
        if(!window.confirm('Acest număr apare deja la „'+result.title+'”. Confirmi că aparține și acestei proprietăți? Se păstrează o singură primă contactare.'))return;
        result=await api('prospecting','POST',{...payload,duplicateId:result.id});
      }
      if(!result.saved)throw Error('Fișa s-a modificat sau există mai multe dubluri. Reîncarcă și verifică anunțurile.');
      old.current=phone?'+40'+phone.replace(/\D/g,'').slice(-9):'';
      setValue(old.current);bump(n=>n+1);
      say((clear?'Numărul a fost șters.':result.unchanged?'Numărul era deja salvat.':'Telefon completat. Nu s-a trimis niciun mesaj.')+(result.cancelled?' Invitația a fost anulată.':'')+(result.held?' Proprietatea rămâne suspendată până alegi „Reia”.':''));
      await refresh().catch(()=>fail('Modificarea este salvată. Reîncarcă lista.'));
    }catch(e){fail(e instanceof Error?e.message:'Verifică numărul și reîncearcă.');}
    finally{lock(false);}
  }
  if(!edit&&!changes.length&&!error)return null;
  return <section className="pc-edit">
    {edit&&<><div className="pc-line"><label htmlFor="manual-prospect-phone"><Phone size={16}/> Telefon</label>
      {link?.startsWith('https://')&&<a href={link} target="_blank" rel="noreferrer">Verifică pe {row.originalLink?row.portalLabel:row.source==='imoradar24'?'Imoradar24':row.portalLabel||row.source} <ExternalLink size={14}/></a>}</div>
    <div className="pc-controls">
      <input id="manual-prospect-phone" type="tel" autoComplete="off" maxLength={40} placeholder="07xx xxx xxx" value={value}
        disabled={busy} onChange={e=>{setValue(e.target.value);say('');fail('');}}/>
      <button className="wa-btn wa-primary" disabled={busy||!value.trim()} onClick={()=>save()}>{busy?'Se salvează…':'Salvează numărul'}</button>
      {old.current&&<button className="wa-btn" disabled={busy} aria-label="Șterge numărul" title="Șterge numărul" onClick={()=>save(true)}><Trash2 size={16}/></button>}
    </div>
    {!note&&<p>{!row.phone&&row.phoneInfo?row.phoneInfo+' ':''}Verifică numărul în anunț. Salvarea păstrează regulile și pauzele de expediere.</p>}</>}
    {note&&<p role="status">{note}</p>}{error&&<p role="alert">{error}</p>}
    {!!changes.length&&<details><summary><History size={15}/> Istoric telefon · {changes.length}</summary>
      {changes.map(c=><div key={c.at} className="pc-log"><strong>{c.before} → {c.after}</strong> · {label(c.from)} → {label(c.to)}
        <p>{c.operator} · {new Date(c.at).toLocaleString('ro-RO')} · {c.via}</p>
        {c.link?.startsWith('https://')?<a href={c.link} target="_blank" rel="noreferrer">{c.source} <ExternalLink size={12}/></a>:c.source}</div>)}
    </details>}
  </section>;
}
export function PhoneAccess(){
  const api=useCommunications();
  const [token,setToken]=useState(''),[expires,setExpiry]=useState<number>(),[error,fail]=useState(''),[busy,lock]=useState(false);
  useEffect(()=>{let mounted=true;api('prospecting','POST',{action:'phoneKey',operation:'status'}).then(r=>{if(mounted)setExpiry(r.expires||0);}).catch(()=>{if(mounted)fail('Starea cheii este indisponibilă.');});return()=>{mounted=false;};},[api]);
  const active=!!expires&&expires>Date.now();
  async function change(operation:'generate'|'revoke'){
    if(busy||active&&!window.confirm('Cheia curentă va deveni imediat inutilizabilă. Continui?'))return;
    lock(true);fail('');
    try{const r=await api('prospecting','POST',{action:'phoneKey',operation});setToken(r.key||'');setExpiry(r.expires);}
    catch{fail('Nu s-a putut modifica cheia.');}finally{lock(false);}
  }
  return <details className="pc-edit"><summary><KeyRound size={16}/> API · Completare telefoane</summary>
    <p>Acces doar la lista proprie fără telefon și modificarea numerelor înainte de contactare. Valabilitate de 90 de zile. Nu permite expedieri.</p>
    <p>GET /api/prospecting/pending-phone · PATCH /api/prospecting/&#123;id&#125;/phone</p>
    {active&&<p>Activă până la {new Date(expires!).toLocaleDateString('ro-RO')}</p>}
    {token&&<><p>Salvează cheia acum. Nu o vei mai putea afișa.</p><input aria-label="Cheie API telefoane" readOnly type="password" value={token} onFocus={e=>e.target.select()}/><button className="wa-btn" onClick={()=>navigator.clipboard.writeText(token).then(()=>setToken('')).catch(()=>fail('Selectează cheia și copiaz-o manual.'))}>Copiază și ascunde</button></>}
    <div className="pc-controls"><button className="wa-btn" disabled={busy||expires===undefined} onClick={()=>change('generate')}>{active?'Înlocuiește cheia':'Generează cheia'} <ArrowRight size={14}/></button>
    {active&&<button className="wa-btn" disabled={busy} onClick={()=>change('revoke')}>Revocă</button>}</div>{error&&<p role="alert">{error}</p>}
  </details>;
}
