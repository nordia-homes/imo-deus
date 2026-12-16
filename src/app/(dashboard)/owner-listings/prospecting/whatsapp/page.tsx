'use client';

import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { MessageCircle, Settings2, RefreshCw, Pause, Play, ExternalLink, CheckCircle2 } from 'lucide-react';
import type {BotChoice} from '@/lib/communications/prospecting/discovery';
import { addressQuestion,contractText,termsQuestion,testTemplateName,asksCollaboration,invitation,terms,signing,requestRLV } from '@/lib/communications/prospecting/collaboration';
import {displayAddress,type OwnerAddress} from '@/lib/communications/prospecting/owner-address';
import {stage,validReminder,reminderCopy} from '@/lib/communications/prospecting/follow';
import { practiceCases } from '@/lib/communications/prospecting/academy';
import { useCommunications } from '@/components/communications/useCommunications';
import { useUser } from '@/firebase';
import { defaults, fields, portal, localTime, type Settings } from '@/lib/communications/prospecting/settings';
import type { Connection } from '@/lib/communications/model';

type Row = {
  ownerAddress?:OwnerAddress;addressComplete?:boolean;termsAcceptedAt?:string;termsQuote?:string;planRequestedAt?:string;planRequestPending?:boolean;farewellPending?:boolean;
  test?:boolean;
  planIds?:string[]; missing?:string; blocked?:string; mediaError?:string; coveredLevels?:string[]; promisedFor?:number; followAt?:number; followCount?:number;
  facts?:Record<string,{at:string;text:string}>;pendingDocument?:boolean;
  assignment?:string; finance?:Finance;financeVersion?:string;
  id:string; uid:string; title:string; location:string; price:string; source:string; link:string; image:string;
  addedAt:number; score:number; matches:number; reasons:Record<string,number>; state:string; reason?:string;
  phone?:string; consent?:boolean; consentSource?:string; acceptedAt?:string; summary?:string; intent?:string;
  lastReply?:string; excluded?:boolean; paused?:boolean; human?:boolean; closed?:boolean; decision?:string;decisionQuote?:string;contractSentAt?:string;contractPending?:boolean;contractStatus?:string;rlv?:string;
  draft?:string; replyId?:string; conversationId?:string; replyState?:string; nextCheck?:number;
};
type Draft={name:string;at:string};
type Data = {
  manager:boolean;account:{monthly:number;currency:string;configured:boolean;used:number;until:string;processing:boolean;documents:boolean};
  deliveryAllowed?:boolean;liveAllowed?:boolean;
  whatChimp?:{mode:'test'|'live'|'locked';phone?:string;id:string;connectionId:string;uid?:string};testPreview?:string;
  planScannerReady?:boolean;scannerConfigured?:boolean;lagSeconds?:number;backlog?:number;
  agencyDraft?:Draft;personalDraft?:Draft;
  uid:string; admin:boolean; configured:boolean; settings:Settings; limit:number; used:number; own:number; today:number;
  available:number; next:number; lastRun?:string; nextRun?:number; error?:string; version:string; cursor:string|null;
  agents:{id:string;name:string}[]; connections:(Connection&{endpointId?:string;testWebhook?:string})[]; items:Row[];
};
type Template = {providerId?:string;updatedAt?:string;editable?:boolean;name:string;language:string;bodyParameterCount:number;components:{type:string;text?:string}[];status:string;sendable:boolean;category:string};
type Report = Awaited<ReturnType<typeof import('@/lib/communications/prospecting/report').report>>;
type Run = (action:string,payload?:Record<string,unknown>)=>Promise<any>;
const style='rounded-xl border border-border/80 bg-background px-3 py-2.5 text-sm min-w-0 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60';
const btn=style+' inline-flex items-center justify-center gap-2 font-medium hover:bg-muted disabled:opacity-50';
const primary=btn+' !border-transparent !bg-[#007d68] !text-white hover:!bg-[#006858] shadow-sm';
const panel='min-w-0 rounded-2xl border border-border/70 bg-card p-4 shadow-[0_2px_8px_rgba(11,63,54,0.04)] sm:p-5';
const muted='text-sm text-muted-foreground';
const grid='grid gap-3 sm:grid-cols-2 xl:grid-cols-4';
const states:Record<string,string>={selected:'Selectat',connection:'Lipsește conexiunea',phone:'Se caută telefonul',consent:'Verifică acordul',blocked:'Blocat',ready:'Pregătit',queued:'În coadă',deferred:'Amânat',sending:'Se trimite',accepted:'Acceptat de furnizor',delivered:'Livrat',read:'Citit',failed:'Eșuat',unknown:'De reconciliat',error:'Necesită verificare'};
const fieldNames={title:'Titlu',location:'Zonă',price:'Preț',area:'Suprafață',link:'Link',name:'Proprietar'};
const format=(t?:string|number)=>t ? new Date(t).toLocaleString('ro-RO',{timeZone:'Europe/Bucharest',dateStyle:'short',timeStyle:'short'}) : '—';
const message=(e:unknown)=>e instanceof Error ? e.message : 'Operație nereușită.';
function Label({title,children}:{title:string;children:ReactNode}) {
  return <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">{title}{children}</label>;
}
function Check({title,value,onChange}:{title:string;value:boolean;onChange:(v:boolean)=>void}) {
  return <label className="inline-flex items-center gap-2 text-sm"><input className="size-4 accent-emerald-700" type="checkbox" checked={value} onChange={e=>onChange(e.target.checked)}/>{title}</label>;
}
function Routing({s,agents,update}:{s:Settings;agents:Data['agents'];update:(patch:Partial<Settings>)=>void}) {
  type Rule=Settings['routing'][number];
  const edit=(index:number,patch:Partial<Rule>)=>update({routing:s.routing.map((rule,i)=>i===index?{...rule,...patch}:rule)});
  return <details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-medium">Distribuire pe zone · {s.routing.length} reguli</summary>
    <p className={muted+' my-3'}>Rezervările CRM au prioritate. Dintre agenții în program, zona cea mai specifică are prioritate. La egalitate, agenții primesc proprietăți pe rând. Zonele fără reguli merg la responsabilul implicit. În afara programului unei zone, selecția așteaptă.</p>
    {s.routing.map((rule,i)=><div key={i} className="space-y-3 border-t py-4">
      <div className={grid}>
        <Label title="Agent"><select className={style} value={rule.uid} onChange={e=>edit(i,{uid:e.target.value})}>
          {agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Label>
        <Label title="Zone, separate prin virgulă"><input className={style} value={rule.zones} onChange={e=>edit(i,{zones:e.target.value})}/></Label>
        <Label title="De la"><input className={style} type="time" value={rule.start} onChange={e=>edit(i,{start:e.target.value})}/></Label>
        <Label title="Până la"><input className={style} type="time" value={rule.end} onChange={e=>edit(i,{end:e.target.value})}/></Label>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {['Du','Lu','Ma','Mi','Jo','Vi','Sâ'].map((day,d)=><Check key={day} title={day} value={rule.days.includes(d)} onChange={on=>edit(i,{days:on?[...rule.days,d]:rule.days.filter(n=>n!==d)})}/>)}
        <Check title="Disponibil" value={rule.enabled} onChange={enabled=>edit(i,{enabled})}/>
        <button className={btn} onClick={()=>update({routing:s.routing.filter((_,k)=>k!==i)})}>Elimină regula</button>
      </div>
    </div>)}
    <button className={btn} disabled={s.routing.length>=40} onClick={()=>update({routing:[...s.routing,{uid:s.agentId,zones:'',start:s.start,end:s.end,days:s.days,enabled:true}]})}>Adaugă regulă</button>
  </details>;
}

type Finance={contractId:string;signedOn:string;reference:string;saleId:string|null;received:number;currency:string;receipt:string};
type Option={id:string;name:string;title:string;created:string;sales:{id:string;name:string}[]};
function Contract({r,run}:{r:Row;run:Run}) {
  const f=r.finance;
  const [options,setOptions]=useState<Option[]>();
  const [contract,choose]=useState(f?.contractId || '');
  const [sale,selectSale]=useState(f?.saleId || '');
  const option=options?.find(o=>o.id===contract);
  const payload={id:r.id,version:r.financeVersion||''};
  return <details className="rounded-lg border p-3" onToggle={e=>{
    if(e.currentTarget.open && !options)void run('financeOptions',{id:r.id}).then(result=>setOptions(result?.options));
  }}>
    <summary className="cursor-pointer text-sm font-medium">{f?'Contract confirmat · '+f.signedOn+' · '+f.received+' '+f.currency:'Asociază un contract semnat'}</summary>
    <p className={muted+' my-2'}>Sunt disponibile contractele generate după primul mesaj pentru proprietăți CRM cu același telefon. Verifică proprietatea și exemplarul semnat înainte de asociere.</p>
    {!options?<p className={muted}>Se verifică dosarele CRM…</p>:!options.length?<p className={muted}>Nu există contracte compatibile în CRM.</p>:
      <form className="space-y-3" onSubmit={async e=>{
        e.preventDefault();
        const fields=Object.fromEntries(new FormData(e.currentTarget));
        await run('finance',{...payload,evidence:{...fields,contractId:contract,saleId:sale||null,
          received:sale?Number(fields.received):0,receipt:sale?fields.receipt:'',confirmed:true}});
      }}>
        <Label title="Contract și proprietate"><select required className={style} value={contract} onChange={e=>{choose(e.target.value);selectSale('');}}>
          <option value="">Alege documentul</option>{options.map(o=><option key={o.id} value={o.id}>{o.title} · {o.name} · {o.created} · {o.id.slice(-6)}</option>)}
        </select></Label>
        {option&&<div key={contract} className={grid}>
          <Label title="Data semnării"><input className={style} name="signedOn" required type="date" min={option.created} max={localTime(Date.now()).date} defaultValue={f?.signedOn}/></Label>
          <Label title="Referința documentului semnat"><input required minLength={3} maxLength={160} className={style} name="reference" defaultValue={f?.reference}/></Label>
          <Label title="Dosar de vânzare"><select className={style} value={sale} onChange={e=>selectSale(e.target.value)}>
            <option value="">Fără vânzare finalizată</option>{option.sales.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></Label>
          <Label title="Monedă"><select name="currency" defaultValue={f?.currency||'RON'} className={style}>{['RON','EUR','USD'].map(c=><option key={c}>{c}</option>)}</select></Label>
          {sale&&<>
            <Label title="Comision încasat"><input className={style} name="received" type="number" step="0.01" min={0} required defaultValue={f?.received||0}/></Label>
            <Label title="Referința încasării"><input className={style} name="receipt" maxLength={160} defaultValue={f?.receipt}/></Label>
          </>}
        </div>}
        {option&&<div className="flex flex-wrap items-center gap-4">
          <label className="text-sm"><input type="checkbox" required/> Am verificat semnătura și încasările declarate</label>
          <button className={primary}>Salvează asocierea</button>
        </div>}
      </form>}
    {f&&<button className={btn+' mt-3'} onClick={()=>{if(window.confirm('Elimini asocierea din raport? Documentele CRM rămân intacte.'))void run('finance',{...payload,evidence:null});}}>Elimină asocierea</button>}
  </details>;
}

function FinancialResults({result:f}:{result:Report['financial']}) {
  const number=(n:number|null)=>n===null?'Indisponibil':n.toLocaleString('ro-RO',{maximumFractionDigits:4});
  return <div className="space-y-3">
    <div className={grid}>{Object.entries({'Contracte confirmate':f.contracts,'Tranzacții finalizate':f.sales,'Costuri directe · RON':number(f.total),
      'Comisioane încasate · RON':number(f.revenue),'Cost per contract · RON':number(f.costPerContract),'Încasări / costuri':number(f.revenueRatio)}).map(([label,value])=>
      <div className="rounded-lg border p-3" key={label}>{label} <strong>{value}</strong></div>)}</div>
    {f.review>0&&<p role="alert">{f.review} asocieri necesită reverificare în CRM. Sumele neverificate sunt excluse.</p>}
    {(f.total===null||f.revenue===null)&&<p>Completează cursurile valutare pentru monedele utilizate.</p>}
    <p className={muted}>Calculul include invitațiile decontate, analizele salvate, abonamentul și infrastructura alocate acestei selecții. Încasările sunt declarate de administrator.</p>
  </div>;
}

function DraftInstructions({data,run}:{data:Data;run:Run}) {
  const [scope,setScope]=useState(data.admin?'agency':'personal');
  const current=scope==='agency'?data.agencyDraft:data.personalDraft;
  const [preview,setPreview]=useState('');
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold">Instrucțiuni Jarvis · {data.personalDraft?.name||data.agencyDraft?.name||'Încarcă draftul de colaborare'}</summary>
    <div className="mt-4 space-y-3">
      <p className={muted}>Agentul 2 trimite invitația aprobată. După acord, Jarvis cere adresa completă, explică termenii și oferă proiectul de contract pentru 6 zile. Cere RLV-ul doar după ce proprietarul confirmă condițiile.</p>
      <blockquote className="space-y-2 rounded-xl bg-muted p-4 text-sm">{data.settings.approvedFee&&<p>Comisionul este de {data.settings.approvedFee}.</p>}<p>{terms}</p><p>{signing}</p><p>{requestRLV}</p></blockquote>
      <p className={muted}>Draftul personal se aplică numai prospectelor tale și are prioritate față de cel al agenției. Încarcă un model nesemnat, fără datele unui proprietar.</p>
      {data.admin&&<Label title="Aplică documentul pentru"><select className={style} value={scope} onChange={e=>{setScope(e.target.value);setPreview('');}}>
        <option value="agency">Agenție · implicit</option><option value="personal">Prospectele mele</option>
      </select></Label>}
      {current&&<p className="text-sm">{current.name} · {format(current.at)}</p>}
      <form className="flex flex-wrap items-center gap-3" key={scope} onSubmit={async e=>{
        e.preventDefault();const form=e.currentTarget;
        const file=new FormData(form);file.set('scope',scope);file.set('confirmed','true');
        if(await run('uploadDraft',{file})){form.reset();setPreview('');}
      }}>
        <input aria-label="Draft contract PDF" type="file" name="file" accept=".pdf,application/pdf" required className={style}/>
        <label className="text-sm"><input type="checkbox" required/> Confirm că draftul nu conține date personale</label>
        <button className={primary}>{current?'Înlocuiește PDF':'Încarcă PDF'}</button>
      </form>
      <div className="flex flex-wrap gap-2">
        {current&&<button className={btn} onClick={async()=>{if(window.confirm('Dezactivezi acest draft pentru trimiterile viitoare?')){await run('removeDraft',{scope});setPreview('');}}}>Dezactivează draftul</button>}
        {(data.personalDraft||data.agencyDraft)&&<button className={btn} onClick={async()=>setPreview((await run('previewDraft'))?.url || '')}>Verifică draftul meu activ</button>}
        {preview&&<a className={btn} href={preview} target="_blank" rel="noreferrer">Descarcă documentul</a>}
      </div>
    </div>
  </details>;
}
const decisions:Record<string,string>={collaborates:'Colaborează',does_not_collaborate:'Nu colaborează',pending:'Decizie în așteptare'};
const factLabels:Record<string,string>={availability:'Disponibilitate',price:'Preț',agencies:'Agenții',fee:'Comision',conditions:'Condiții',promise:'Promisiune',documents:'Documente'};
const rlvLabels:Record<string,string>={refused:'RLV refuzat',unreadable:'RLV ilizibil',other:'Alt document',requested:'RLV solicitat',review:'Fișier de verificat',partial:'RLV parțial',complete:'RLV complet',unavailable:'RLV indisponibil'};

type PilotResult={ready:boolean;preview:string;amount?:number;currency:string;checks:{label:string;ok:boolean;optional:boolean}[]};
function Pilot({data,run,s,templates,update}:{data:Data;run:Run;s:Settings;templates:Template[];update:(v:Partial<Settings>)=>void}) {
  const [phone,number]=useState(''),[repeat,confirmNumber]=useState('');
  const [confirmed,authorize]=useState(false);
  const [mode,choose]=useState<'automatic'|'assisted'>('automatic');
  const [result,display]=useState<PilotResult>();
  const [withPlan,enable]=useState(s.uploads&&s.vision);
  const [testChoice,selectTest]=useState<Template>();
  const chosen=templates.find(t=>testChoice?t.name===testChoice.name&&t.language===testChoice.language:t.name===testTemplateName);
  const gate=data.whatChimp;
  const active=gate?.mode==='test';
  const senders=data.connections.filter(c=>c.provider==='whatchimp');
  const selected=senders.find(c=>c.id===s.connectionId);
  const settings=active?data.settings:{...s,template:chosen?.name||'',language:chosen?.language||'ro',variables:Array(chosen?.bodyParameterCount||0).fill('title'),mode,uploads:withPlan,vision:withPlan};
  const check=async()=>display(await run('checkTest',{settings,phone:active?gate.phone:phone}));
  if(!senders.length)return <p className={panel}>Conectează un expeditor WhatChimp pentru a pregăti un test izolat.</p>;
  return <section className={panel+' space-y-4 border-amber-500/60'}>
    <h2 className="font-semibold">{active?'Test izolat · +'+gate.phone:'Test izolat WhatChimp'}</h2>
    <p className={muted}>O singură proprietate fictivă, un singur număr autorizat. Agentul 1 și revenirile sunt oprite. Comisionul testat este {data.account.configured?s.approvedFee||'2%':'2%'}.  <a className="underline" href="/api/communications/whatchimp-demo/draft" target="_blank" rel="noreferrer">Vezi PDF-ul demonstrativ</a> · <a className="underline" href="/api/communications/whatchimp-demo/rlv" download>Descarcă releveul fictiv</a></p>
    {!active&&<>
      <div className={grid}>
        <Label title="Expeditor de test"><select className={style} value={selected?.id||''} onChange={e=>{display(undefined);update({connectionId:e.target.value,template:'',variables:[]});}}>
          <option value="">Alege expeditorul</option>{senders.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Label>
        <Label title="Invitație aprobată"><select className={style} value={chosen?templates.indexOf(chosen):-1} onChange={e=>{
          display(undefined);selectTest(templates[Number(e.target.value)]);
        }}><option value="-1" disabled>Alege șablonul</option>{selected&&templates.map((t,i)=>t.bodyParameterCount<=1&&<option key={i} value={i}>{t.name} · {t.language}</option>)}</select></Label>
        <Label title="Mobil de test, diferit de expeditor"><input type="tel" className={style} value={phone} placeholder="07xx xxx xxx" onChange={e=>{display(undefined);number(e.target.value);authorize(false);}}/></Label>
        <Label title="Jarvis"><select className={style} value={mode} onChange={e=>{display(undefined);choose(e.target.value as typeof mode);}}>
          <option value="assisted">Asistat · aprobi răspunsurile</option><option value="automatic">Automat · răspunde singur</option></select></Label>
      </div>
      <Check title="Testează și încărcarea privată a RLV cu OCR (necesită ClamAV)" value={withPlan} onChange={v=>{display(undefined);enable(v);}}/>
      <p className={muted}>Pentru probă folosește un telefon fără istoric în ImoDeus. Verifică webhookul și oprește răspunsurile automate paralele înainte de test. Folosește doar documente fictive.</p>
      {!selected||templates.length?null:<p role="status">Creează o invitație în editor și selecteaz-o după aprobarea Meta.</p>}
    </>}
    {active&&<p className="whitespace-pre-line rounded-lg bg-muted p-3 text-sm">{data.testPreview}</p>}
    <button className={btn} disabled={!active&&(!phone||!selected||!chosen)} onClick={check}>Verifică fără expediere</button>
    {result&&<div className="space-y-2 text-sm" role="status">
      <ul className="grid gap-2 md:grid-cols-2">{result.checks.map(c=><li key={c.label} className={c.ok?'text-emerald-700':c.optional?'text-muted-foreground':'text-red-600'}>{c.ok?'✓ ':c.optional?'De verificat separat · ':'Blocaj · '}{c.label}</li>)}</ul>
      {result.amount!==undefined&&<p>Cost estimat pentru invitație · {result.amount/1000000} {result.currency}</p>}
      <p className={muted}>Pentru răspunsuri, bugetul folosește tariful de listă, inclusiv pentru mesajele care pot intra în tranșa gratuită. Verifică factura în Meta.</p>
      {!active&&result.preview&&<p className="whitespace-pre-line rounded-lg bg-muted p-3">{result.preview}</p>}
      {!active&&result.ready&&<>
        <Label title="Repetă numărul pentru confirmare"><input type="tel" className={style} value={repeat} onChange={e=>confirmNumber(e.target.value)}/></Label>
        <Check title="Controlez acest număr, am acordul pentru test și am configurat webhookurile." value={confirmed} onChange={authorize}/>
        <div><button className={primary} disabled={!confirmed||!repeat||!data.settings.paused} onClick={()=>run('prepareTest',{phone,repeat,confirmed,settings,version:data.version,preview:result.preview})}>Pregătește testul în pauză</button></div>
      </>}
    </div>}
    {!data.settings.paused&&<p className={muted}>Oprește automatizările înainte să schimbi modul.</p>}
    {active&&<button className={btn} disabled={!data.settings.paused} onClick={()=>{if(window.confirm('Închizi testul? Conversația rămâne în istoric. Trimiterile WhatChimp vor fi blocate.'))void run('closeTest',{version:data.version});}}>Închide testul și blochează trimiterile</button>}
    {gate?.mode==='locked'&&data.liveAllowed&&<details><summary className="cursor-pointer text-sm">Activare separată pentru proprietari reali</summary>
      <p className={muted}>Acest pas permite trimiterea din Inbox către proprietari reali. Automatizările rămân oprite.</p>
      <button className={btn} disabled={!data.settings.paused} onClick={()=>{const confirmation=window.prompt('Scrie PRODUCȚIE pentru a permite trimiteri reale prin WhatChimp.');if(confirmation)void run('allowLive',{confirmation,version:data.version});}}>Permite utilizarea în producție</button>
    </details>}
  </section>;
}

type TemplateDraft={id?:string;savedAt?:string;providerId?:string;updatedAt?:string;name:string;body:string};
const blank:TemplateDraft={name:'',body:''};
function TemplateStudio({sender,all,reload,agency}:{sender?:Connection;all:Template[];reload:()=>void;agency:string}){
  const api=useCommunications();
  const [drafts,list]=useState<TemplateDraft[]>([]),[d,edit]=useState(blank);
  const [busy,lock]=useState(false),[note,tell]=useState(''),[error,warn]=useState('');
  const [dirty,change]=useState(false);
  const call=useCallback((action:string,payload:object={})=>api('prospecting','POST',{action,...payload}),[api]);
  const load=useCallback(async()=>list((await call('listTemplates')).drafts),[call]);
  useEffect(()=>{void load().catch(e=>warn(message(e)));},[load]);
  const modern=sender?.externalId.startsWith('ch_');
  const body=d.body.trim(),valid=/^[a-z][a-z0-9_]{1,99}$/.test(d.name)&&!!body&&!/[{}]/.test(body);
  const invitationReady=asksCollaboration(body);
  const match=all.find(t=>t.name===d.name&&t.language==='ro');
  const choose=(draft:TemplateDraft)=>{
    if(dirty&&!window.confirm('Renunți la modificările nesalvate?'))return;
    edit(draft);change(false);tell('');warn('');
  };
  const act=async(fn:()=>Promise<void>)=>{
    lock(true);warn('');tell('');
    try{await fn();}catch(e){warn(message(e));}finally{lock(false);}
  };
  const save=async()=>{
    const result=await call('saveTemplateDraft',d);edit(result);change(false);
    list(old=>[result,...old.filter(x=>x.id!==result.id)]);tell('Schiță salvată în ImoDeus.');
    return result;
  };
  return <section className="space-y-4 rounded-xl border p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold">Șabloane WhatsApp</h3>
      <div className="flex flex-wrap gap-2"><button disabled={busy} className={btn} onClick={()=>choose(blank)}>Șablon nou</button>
      <button className={btn} disabled={busy||!sender} onClick={reload}>Sincronizează</button></div></div>
    {!!drafts.length&&<div className="flex flex-wrap gap-2"><span className="self-center text-muted-foreground">Schițele mele</span>
      {drafts.map(t=><button key={t.id} disabled={busy} className={btn+(d.id===t.id?' ring-2 ring-emerald-600':'')} onClick={()=>choose(t)}>{t.name||'Fără nume'}</button>)}</div>}
    <fieldset disabled={busy} className="grid min-w-0 gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <Label title="Nume intern · litere mici, cifre și _"><input className={style} maxLength={100} disabled={!!d.providerId} value={d.name} placeholder="ex. invitatie_colaborare" onChange={e=>{change(true);edit({...d,name:e.target.value});}}/></Label>
        <Label title="Mesaj · Română · Marketing"><textarea className={style+' min-h-36 resize-y'} maxLength={1024} value={d.body} placeholder="Scrie mesajul fără nume de proprietar sau variabile." onChange={e=>{change(true);edit({...d,body:e.target.value});}}/></Label>
        <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{body&&(invitationReady?'Compatibil cu invitația Jarvis':validReminder('plan',body)?'Compatibil cu revenirea RLV':validReminder('reopen',body)?'Compatibil cu reluarea discuției':'Pentru invitație, încheie cu o singură întrebare, de exemplu „Putem colabora?”')}</span><span>{d.body.length}/1024</span></div>
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border bg-[#eee8df] text-slate-900">
        <div className="bg-[#075e54] px-4 py-3 text-white"><strong>{agency}</strong><p className="text-xs opacity-85">Previzualizare WhatsApp</p></div>
        <div className="m-4 max-w-[90%] whitespace-pre-wrap rounded-xl rounded-tl-none bg-white p-3 shadow-sm [overflow-wrap:anywhere]">{body||<span className="text-slate-500">Mesajul apare aici în timp ce scrii.</span>}</div>
      </div>
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <button className={btn} disabled={busy||!body} onClick={()=>void act(save)}>Salvează schița</button>
      <button className={btn} disabled={busy||!body} onClick={()=>choose({name:'',body})}>Duplică</button>
      {d.id&&<button className={btn} disabled={busy} onClick={()=>{if(window.confirm('Ștergi doar schița din ImoDeus?'))void act(async()=>{await call('deleteTemplateDraft',d);list(old=>old.filter(x=>x.id!==d.id));edit(blank);change(false);tell('Schiță ștearsă.');});}}>Șterge schița</button>}
      <button className={primary} disabled={busy||!valid||!modern||!!match&&!d.providerId||!!d.providerId&&(!match?.editable||match.providerId!==d.providerId||match.updatedAt!==d.updatedAt)} onClick={()=>{
        if(!window.confirm(d.providerId?'Retrimiți textul la Meta? Șablonul nu va putea fi folosit în perioada de verificare.':'Trimiți acest șablon la Meta prin WhatChimp pentru aprobare? Nu se trimite niciun mesaj.'))return;
        void act(async()=>{const draft=await save();const r=await call('submitTemplate',{...draft,connectionId:sender?.id});tell('WhatChimp a preluat șablonul · '+r.status+'. Sincronizează pentru actualizări.');reload();});
      }}>{d.providerId?'Retrimite la aprobare':'Trimite la aprobare'}</button>
    </div>
    {!modern?<p className={muted}>Poți salva schițe acum. Pentru aprobare, conectează numărul din noua platformă WhatChimp.</p>:match&&!d.providerId?<p>Acest nume există deja. Alege „Editează” din lista de mai jos sau schimbă numele.</p>:null}
    {body&&!valid&&<p className={muted}>Alege un nume de 2–100 de caractere, începând cu o literă mică. Mesajul trebuie să fie fără variabile.</p>}
    {error&&<p role="alert" className="text-red-600">{error}</p>}{(busy||note)&&<p role="status">{busy?'Se procesează…':note}</p>}
    {all.map(t=>{const text=t.components.find(c=>c.type==='BODY')?.text||'';
      return <article key={t.providerId||t.name+t.language} className="space-y-2 border-t pt-3">
        <div className="flex flex-wrap justify-between gap-2"><strong>{t.name} · {t.language}</strong><span>{t.status}</span></div><p className="whitespace-pre-wrap break-words">{text}</p>
        <div className="flex gap-2">{t.editable&&<button disabled={busy} className={btn} onClick={()=>choose({name:t.name,body:text,providerId:t.providerId,updatedAt:t.updatedAt})}>Editează</button>}
        <button disabled={busy} className={btn} onClick={()=>choose({name:'',body:text})}>Copiază în editor</button></div>
      </article>;})}
  </section>;
}

function AccountPanel({data,s,run,update,version,saved,all,reload}:{data:Data;s:Settings;run:Run;update:(patch:Partial<Settings>)=>void;version:string;saved:(v:string)=>void;all:Template[];reload:()=>void}){
  const [bots,setBots]=useState<BotChoice[]>([]),[index,pick]=useState(0),[manual,setManual]=useState(false);
  const a=data.account;
  const [currency,setCurrency]=useState(data.connections.find(c=>c.id===s.connectionId)?.currency||a.currency);
  const [monthly,setMonthly]=useState(String(a.monthly)),[webhook,setWebhook]=useState('');
  const [feedback,inform]=useState(''),[connecting,pending]=useState(false);
  const [replace,setReplace]=useState(false);
  const [checkCount,recheck]=useState(0);
  const [health,setHealth]=useState<{phone?:string;savedAt?:string;checkedAt?:string;hook?:boolean;error?:string}>({});
  const api=useCommunications();
  const selected=bots[index];
  const sender=data.connections.find(c=>c.id===s.connectionId&&c.provider==='whatchimp');
  const modern=sender?.externalId.startsWith('ch_');
  useEffect(()=>{
    let current=true;setHealth({});
    if(modern&&sender)void api('prospecting','POST',{action:'checkSavedAccount',connectionId:sender.id})
      .then(r=>{if(current)setHealth(r);}).catch(e=>{if(current)setHealth({error:message(e)});});
    return ()=>{current=false;};
  },[modern,sender?.id,sender?.updatedAt,checkCount,api]);
  const connectAction=async(action:string,payload:Record<string,unknown>)=>{
    pending(true);inform('');
    try{return await run(action,payload);}catch(e){inform(message(e));}finally{pending(false);}
  };
  const invitationChoices=all.filter(t=>t.status==='APPROVED'&&t.category==='MARKETING'&&t.sendable&&!t.bodyParameterCount&&t.name!==testTemplateName&&asksCollaboration(t.components.find(c=>c.type==='BODY')?.text||''));
  const settings={...s,currency,monthly:Number(monthly)};
  const expired=!a.until||Date.parse(a.until)<=Date.now();
  const near=!!a.until&&Date.parse(a.until)-Date.now()<=7*86400000;
  return <>
    <section className={panel+' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Contul WhatChimp</h2>
        <span className="text-sm font-medium">{data.deliveryAllowed?'Expediere autorizată pentru sesiunea curentă':'Expedieri blocate pe server'}</span></div>
      <div className={grid}>
        <Label title="Numele agenției"><input required maxLength={80} className={style} value={s.agencyName} onChange={e=>update({agencyName:e.target.value})}/></Label>
        <Label title="Moneda contului"><select value={currency} className={style} onChange={e=>setCurrency(e.target.value)}>{['EUR','USD','RON'].map(c=><option key={c}>{c}</option>)}</select></Label>
        <Label title="Plafon lunar WhatChimp (€)"><input className={style} type="number" step="0.01" min={0} max={150} value={monthly} onChange={e=>setMonthly(e.target.value)}/></Label>
        <Label title="Comision aprobat"><input className={style} value={s.approvedFee} onChange={e=>update({approvedFee:e.target.value})}/></Label>
      </div>
      <div className="rounded-xl bg-muted p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{a.used.toFixed(2)} € consumați și rezervați</strong><span>{a.configured?'Plafon salvat · '+a.monthly+' €':'Salvează plafonul pentru a-l aplica'}</span></div>
        <progress aria-label="Buget utilizat" className="my-2 block h-2 w-full accent-emerald-700" max={a.monthly||1} value={a.used}/>
        <p>Maximum 150 € pe agenție pentru mesajele WhatChimp din ImoDeus. Se reînnoiește lunar, la ora Bucureștiului. Abonamentul, taxele și mesajele din alte aplicații se facturează separat.</p></div>
      {currency!=='EUR'&&<p role="alert">Bugetul este în EUR. Trimiterea rămâne blocată pentru o altă monedă.</p>}
      <div className="flex flex-wrap gap-4"><Check title="Încărcare privată a RLV" value={s.uploads} onChange={uploads=>update({uploads,vision:uploads})}/>
        {s.uploads&&<Check title="Verificare automată prin OCR" value={s.vision} onChange={vision=>update({vision})}/>}</div>
      {sender&&<section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/[.06] p-4">
        <div className="flex items-start gap-3"><span className="rounded-full bg-[#008069] p-3 text-white"><MessageCircle size={21}/></span>
          <div className="space-y-1"><p className="font-semibold">{sender.name} {health.phone&&' · '+health.phone}</p>
          <p role="status" className={'text-sm font-medium '+(health.error?'text-amber-700':'text-emerald-700 dark:text-emerald-400')}>{health.error||(!modern?'Expeditor salvat':health.checkedAt?'Conexiune verificată · '+format(health.checkedAt):'Verific cheia salvată…')}</p>
          <p className={muted}>Cheie salvată · {format(health.savedAt||sender.updatedAt)} · ascunsă pentru siguranță</p>
          {modern&&<p className={muted}>{health.checkedAt?health.hook?'Webhook semnat verificat':'Webhook de verificat':sender.endpointId?'Webhook semnat configurat':'Webhook neconfigurat'}</p>}</div>
        </div>
        <div className="flex flex-wrap gap-2">{modern&&<button type="button" className={btn} disabled={connecting} onClick={()=>recheck(n=>n+1)}>Verifică legătura</button>}
          <button type="button" className={btn} disabled={connecting} onClick={()=>{setReplace(!replace);setBots([]);setManual(false);inform('');}}>{replace?'Anulează':'Schimbă cheia API'}</button>
          {modern&&!health.hook&&health.checkedAt&&<button type="button" className={btn} disabled={connecting} onClick={async()=>{if(await connectAction('provisionHook',{connectionId:sender.id}))recheck(n=>n+1);}}>Configurează webhookul</button>}
        </div>
      </section>}
      {(!sender||replace)&&<form className="space-y-3 rounded-xl border p-4" onSubmit={async e=>{
        e.preventDefault();const form=e.currentTarget,fields=new FormData(form);const token=String(fields.get('token')||'').trim();
        if(modern&&sender&&replace){
          const result=await connectAction('connect',{token,name:s.agencyName,phoneId:sender.externalId,botId:sender.externalId,currency,discovered:true,replaceKey:true});
          if(result){form.reset();saved(result.version);setReplace(false);recheck(n=>n+1);reload();inform(result.hookReady?'Cheia a fost verificată și salvată.':'Cheia a fost salvată. Verifică webhookul.');}
          return;
        }
        if(!manual&&!selected){
          const result=await connectAction('discover',{token});
          if(result){inform('Număr identificat. Confirmă selecția cu „Verifică și conectează”.');setBots(result.bots);pick(0);if(result.bots[0]?.currency)setCurrency(result.bots[0].currency);}
          return;
        }
        if(sender&&!window.confirm(modern?'Reconectezi expeditorul? Expedierile rămân blocate.':'Reconectarea schimbă adresa secretă. Va trebui actualizată în WhatChimp. Continui?'))return;
        const result=await connectAction('connect',{token,name:s.agencyName,phoneId:(!manual&&selected?.phoneId)||fields.get('phoneId'),botId:manual?fields.get('botId'):selected?.botId,currency,discovered:!manual});
        if(result){
          form.reset();setBots([]);pick(0);saved(result.version);setReplace(false);recheck(n=>n+1);
          inform(result.modern?(result.hookReady?'Conexiune verificată. Webhook configurat.':'Număr conectat. Reîncearcă configurarea webhookului.'):'Număr conectat. Configurează adresele de mai jos.');
          setWebhook(result.modern?'':location.origin+'/api/webhooks/whatchimp?connection='+result.id+'&key='+result.webhook);
          update(sender?.id===result.id?{connectionId:result.id}:{connectionId:result.id,template:'',variables:[],inviteReminder:'',planReminder:'',reopenTemplate:''});reload();
        }
      }}>
        <h3 className="font-semibold">{sender?'Înlocuiește cheia pentru același număr':'Conectare WhatChimp'}</h3>
        <Label title="Cheie API WhatChimp"><input className={style} name="token" autoComplete="off" type="password" minLength={8} required onChange={()=>{setBots([]);pick(0);}}/></Label>
        {!manual&&selected&&<Label title="Număr WhatsApp verificat"><select className={style} value={index} onChange={e=>{const i=Number(e.target.value);pick(i);if(bots[i].currency)setCurrency(bots[i].currency);}}>
          {bots.map((b,i)=><option key={b.botId+'-'+b.phoneId} value={i}>{b.display||b.phoneId||'Număr neafișat'}{!b.phoneId.startsWith('ch_')&&' · Bot '+b.botId}</option>)}</select></Label>}
        {data.admin&&!modern&&!selected?.phoneId.startsWith('ch_')&&<Check title="Cont vechi · introducere manuală" value={manual} onChange={setManual}/>}
        {manual&&<Label title="WhatsApp Bot ID"><input className={style} name="botId" required inputMode="numeric"/></Label>}
        {(manual||selected&&!selected.phoneId)&&<Label title="Phone Number ID lipsă în răspunsul furnizorului"><input className={style} name="phoneId" required inputMode="numeric"/></Label>}
        {selected&&!selected.phoneId&&!data.admin&&<p role="alert">Administratorul trebuie să confirme identificatorul lipsă.</p>}
        <div><button className={primary} disabled={connecting||Boolean(selected&&!selected.phoneId&&!data.admin)||!s.agencyName.trim()}>{modern&&replace?'Verifică și salvează cheia':manual||selected?'Verifică și conectează':'Identifică numerele'}</button></div>
        {(connecting||feedback)&&<p className="rounded-lg bg-muted p-3 text-sm" role="status">{connecting?'Se verifică legătura cu WhatChimp…':feedback}</p>}
        <p className={muted}>Cheia se preia din WhatChimp → Settings → Integrations → API keys. Pentru un cont nou, selectează numărul fără Bot ID.</p>
      </form>}
      {sender&&!replace&&feedback&&<p className={muted} role="status">{feedback}</p>}
      <div>
        {webhook&&<p className={muted}>Cheia se folosește doar pe server. La reconectare, adresele webhook se schimbă. Copiază-le acum și păstrează-le confidențiale.</p>}
        {webhook&&(['incoming','outgoing'] as const).map(d=><Label key={d} title={d==='incoming'?'Incoming · adresa secretă pentru primire':'Outgoing · adresa secretă pentru trimitere'}><input className={style} readOnly value={webhook+'&direction='+d} onFocus={e=>e.target.select()}/></Label>)}
        {webhook&&<p className={muted}>În WhatChimp → Bot Manager → Configuration → Webhook URL activează mesajele primite și trimise. Oprește răspunsurile automate paralele.</p>}
      </div>
      <details className="rounded-xl border p-3"><summary className="cursor-pointer font-medium">Diagnostic și teste · {a.processing&&a.documents?'procesare disponibilă':'verifică procesarea'}</summary>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">{([
        ['Procesare la fiecare minut',a.processing],['Antivirus ClamAV',data.planScannerReady],['Probă PDF, stocare, acces temporar și OCR',a.documents],
        ['Conexiune WhatChimp',modern?!!health.checkedAt:!!sender],['Tarife România · '+a.currency,!expired],['Buget pentru mesaje',a.configured&&a.monthly>a.used&&currency==='EUR']
      ] as const).map(([label,ok])=><div key={label} className={ok?'text-emerald-700':'text-amber-700'}>{ok?'✓ ':'De verificat · '}{label}</div>)}</div>
      <p className={muted+' mt-3'}>Istoric WhatsApp · {sender?.capabilities.receive?.status==='active'?'confirmat':'în așteptarea primului mesaj primit'} · Test izolat · {sender?.testWebhook?'eveniment primit':'neefectuat'}</p></details>
      {(expired||near)&&<p role="alert" className="text-sm text-amber-700">{expired?'Lipsesc tarife valabile. Expedierea este blocată.':'Actualizează tarifele înainte de '+format(a.until)+' pentru a evita oprirea expedierilor.'}</p>}
      <TemplateStudio key={data.uid} sender={sender} all={all} reload={reload} agency={s.agencyName}/>
      <Label title="Invitație pentru proprietari · fără variabile"><select className={style} value={s.template} onChange={e=>{const t=invitationChoices.find(t=>t.name===e.target.value);update({template:e.target.value,language:t?.language||'ro',variables:[]});}}>
        <option value="">Alege după aprobare</option>{invitationChoices.map(t=><option value={t.name} key={t.name+t.language}>{t.name} · {t.language}</option>)}
      </select></Label>
      <button className={primary} disabled={!monthly||Number(monthly)>150||Number(monthly)<0||!s.paused} onClick={async()=>{const r=await run('account',{profile:settings,version});if(r)saved(r.version);}}>Salvează contul și plafonul</button>
    </section>
  </>;
}

function Configuration({data,run}:{data:Data;run:Run}) {
  const api=useCommunications();
  const [s,set]=useState({...data.settings,connectionId:data.settings.connectionId||data.whatChimp?.connectionId||''});
  const [version,setVersion]=useState(data.version);
  const [reminderTemplates,setReminderTemplates]=useState<Template[]>([]);
  const [phase,choosePhase]=useState('invite'),[attachment,setAttachment]=useState(false);
  const [templates,setTemplates]=useState<Template[]>([]);
  const [warning,warn]=useState('');
  const [all,setAll]=useState<Template[]>([]);
  const [epoch,bump]=useState(0);
  const [area,selectArea]=useState('account');
  const [preview,show]=useState<Row[]>();
  const [example,change]=useState('');
  const [topic,chooseTopic]=useState(practiceCases[0].topic);
  const [property,chooseProperty]=useState('');
  const [answer,respond]=useState('');
  const update=(patch:Partial<Settings>)=>set(old=>({...old,...patch}));
  useEffect(()=>{
    let current=true;
    setTemplates([]);setAll([]);setReminderTemplates([]);warn('');
    if(s.connectionId) api('templates/'+s.connectionId).then(r=>{
      if(!current)return;
      setAll(r.data);
      const list=r.data.filter((t:Template)=>t.status==='APPROVED' && t.sendable && t.category==='MARKETING' && asksCollaboration(t.components.find(c=>c.type==='BODY')?.text || ''));
      setReminderTemplates(r.data.filter((t:Template)=>t.status==='APPROVED' && t.sendable && t.name!==testTemplateName && t.category==='MARKETING' && !t.bodyParameterCount));
      setTemplates(list);
      if(!list.length)warn('Nu există un șablon de marketing aprobat care cere acordul de colaborare.');
    }).catch(e=>{if(current)warn(message(e));});
    return ()=>{current=false;};
  },[api,s.connectionId,epoch]);
  const input=(key:keyof Settings,title:string,type='text',min=0,max=1000000000)=>
    <Label key={key} title={title}><input className={style} type={type} value={String(s[key]??'')} min={min} max={max}
      onChange={e=>update({[key]:type==='number'?Number(e.target.value):e.target.value})}/></Label>;
  const select=(key:keyof Settings,title:string,options:Record<string,string>)=>
    <Label title={title}><select className={style} value={String(s[key])} onChange={e=>update({[key]:key==='selections'?Number(e.target.value):e.target.value})}>
      {Object.entries(options).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select></Label>;
  const portals=(key:'partners'|'sources')=><div className="flex flex-wrap gap-5">{portal.options.map(p=>
    <Check key={p} title={p} value={s[key].includes(p)} onChange={on=>update({[key]:on?[...s[key],p]:s[key].filter(x=>x!==p)})}/>)}</div>;
  const template=templates.find(t=>t.name===s.template && t.language===s.language);
  if(data.whatChimp?.mode==='test')return <Pilot data={data} run={run} s={s} templates={templates} update={update}/>;
  return <div className="grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
    <nav aria-label="Setări WhatsApp" className="flex flex-wrap gap-1 rounded-2xl border bg-card p-2 lg:sticky lg:top-24 lg:flex-col">
      {Object.entries({account:'Cont și șabloane',...(data.manager?{test:'Test izolat'}:{}),...(data.admin?{selection:'Agentul 1 · Selecție',outreach:'Agentul 2 · Invitații',jarvis:'Jarvis · Conversații'}:{})}).map(([key,title])=>
        <button key={key} type="button" aria-pressed={area===key} onClick={()=>selectArea(key)} className={'rounded-xl px-3 py-3 text-left text-sm font-medium '+(area===key?'bg-[#d9fdd3] text-[#075e54]':'hover:bg-muted')}>{title}</button>)}
    </nav>
    <div className="min-w-0 space-y-4">
    <div hidden={area!=='account'}>{data.manager?<AccountPanel data={data} run={run} s={s} update={update} all={all} reload={()=>bump(n=>n+1)} version={version} saved={setVersion}/>:<p className={panel}>Conexiunea agenției este administrată de alt coleg. Poți configura draftul și limita personală.</p>}</div>
    <div hidden={area!=='test'}>{data.manager&&<Pilot data={data} run={run} s={s} templates={templates} update={update}/>}</div>
    {!data.admin&&warning&&<p role="alert">{warning}</p>}
    {data.admin&&<>
    <section hidden={area!=='selection'} className={panel+' space-y-4'}>
      <div className="flex flex-wrap justify-between gap-3"><h2 className="font-semibold">Agentul 1 · Alegerea proprietăților</h2>
        <Check title="Selecție activă" value={s.collect} onChange={collect=>update({collect})}/></div>
      <div className={grid}>
        {select('agentId','Responsabil implicit',Object.fromEntries(data.agents.map(a=>[a.id,a.name])))}
        {select('selections','Proprietăți pe oră',{'2':'2','3':'3'})}
        {select('transaction','Tranzacție',{all:'Toate',sale:'Vânzare',rent:'Închiriere'})}
        {select('property','Tip proprietate',{all:'Toate',apartment:'Apartament',house:'Casă',land:'Teren',commercial:'Spațiu comercial'})}
        {input('zones','Zone separate prin virgulă')}{input('minPrice','Preț minim','number')}{input('maxPrice','Preț maxim · 0 fără plafon','number')}
        {input('maxAgeHours','Vechime maximă în ore','number',1,720)}
      </div>
      <Routing s={s} agents={data.agents} update={update}/>
      <p className={muted}>Surse de selecție</p>{portals('sources')}
      <div className="space-y-3 rounded-xl bg-muted/50 p-4"><h3 className="font-medium">Acord de contactare prin partener</h3>
        <p className={muted}>Bifează doar portalurile pentru care confirmi că acordul acoperă contactarea comercială pe WhatsApp a proprietarilor selectați. Agentul 1 va înregistra automat sursa și referința. Retragerile rămân valabile.</p>
        {portals('partners')}{input('coverage','Categorii acoperite și referința contractului')}</div>
      <button className={btn} onClick={async()=>show((await run('simulate',{settings:s}))?.rows)}>Simulează selecția</button>
      {preview&&<div className={muted}>{preview.length===0?'Nu există proprietăți noi eligibile.':preview.map(r=><p key={r.id}>{r.score}/100 · {r.title} · {r.matches} cereri · {data.agents.find(a=>a.id===r.uid)?.name} · {r.assignment}</p>)}</div>}
    </section>
    <section hidden={area!=='outreach'} className={panel+' space-y-4'}>
      <div className="flex flex-wrap justify-between gap-3"><h2 className="font-semibold">Agentul 2 · Acord de colaborare</h2>
        <Check title="Trimiteri active" value={s.send} onChange={send=>update({send})}/></div>
      <div className={grid}>{input('hourly','Proprietari noi pe oră','number',1,10)}{input('daily','Proprietari noi pe zi','number',1,240)}
        {input('start','De la','time')}{input('end','Până la','time')}{input('queueHours','Expirare în coadă · ore','number',1,720)}
        <Label title="Expeditor"><select className={style} value={s.connectionId} onChange={e=>update({connectionId:e.target.value,template:'',variables:[]})}>
          <option value="">Alege numărul</option>{data.connections.map(c=><option key={c.id} value={c.id}>{c.name} · {c.provider==='whatchimp'?'WhatChimp':'Meta'}</option>)}</select></Label>
        <Label title="Șablon aprobat"><select className={style} value={template?templates.indexOf(template):''} onChange={e=>{
          const t=templates[Number(e.target.value)];if(t)update({template:t.name,language:t.language,variables:Array(t.bodyParameterCount).fill('title')});
        }}><option disabled value="">Alege șablonul</option>{templates.map((t,i)=>t.name!==testTemplateName&&<option key={i} value={i}>{t.name} · {t.language}</option>)}</select></Label>
        {s.variables.map((v,i)=><Label key={i} title={'Variabila '+(i+1)}><select className={style} value={v} onChange={e=>update({variables:s.variables.map((old,j)=>j===i?e.target.value as typeof v:old)})}>{fields.map(f=><option key={f} value={f}>{fieldNames[f]}</option>)}</select></Label>)}
      </div>
      <p className={muted}>Limitele se aplică numai primei invitații, la nivelul întregii agenții. Jarvis poate răspunde și după atingerea plafonului de 10 proprietari noi în 60 de minute.</p>
      <p className={muted}>Șablonul trebuie să ceară acordul pentru colaborare. Pentru un răspuns simplu „Da” folosește o singură întrebare.</p>

      {warning&&<p role="alert">{warning}</p>}
      {template&&<p className="rounded-xl bg-muted p-3 text-sm">{template.components.find(c=>c.type==='BODY')?.text}</p>}
      <div className="flex flex-wrap gap-4">{['Du','Lu','Ma','Mi','Jo','Vi','Sâ'].map((day,i)=><Check key={i} title={day} value={s.days.includes(i)} onChange={on=>update({days:on?[...s.days,i]:s.days.filter(d=>d!==i)})}/>)}</div>
      <p className={muted}>Programul folosește ora Bucureștiului. Plafonul WhatChimp se configurează în secțiunea Contul WhatChimp.</p>
    </section>
    <details hidden={area!=='outreach'} className={panel}><summary className="cursor-pointer font-semibold">Reveniri automate și verificarea RLV</summary>
      <p className={muted+' my-3'}>Revenirile sunt opționale și nu ocupă locuri pentru proprietari noi. Se trimit numai în program, după confirmarea livrării, în limita bugetului. O promisiune cu termen are prioritate.</p>
      <div className={grid}>
        {input('reminders','Maximum de reveniri pe conversație (0 oprește)','number',0,2)}
        {input('inviteHours','Invitație fără răspuns · ore','number',1,168)}
        {input('undecidedHours','Decizie în așteptare · ore','number',1,168)}
        {input('planHours','Releveu restant · ore','number',1,168)}
        {select('historyZone','Fus orar al istoricului WhatChimp',{'Europe/Bucharest':'București',UTC:'UTC'})}
      </div>
      <p className={muted+' my-3'}>După 24 de ore este necesar un șablon de marketing aprobat, fără variabile, în limba invitației. Dacă lipsește, conversația este semnalată agentului.</p>
      <div className={grid}>{(['invite','plan','reopen'] as const).map(kind=>{
        const key=kind==='invite'?'inviteReminder':kind==='plan'?'planReminder':'reopenTemplate';
        const choices=reminderTemplates.filter(t=>t.language===s.language && validReminder(kind,t.components.find(c=>c.type==='BODY')?.text||''));
        return <div key={kind}>{select(key,{invite:'Revenire colaborare',plan:'Revenire RLV',reopen:'Reluare după expirarea ferestrei'}[kind],{'':'Fără șablon',...Object.fromEntries(choices.map(t=>[t.name,t.name]))})}
          <p className={muted+' mt-2'}>{reminderCopy[kind]}</p></div>;
      })}</div>
      <div className="my-4 space-y-3">
        <Check title="Permite încărcarea privată a releveelor" value={s.uploads} onChange={uploads=>update({uploads,vision:uploads&&s.vision})}/>
        {s.uploads&&<Check title="Verifică automat planurile prin OCR local" value={s.vision} onChange={vision=>update({vision})}/>}
        <p className={muted}>Necesită ClamAV pe server. Linkul privat este valabil șase zile. Documentele neclare sau cu niveluri incerte necesită verificarea agentului.</p>
        {!data.planScannerReady&&<p role="alert">ClamAV nu răspunde. Încărcarea privată a releveelor nu poate fi activată.</p>}
        {!data.scannerConfigured&&<p role="alert">Scannerul pentru drafturile contractuale nu este configurat.</p>}
      </div>
    </details>
    <details hidden={area!=='jarvis'} open className={panel}><summary className="cursor-pointer font-semibold">Jarvis Academy · {s.mode==='off'?'Oprit':s.mode==='assisted'?'Asistat':'Automat'}</summary>
      <div className={grid+' mt-4'}>{select('mode','Mod de răspuns',{off:'Oprit',assisted:'Cu aprobarea agentului',automatic:'Automat · colaborare, adresă, condiții și RLV'})}
        {input('delay','Așteptare minimă în secunde','number',15,30)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">{input('approvedFee','Comision aprobat pentru vânzări (opțional)')}
          {!s.approvedFee&&<button type="button" className={btn} onClick={()=>update({approvedFee:'2%'})}>Aplică 2% pentru această agenție</button>}
        </div>
        <p className={muted}>Jarvis comunică valoarea la cerere și împreună cu draftul. Introdu comisionul în %, EUR sau RON. Poți adăuga „+ TVA” sau „TVA inclus”. Dacă lași câmpul liber, agentul va răspunde la întrebările despre valoarea exactă.</p>
        {(Object.entries({personality:'Comportament',knowledge:'Informații aprobate',faq:'Întrebări și răspunsuri',objections:'Obiecții',examples:'Corecturi aprobate'}) as [keyof Settings,string][]).map(([key,title])=>
        <Label key={key} title={title}><textarea className={style} rows={4} value={String(s[key])} onChange={e=>update({[key]:e.target.value})}/></Label>)}
        <Label title="Simulator · răspuns fictiv al proprietarului"><textarea className={style} rows={4} value={example} onChange={e=>change(e.target.value)}/></Label>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Label title={'Bibliotecă · '+practiceCases.length+' situații de practică'}>
          <select className={style} value={topic} onChange={e=>{chooseTopic(e.target.value);chooseProperty('');change('');respond('');}}>
            {[...new Set(practiceCases.map(c=>c.topic))].map(group=><option key={group}>{group}</option>)}
          </select>
        </Label>
        <Label title="Exemplu fictiv">
          <select className={style} value={practiceCases.findIndex(c=>c.topic===topic&&c.text===example&&c.property===property)} onChange={e=>{
            const choice=practiceCases[Number(e.target.value)];chooseProperty(choice?.property||'');change(choice?.text||'');respond('');
          }}>
            <option value={-1}>Mesaj personalizat</option>
            {practiceCases.map((c,i)=>c.topic===topic&&<option key={i} value={i}>{c.property} · {c.text}</option>)}
          </select>
        </Label>
      </div>
      {property&&<p className={muted+' mt-2'}>{property}</p>}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Label title="Etapa conversației"><select className={style} value={phase} onChange={e=>{choosePhase(e.target.value);respond('');}}>
          <option value="invite">După invitație</option><option value="address">Așteptăm adresa</option><option value="conditions">Așteptăm acordul pentru condiții</option><option value="plan">Așteptăm RLV-ul</option>
        </select></Label><Check title="Cu fișier primit" value={attachment} onChange={v=>{setAttachment(v);respond('');}}/>
        <button className={primary} disabled={!example.trim()} onClick={async()=>{
          const previous=phase==='plan'?requestRLV:phase==='conditions'?contractText({previous:'',approvedFee:s.approvedFee}):phase==='address'?addressQuestion:template?.components.find(c=>c.type==='BODY')?.text||invitation;
          const r=await run('analyze',{settings:s,text:example,property,stage:phase,attachment,previous});
          respond(r?(r.transfer?'Verificare de către agent · ':r.closed?'Conversație închisă · ':'')+r.intent+'\n'+(r.reply||'Fără răspuns automat'):'');
        }}>Simulează fără expediere</button></div>
        {answer&&<div className="mt-3 space-y-3 rounded-xl bg-[#eee8df] p-4 text-sm text-slate-900">
          <div className="w-fit max-w-[88%] whitespace-pre-wrap rounded-xl rounded-tl-none bg-white p-3 shadow-sm">{example}</div>
          <div className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-xl rounded-tr-none bg-[#d9fdd3] p-3 shadow-sm">{answer}</div>
        </div>}
    </details>
    <div className={area==='account'||area==='test'?'hidden':'flex flex-wrap items-center gap-4'}>
      <button className={primary} onClick={async()=>{const result=await run('save',{settings:s,version});if(result)setVersion(result.version);}}>Salvează setările</button>
      <p className={muted}>Salvarea păstrează starea curentă a automatizărilor.</p>
    </div>
    </>}
    </div>
  </div>;
}

type ThreadLine={id:string;text:string;direction:string;createdAt:string;status?:string;attachments?:{name:string}[]};
function ChatHistory({row}:{row:Row}){
  const api=useCommunications();
  const [lines,setLines]=useState<ThreadLine[]>([]),[error,setError]=useState('');
  const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let active=true;
    if(row.conversationId)api('conversations/'+encodeURIComponent(row.conversationId)+'/messages')
      .then(result=>{if(active){setLines([...result.messages].reverse());setError('');}})
      .catch(()=>{if(active)setError('Istoricul nu a putut fi încărcat. Verifică accesul în Inbox.');});
    return ()=>{active=false;};
  },[row.conversationId,row.replyId,row.replyState,row.contractStatus,row.lastReply,api]);
  useEffect(()=>{if(box.current)box.current.scrollTop=box.current.scrollHeight;},[lines]);
  if(!row.conversationId)return null;
  return <div className="overflow-hidden rounded-2xl border">
    <div className="flex items-center justify-between gap-2 bg-[#075e54] px-4 py-3 text-white"><strong className="text-sm">{row.phone||'Proprietar'}</strong>
      <a href={'/inbox?conversationId='+row.conversationId} className="inline-flex items-center gap-1 text-xs font-medium hover:underline">Deschide în Inbox <ExternalLink size={14}/></a></div>
    <div ref={box} role="log" aria-label="Istoric WhatsApp" className="max-h-96 min-h-32 space-y-3 overflow-y-auto bg-[#efeae2] p-4 text-slate-900 dark:bg-[#0b141a] dark:text-slate-100" style={{backgroundImage:'radial-gradient(#758d8120 1px, transparent 1px)',backgroundSize:'16px 16px'}}>
      {!lines.length&&<p className="mx-auto w-fit rounded-lg bg-white/90 p-2 text-center text-xs text-slate-600">{error||row.lastReply||'Mesajele vor apărea aici.'}</p>}
      {lines.map(m=><div key={m.id} className={'w-fit max-w-[88%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm shadow-sm [overflow-wrap:anywhere] '+(m.direction==='received'?'rounded-tl-none bg-white dark:bg-[#202c33]':'ml-auto rounded-tr-none bg-[#d9fdd3] dark:bg-[#005c4b]')}>
        {m.text.replaceAll('[DRAFT_PDF]','[Proiect de contract]').replaceAll('[RLV_UPLOAD]','[Încărcare privată]')}
        {m.attachments?.map((a,i)=><p key={i} className="font-medium">📎 {a.name||'Fișier'}</p>)}
        <p className="mt-1 text-right text-[11px] opacity-70">{format(m.createdAt)} {m.direction==='sent'&&(m.status==='read'?' ✓✓ Citit':m.status==='delivered'?' ✓✓ Livrat':states[m.status||'']||m.status)}</p>
      </div>)}
    </div>
  </div>;
}
function ProspectList({rows,run,data}:{rows:Row[];run:Run;data:Data}){
  const [id,pick]=useState('');
  const current=rows.find(r=>r.id===id)||rows[0];
  if(!current)return null;
  return <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(240px,30%)_minmax(0,1fr)]">
    <aside className="max-h-72 overflow-auto rounded-2xl border bg-card lg:sticky lg:top-24 lg:max-h-[72vh]">
      <h2 className="sticky top-0 z-[1] border-b bg-card px-4 py-3 font-semibold">Proprietăți · {rows.length}</h2>
      {rows.map(r=><button key={r.id} aria-pressed={current.id===r.id} onClick={()=>pick(r.id)} className={'flex w-full items-center gap-3 border-b px-3 py-4 text-left last:border-0 '+(current.id===r.id?'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500/30':'hover:bg-muted')}>
        {r.image?.startsWith('https://')?<img loading="lazy" referrerPolicy="no-referrer" alt="" src={r.image} className="size-11 shrink-0 rounded-full object-cover"/>:<span className="rounded-full bg-emerald-600/10 p-3 text-emerald-600"><MessageCircle size={19}/></span>}
        <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{r.title||r.phone||'Proprietate'}</strong><span className="block truncate text-xs text-muted-foreground">{r.lastReply||r.location||r.source}</span>
          <span className="mt-1 block truncate text-xs font-medium text-emerald-700 dark:text-emerald-400">{r.human?'De preluat':r.decision==='collaborates'?r.termsAcceptedAt?'Condiții acceptate':r.addressComplete?'Acord pentru condiții':'Adresă de completat':states[r.state]||r.state}</span></span>
      </button>)}
    </aside>
    <Prospect key={current.id+'-'+current.replyId} r={current} run={run} data={data}/>
  </div>;
}

function Prospect({r,run,data}:{r:Row;run:Run;data:Data}) {
  const [draft,setDraft]=useState(r.draft || '');
  const action=(name:string)=>run(name,{id:r.id});
  return <article className={panel+' space-y-3'}>
    <div className="flex flex-wrap gap-4">
      {/^https:\/\//.test(r.image)&&<img loading="lazy" referrerPolicy="no-referrer" alt="" src={r.image} className="h-24 w-32 rounded-xl object-cover"/>}
      <div className="min-w-0 flex-1 space-y-1">
        <p className={muted}>{r.source} · {r.location} · {r.price}</p>
        <h3 className="break-words font-semibold">{/^https?:\/\//.test(r.link)?<a href={r.link} target="_blank" rel="noreferrer">{r.title} <ExternalLink size={14} className="inline"/></a>:r.title}</h3>
        <p className="text-sm">{r.phone || 'Telefon în așteptare'} · {data.agents.find(a=>a.id===r.uid)?.name || 'Agent indisponibil'} · {format(r.acceptedAt || r.addedAt)} · {r.assignment}</p>
        <p className={muted}>{r.consent?<><CheckCircle2 size={15} className="inline text-emerald-600"/> Acord de contactare · {r.consentSource}</>:'Fără acord confirmat'} · {r.matches} cereri compatibile</p>
      </div>
      <div className="space-y-2 text-sm"><span className="inline-block rounded-full bg-muted px-3 py-1 font-medium">{r.excluded?'Exclus':r.paused?'Suspendat':states[r.state] || r.state}</span>
        <details><summary className="cursor-pointer">Scor {r.score}/100</summary>{Object.entries(r.reasons).map(([k,v])=><div key={k}>{k} +{v}</div>)}</details>
      </div>
    </div>
    {r.reason&&<p className="text-sm text-amber-700 dark:text-amber-400">{r.reason}</p>}
    {r.acceptedAt&&<ol className="flex flex-wrap gap-2 text-xs">
      {([['Invitație',r.acceptedAt],['Colaborare',r.decision==='collaborates'],['Adresă',r.addressComplete],['Contract',r.contractSentAt],['Condiții',r.termsAcceptedAt],['RLV',r.rlv==='complete']] as const).map(([label,done],i)=>
        <li key={label} className={'rounded-full px-3 py-1.5 '+(done?'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300':'bg-muted text-muted-foreground')}>{done?'✓':i+1} {label}</li>)}</ol>}
    <ChatHistory row={r}/>
    {r.ownerAddress&&<p className="text-sm"><strong>{r.addressComplete?'Adresă comunicată':'Adresă parțială'}</strong> · {displayAddress(r.ownerAddress)}</p>}
    {r.termsAcceptedAt&&<p className="text-sm">Condiții confirmate · {format(r.termsAcceptedAt)} · „{r.termsQuote}”</p>}
    {r.intent&&<p className={muted}>Jarvis · {r.intent}{r.summary&&r.summary!==r.lastReply?' · '+r.summary:''}</p>}
    {r.draft && r.uid===data.uid && !r.excluded && <div className="space-y-2">
      <Label title="Răspuns propus de Jarvis"><textarea className={style} rows={3} readOnly={r.contractPending||r.planRequestPending||r.farewellPending} value={draft} onChange={e=>setDraft(e.target.value)}/></Label>
      <button className={primary} disabled={data.settings.paused || r.paused || !draft.trim()} onClick={()=>run('approve',{id:r.id,replyId:r.replyId,text:draft})}>Aprobă și trimite</button>
    </div>}
    {r.acceptedAt&&<div className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
      <strong>{decisions[r.decision||'pending']}</strong>
      {r.decisionQuote&&<span>„{r.decisionQuote}”</span>}
      {r.contractSentAt&&<span>Draft trimis · {format(r.contractSentAt)} · semnare la prima vizionare</span>}
      {r.contractStatus&&<span>Draft · {states[r.contractStatus]||r.contractStatus}</span>}
      {r.contractPending&&!r.contractStatus&&<span>Draft în pregătire</span>}
      {r.blocked&&<strong role="alert" className="text-amber-700">{r.blocked}</strong>}
      {r.mediaError&&<span>{r.mediaError}</span>}
      {r.pendingDocument&&<span>Se verifică documentul</span>}
      {r.missing&&<span>De completat · {r.missing}</span>}
      {r.coveredLevels?.length?<span>Niveluri identificate · {r.coveredLevels.join(', ')}</span>:null}
      {r.promisedFor?<span>Termen promis · {format(r.promisedFor)}</span>:r.followAt?<span>Revenire de la · {format(r.followAt)}</span>:null}
      {r.followCount?<span>Reveniri trimise · {r.followCount}</span>:null}
      {r.facts&&Object.keys(r.facts).length>0&&<details className="w-full"><summary className="cursor-pointer">Ce a comunicat proprietarul</summary>
        {Object.entries(r.facts).map(([k,f])=><p className="mt-1 break-words" key={k}><strong>{factLabels[k]}</strong> · {format(f.at)} · {f.text}</p>)}</details>}
      {r.planIds?.map((planId,i)=><button className={btn} key={planId} onClick={async()=>{
        const result=await run('viewPlan',{id:r.id,planId});if(result?.url)window.location.assign(result.url);
      }}>Descarcă documentul {i+1}</button>)}
      {r.termsAcceptedAt&&r.contractSentAt&&r.decision==='collaborates'&&<select disabled={r.pendingDocument} className={style} aria-label="Stare releveu" value={r.rlv||''} onChange={e=>{
        const rlv=e.target.value;
        const reference=['complete','partial'].includes(rlv)&&!r.planIds?.length?window.prompt('Referința documentului verificat în afara ImoDeus (minimum 5 caractere)'):'';
        if(reference!==null)void run('rlv',{id:r.id,rlv,reference});
      }}>
        <option value="" disabled>Solicitare nelivrată</option>
        {Object.entries(rlvLabels).map(([v,n])=><option disabled={['review','refused','unreadable','other'].includes(v)} key={v} value={v}>{n}</option>)}
      </select>}
    </div>}
    <div className="flex flex-wrap gap-2">

      {!r.excluded && !r.closed && <>
        {r.conversationId&&r.acceptedAt&&<button className={btn} onClick={()=>action(r.human?'resume':'takeover')}>{r.human?'Redă lui Jarvis':'Preia conversația'}</button>}
        <button className={btn} onClick={()=>action('suspend')}>{r.paused?'Reia':'Suspendă'}</button>
        <button className={btn} onClick={()=>action('check')}>Reverifică</button>
        <button className={btn} onClick={()=>{if(window.confirm('Excluzi definitiv această proprietate din automatizare?'))void action('exclude');}}>Exclude</button>
      </>}
    </div>

    {data.admin&&!r.test&&r.acceptedAt&&<Contract key={r.financeVersion || 'new'} r={r} run={run}/>}
  </article>;
}

export default function ProspectingWhatsApp() {
  const api=useCommunications();
  const {user}=useUser();
  const [data,set]=useState<Data>();
  const [settings,open]=useState(false);
  const [error,warn]=useState('');
  const [feedback,notify]=useState('');
  const [busy,lock]=useState(false);
  const [sent,tab]=useState(false);
  const [section,showSection]=useState('');
  const sections:Record<string,string>={active:'Conversații active',accepted:'Colaborări obținute',documents:'Documente în așteptare',ready:'Proprietăți pregătite',attention:'Necesită intervenție',without:'Fără RLV',closed:'Închise'};
  const [search,find]=useState('');
  const [source,filter]=useState('');
  const [agent,assign]=useState('');
  const [state,status]=useState('');
  const [decision,decide]=useState('');
  const [date,since]=useState('');
  const [to,until]=useState(localTime(Date.now()).date);
  const [report,setReport]=useState<Report>();
  const [costs,changeCosts]=useState({subscription:'',infrastructure:'',eur:'',usd:''});
  const [pages,move]=useState<string[]>(['']);
  const cursor=pages[pages.length-1];
  const refresh=useCallback(async()=>{
    const result:Data=await api('prospecting'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    set(result);return result;
  },[api,cursor]);
  useEffect(()=>{
    if(!user)return;
    const load=()=>refresh().catch(e=>warn(message(e)));
    void load();
    const timer=setInterval(()=>{if(!document.hidden&&!settings&&!busy)void load();},60000);
    return ()=>clearInterval(timer);
  },[refresh,user,settings,busy]);
  const run:Run=async(action,payload={})=>{
    if(busy)return;
    lock(true);warn('');notify('');
    try {
      const result=await api('prospecting','POST',action==='uploadDraft'?payload.file:{action,...payload});
      if(['discover','checkTest','simulate','analyze','report','financeOptions','previewDraft','viewPlan'].includes(action))return result;
      if(action==='finance')setReport(undefined);
      if(['prepareTest','closeTest','allowLive'].includes(action)){open(false);move(['']);tab(false);showSection('');find('');filter('');assign('');status('');decide('');since('');}
      if(action==='connect'||action==='provisionHook'){
        await refresh().catch(()=>warn('Configurarea a fost salvată. Reîncarcă pagina pentru actualizare.'));
        return result;
      }
      const updated=await refresh();
      notify(action==='approve'?'Răspuns adăugat în coadă.':action==='check'?'Reverificare programată.':'Modificările au fost salvate.');
      return {...result,version:updated.version};
    } catch(e){if(['discover','connect','provisionHook'].includes(action))throw e;warn(message(e));} finally{lock(false);}
  };
  if(!data)return <div className="p-6" role="status">{error || 'Se încarcă prospectarea WhatsApp…'}</div>;
  const s=data.settings;
  const rows=data.items.filter(r=>(!decision||(r.decision||'pending')===decision)&&(!source||r.source===source)&&(!agent||r.uid===agent)&&(!state||r.state===state)&&
    (!date||localTime(r.addedAt).date>=date)&&[r.title,r.location,r.phone].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const matchesSection=(r:Row,key:string)=>key==='accepted'?r.decision==='collaborates':stage(r)===key;
  const visible=rows.filter(r=>section?matchesSection(r,section):Boolean(r.acceptedAt)===sent);
  const contacted=rows.filter(r=>r.acceptedAt).length;
  const connected=data.connections.find(c=>c.id===data.whatChimp?.connectionId&&c.provider==='whatchimp');
  return <main className="mx-auto max-w-[1480px] space-y-4 p-3 md:p-6">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-r from-[#064e46] via-[#086c60] to-[#008069] px-5 py-5 text-white shadow-sm sm:px-7">
      <div className="flex items-center gap-4">
        <span className="hidden rounded-full bg-white/15 p-3 sm:block"><MessageCircle className="size-7"/></span>
        <div><p className="mb-1 text-xs font-medium tracking-wide text-emerald-100">{s.agencyName} · {connected?'WhatChimp conectat':'Conectare în așteptare'}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{settings?'Setări WhatsApp':'Prospectare WhatsApp'}</h1>
          <p className="mt-1 text-xs text-emerald-50">{s.paused?'În pauză':'Automatizări active'} · {data.deliveryAllowed?'Expediere autorizată':'Expedieri blocate'} · Ultima verificare {format(data.lastRun)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-foreground">
        <button className={btn} aria-label="Actualizează" onClick={()=>{warn('');void refresh().catch(e=>warn(message(e)));}}><RefreshCw size={16}/></button>
        <button className={btn} onClick={()=>open(!settings)}><Settings2 size={16}/>{settings?'Înapoi la listă':'Setări'}</button>
          {(data.admin||data.whatChimp?.uid===data.uid)&&<><button className={s.paused?primary:btn+' text-red-600'} disabled={busy||!data.configured||(s.paused&&data.whatChimp?.mode==='test'&&!data.deliveryAllowed)} onClick={()=>{
            if(!s.paused||window.confirm(data.whatChimp?.mode==='test'?'Pornești testul? Se pot trimite mesaje WhatsApp reale, cu cost, doar către +'+data.whatChimp.phone+'.':'Pornești automatizările salvate? Trimiterile active pot contacta proprietari reali.')) {
              open(false);void run('pause',{paused:!s.paused,version:data.version,testId:data.whatChimp?.id});
            }
          }}>{s.paused?<Play size={16}/>:<Pause size={16}/>}{s.paused?(data.whatChimp?.mode==='test'?'Pornește testul':'Pornește'):'Oprește automatizările'}</button></>}
      </div>
    </header>
    {(error||feedback||data.error)&&<div role="status" className={'sticky top-2 z-10 rounded-lg border bg-background p-3 shadow '+(error||data.error?'text-red-600':'text-emerald-700')}>{error||data.error||feedback}</div>}
    {!settings&&<><section className="grid grid-cols-2 divide-x overflow-hidden rounded-2xl border bg-card shadow-sm lg:grid-cols-4">
      {[[s.paused?'În pauză':'Activ','Automatizări'],[data.used+' / '+s.hourly,'Proprietari noi · 60 min'],[String(data.available),'Locuri disponibile pentru mine'],[data.today+' / '+s.daily,'Proprietari noi astăzi']].map(([value,label])=>
        <div key={label} className="p-4 sm:px-6"><p className={muted}>{label}</p><p className="mt-1 text-xl font-semibold tracking-tight text-[#007d68] dark:text-emerald-300">{value}</p></div>)}
    </section>
    <div className={panel+' flex flex-wrap items-center justify-between gap-3'}>
      <div className="space-y-1 text-sm"><p>Agentul 1 · {s.collect?'selecție activată':'oprit'} &nbsp; Agentul 2 · {s.send?'trimitere activată':'oprit'} &nbsp; Jarvis · {s.mode==='off'?'oprit':s.mode==='assisted'?'asistat':'automat'}</p>
        <p className={muted}>Ai folosit {data.own} din {data.limit} locuri. {data.available?'':'Următorul loc la '+format(data.next)+'. '}Răspunsurile, drafturile și revenirile nu consumă locuri.</p></div>
      <form className="flex items-end gap-2" onSubmit={e=>{e.preventDefault();void run('limit',{limit:Number(new FormData(e.currentTarget).get('limit'))});}}>
        <Label title="Proprietari noi pe oră · limita mea"><input className={style} type="number" min={1} max={s.hourly} required name="limit" key={data.limit} defaultValue={data.limit}/></Label>
        <button className={btn} disabled={busy}>Salvează</button></form>
    </div>
    </>}
    {data.whatChimp?.mode==='test'?<div className="space-y-2 rounded-xl border border-amber-500 p-4 text-sm">
      {!data.deliveryAllowed&&<p role="status" className="font-semibold">Expedierile sunt blocate pe server. Testul poate fi pregătit și verificat fără a trimite mesaje.</p>}
      <strong>Test izolat WhatChimp {data.whatChimp.phone?'· +'+data.whatChimp.phone:''} · {s.paused?'în pauză':'activ'}</strong>
      <p>Trimiterile WhatsApp prin WhatChimp sunt reale și pot genera costuri. Jarvis folosește un PDF demonstrativ. Pentru oprire definitivă, pune testul în pauză și închide-l din Setări.</p>
      {data.testPreview&&<p className="whitespace-pre-line">{data.testPreview}</p>}
    </div>:<><DraftInstructions data={data} run={run}/></>}
    {settings?<Configuration data={data} run={run}/>:<>
      <section className="space-y-4">
        <div className="flex flex-wrap gap-2 border-b">{['Proprietăți adăugate','Proprietăți prospectate'].map((name,i)=>
          <button key={name} onClick={()=>{showSection('');tab(Boolean(i));}} className={'border-b-2 px-3 py-3 text-sm font-semibold '+(!section&&sent===Boolean(i)?'border-emerald-600 text-emerald-700':'border-transparent text-muted-foreground')}>{name} · {i?contacted:rows.length-contacted}</button>)}</div>
        <div className="flex flex-wrap gap-2">{Object.entries(sections).map(([k,label])=><button key={k} aria-pressed={section===k}
          className={section===k?primary:btn} onClick={()=>showSection(section===k?'':k)}>{label} · {rows.filter(r=>matchesSection(r,k)).length}</button>)}</div>
        {data.admin&&<p className={muted}>Ultimul lot · {data.backlog||0} proprietăți · întârziere maximă {data.lagSeconds||0} s. Filtrele de mai jos se aplică paginii curente.</p>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input className={style} aria-label="Caută în pagină" placeholder="Titlu, zonă sau telefon" value={search} onChange={e=>find(e.target.value)}/>
          <select className={style} aria-label="Portal" value={source} onChange={e=>filter(e.target.value)}><option value="">Toate portalurile</option>{portal.options.map(p=><option key={p}>{p}</option>)}</select>
          <select className={style} aria-label="Agent" value={agent} onChange={e=>assign(e.target.value)}><option value="">Toți agenții</option>{data.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <select className={style} aria-label="Decizie colaborare" value={decision} onChange={e=>decide(e.target.value)}><option value="">Toate deciziile</option>{Object.entries(decisions).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
          <select className={style} aria-label="Stare" value={state} onChange={e=>status(e.target.value)}><option value="">Toate stările</option>{Object.entries(states).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
          <input className={style} type="date" aria-label="Adăugate începând cu" value={date} onChange={e=>since(e.target.value)}/>
        </div>
        {data.admin&&<details className={panel}>
          <summary className="cursor-pointer text-sm font-semibold">Raport pentru întreaga perioadă</summary>
          <div className={grid+' mt-3'}>
            {(Object.entries({subscription:'Abonament alocat · RON',infrastructure:'Infrastructură alocată · RON',eur:'RON pentru 1 EUR',usd:'RON pentru 1 USD'}) as [keyof typeof costs,string][]).map(([field,title])=>
              <Label key={field} title={title}><input type="number" step="any" min="0" className={style} value={costs[field]} onChange={e=>{changeCosts({...costs,[field]:e.target.value});setReport(undefined);}}/></Label>)}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Label title="De la"><input className={style} type="date" value={date||localTime(Date.now()-29*86400000).date} onChange={e=>since(e.target.value)}/></Label>
            <Label title="Până la"><input className={style} type="date" value={to} onChange={e=>until(e.target.value)}/></Label>
            <button className={btn} disabled={busy} onClick={async()=>setReport(await run('report',{from:date||localTime(Date.now()-29*86400000).date,to,source,agent,search,costs:{subscription:Number(costs.subscription),infrastructure:Number(costs.infrastructure),eur:costs.eur?Number(costs.eur):null,usd:costs.usd?Number(costs.usd):null}}))}>Calculează</button>
          </div>
          <p className={muted+' mt-2'}>Include toate paginile, după data selecției, portal, agent și textul căutat. Sunt incluse toate stările.</p>
          {report&&<div className="mt-3 space-y-2 text-sm"><p>{report.filter.from} – {report.filter.to} · {report.filter.source||'Toate portalurile'} · {data.agents.find(a=>a.id===report.filter.agent)?.name||'Toți agenții'} · {report.filter.search}</p>
            <div className={grid}>{Object.entries({'Selectate':report.selected,'În așteptare':report.pending,'Proprietari contactați':report.contacted,'Livrate':report.delivered,'Citite':report.read,'Răspunsuri':report.replies,'Rată de răspuns':report.rate===null?'Indisponibilă':report.rate+'%','Interesați':report.interested,'Colaborări acceptate':report.accepted,'Nu colaborează':report.declined,'Decizie în așteptare':report.pendingDecision,'Drafturi acceptate':report.draftsSent,'Drafturi livrate':report.draftsDelivered,'Drafturi eșuate sau incerte':report.draftFailures,'Intervenții':report.escalations,'Reveniri':report.reminders,'RLV complete':report.rlvComplete,'RLV parțiale':report.rlvPartial}).map(([label,value])=><div key={label} className="rounded-lg bg-muted p-3">{label} <strong>{value}</strong></div>)}</div>
            <p>Cost decontat pentru invitații · {Object.entries(report.costs).map(([c,v])=>v.toFixed(4)+' '+c).join(', ')||'Nicio sumă decontată'}</p>
            <p>Cost estimat al analizelor Jarvis salvate · {report.aiCostUSD.toFixed(4)} USD</p>
            <FinancialResults result={report.financial}/>
          </div>}
        </details>}
        <p className={muted}>Pagina {pages.length} · {rows.length} proprietăți după filtrare · {rows.filter(r=>r.lastReply).length} răspunsuri · {rows.filter(r=>r.decision==='collaborates').length} colaborări acceptate · {rows.filter(r=>r.decision==='does_not_collaborate').length} refuzuri · {rows.filter(r=>r.contractSentAt).length} drafturi trimise</p>
        <ProspectList rows={visible} run={run} data={data}/>
        {!visible.length&&<div className="flex flex-col items-center rounded-2xl border bg-[#efeae2] px-5 py-12 text-center text-slate-800 dark:bg-[#0b141a] dark:text-slate-200" style={{backgroundImage:'radial-gradient(#758d8125 1px, transparent 1px)',backgroundSize:'16px 16px'}}>
          <span className="mb-4 rounded-full bg-[#008069] p-4 text-white shadow-md"><MessageCircle size={28}/></span><h2 className="font-semibold">{data.configured?'Nu sunt proprietăți în această selecție.':'Automatizările așteaptă configurarea.'}</h2>
          <p className="mt-2 max-w-md text-sm opacity-75">{section||rows.length?'Schimbă filtrul sau alege o altă categorie.':'După prima invitație, poți urmări aici răspunsurile proprietarilor și pașii parcurși de Jarvis.'}</p>
          {data.manager&&<button className={primary+' mt-4'} onClick={()=>open(true)}>Cont și șabloane</button>}</div>}
        <div className="flex justify-between"><button className={btn} disabled={pages.length===1} onClick={()=>move(pages.slice(0,-1))}>Înapoi</button>
          <button className={btn} disabled={!data.cursor} onClick={()=>move([...pages,data.cursor!])}>Înainte</button></div>
      </section>
    </>}
  </main>;
}
