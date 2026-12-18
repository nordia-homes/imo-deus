'use client';

import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import '@/components/communications/whatsapp-studio.css';
import '@/components/communications/whatsapp-studio-v2.css';
import './prospecting-studio.css';
import Link from 'next/link';
import {MessageCircle,Settings2,RefreshCw,Pause,Play,ExternalLink,CheckCircle2,Search,SlidersHorizontal,
 LockKeyhole,ArrowLeft,ArrowRight,ChevronRight,LayoutTemplate,ChartNoAxesCombined,FileText,ShieldCheck,
 Sparkles,House,Inbox,Users,Send,Link2,Clock3,Check as Tick,FlaskConical,Wallet,X,Activity,KeyRound,MapPin,
 ArrowUpRight,Building2,Handshake,Layers3,LayoutGrid,List,FolderOpen,BadgeCheck} from 'lucide-react';
import type {BotChoice} from '@/lib/communications/prospecting/discovery';
import { addressQuestion,contractText,termsQuestion,testTemplateName,asksCollaboration,invitation,terms,signing,requestRLV } from '@/lib/communications/prospecting/collaboration';
import {displayAddress,type OwnerAddress} from '@/lib/communications/prospecting/owner-address';
import {stage,validReminder,reminderCopy} from '@/lib/communications/prospecting/follow';
import { practiceCases } from '@/lib/communications/prospecting/academy';
import { useCommunications } from '@/components/communications/useCommunications';
import { useUser } from '@/firebase';
import { defaults, fields, portal, localTime, type Settings } from '@/lib/communications/prospecting/settings';
import type { Connection } from '@/lib/communications/model';

import {initialDesign,buttonLabels,draftSchema,designError,sampleKeys,type ButtonKind,type Design,type Draft} from '@/lib/communications/prospecting/template-design';
import {ManualPhone,PhoneAccess} from '@/components/owner-listings/ManualPhone';
import {LocalPhones} from '@/components/owner-listings/LocalPhones';
import {ImoradarConnect} from '@/components/owner-listings/ImoradarConnect';
import {DoorOpen,Maximize2,CalendarDays,Bath,UserRoundCheck,ArrowUp,Copy,Type,Phone,Save,Upload,Image as ImageIcon,Video,Trash2,CheckCheck,Reply,Plus} from 'lucide-react';
type Row = {
  directCallAt?:string;directCallAgent?:string;originalLink?:string;rooms?:string;area?:string;year?:string;floor?:string;
  bathrooms?:string;layout?:string;city?:string;propertyType?:string;transactionType?:string;
  phoneManual?:boolean;addedToProspects?:boolean;manual?:boolean;taken?:boolean;phoneStatus?:string;phoneInfo?:string;
  ownerAI?:{verdict:string;model:string;supervisor:string;reason:string};
  ownerAddress?:OwnerAddress;addressComplete?:boolean;termsAcceptedAt?:string;termsQuote?:string;planRequestedAt?:string;planRequestPending?:boolean;farewellPending?:boolean;
  test?:boolean;
  planIds?:string[]; missing?:string; blocked?:string; mediaError?:string; coveredLevels?:string[]; promisedFor?:number; followAt?:number; followCount?:number;
  facts?:Record<string,{at:string;text:string}>;pendingDocument?:boolean;
  assignment?:string; finance?:Finance;financeVersion?:string;
  id:string; uid:string; title:string; location:string; price:string; source:string; portalLabel?:string; link:string; image:string;
  addedAt:number; score:number; matches:number; reasons:Record<string,number>; state:string; reason?:string;
  phone?:string; consent?:boolean; consentSource?:string; acceptedAt?:string; summary?:string; intent?:string;
  lastReply?:string; excluded?:boolean; paused?:boolean; human?:boolean; closed?:boolean; decision?:string;decisionQuote?:string;contractSentAt?:string;contractPending?:boolean;contractStatus?:string;rlv?:string;
  draft?:string; replyId?:string; conversationId?:string; replyState?:string; nextCheck?:number;
};
type ContractDraft={name:string;at:string};
type Data = {
  manager:boolean;account:{monthly:number;currency:string;configured:boolean;used:number;until:string;processing:boolean;documents:boolean};
  deliveryAllowed?:boolean;liveAllowed?:boolean;
  whatChimp?:{mode:'test'|'live'|'locked';phone?:string;id:string;connectionId:string;uid?:string};testPreview?:string;
  planScannerReady?:boolean;scannerConfigured?:boolean;lagSeconds?:number;backlog?:number;
  agencyDraft?:ContractDraft;personalDraft?:ContractDraft;
  uid:string; admin:boolean; configured:boolean; settings:Settings; limit:number; used:number; own:number; today:number;
  available:number; next:number; lastRun?:string; nextRun?:number; error?:string; version:string; cursor:string|null;
  agents:{id:string;name:string}[]; connections:(Connection&{endpointId?:string;testWebhook?:string})[]; items:Row[];
};
type Template = {design?:Design;issue?:string;providerId?:string;updatedAt?:string;editable?:boolean;name:string;language:string;bodyParameterCount:number;components:{type:string;text?:string}[];status:string;sendable:boolean;category:string};
type Report = Awaited<ReturnType<typeof import('@/lib/communications/prospecting/report').report>>;
type Run = (action:string,payload?:Record<string,unknown>)=>Promise<any>;
const dots={backgroundImage:'radial-gradient(#698d791c 1px, transparent 1px)',backgroundSize:'14px 14px'};
const style='rounded-xl border border-border bg-white text-[#204638] px-3 py-2.5 text-sm font-normal min-w-0 max-w-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/60';
const btn=style+' inline-flex items-center justify-center gap-2 !font-medium hover:bg-muted disabled:opacity-45 disabled:cursor-not-allowed';
const primary=btn+' !border-transparent !bg-[#0d9663] !text-white hover:!bg-[#066452] shadow-sm';
const panel='wa-panel wp-panel min-w-0';
const muted='wp-muted text-sm leading-relaxed';
const grid='grid gap-4 sm:grid-cols-2 xl:grid-cols-4';
const iconButton='inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50';
function ModelPair(){
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    <span className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/10 px-2.5 py-2 text-violet-700 dark:text-violet-300"><Sparkles size={14}/>GPT-6.2 Sol · redactare</span>
    <span className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500/10 px-2.5 py-2 text-teal-800 dark:text-teal-300"><ShieldCheck size={14}/>GPT-6.1 Terra · control</span>
  </div>;
}
function Villa(){
  return <svg viewBox="0 0 400 184" className="wp-villa" role="img" aria-label="Ilustrație cu o casă modernă și grădină">
    <defs>
      <linearGradient id="wp-sky" x2="0" y2="1"><stop stopColor="#bdeae6"/><stop offset="1" stopColor="#eefbd7"/></linearGradient>
      <linearGradient id="wp-window" x2=".8" y2="1"><stop stopColor="#214b4a"/><stop offset="1" stopColor="#5a9a8b"/></linearGradient>
      <pattern id="wp-wood" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#c68e5c"/><path d="M1 0v5" stroke="#996943"/></pattern>
      <g id="wp-tree"><path fill="#377a55" d="M0 0q-20-10-9-56Q-4-89 2-92q6 0 12 55T0 0Z"/><path stroke="#265a43" strokeWidth="2" d="M0 10v-75M0-33l8-15M0-25l-8-12"/><path fill="#8fbb49" d="M0-89Q-19-40-7-12Q-10-44 0-89"/></g>
    </defs>
    <rect width="400" height="184" fill="url(#wp-sky)"/><circle cx="310" cy="41" r="26" fill="#ffda74"/>
    <path d="M14 37h73c-3-7-12-8-20-8-8-18-27-12-29 1-15-1-20 1-24 7Zm248-12h37c-8-13-19-11-23-4-5-2-10-1-14 4Z" fill="#fffdf3" opacity=".8"/>
    <path d="M0 125Q78 50 167 105q78 12 153-20 54-23 80 0v99H0" fill="#98c888"/>
    <path d="M0 135q46-17 137 4t263-22v67H0" fill="#699f56"/>
    <use href="#wp-tree" x="48" y="146"/><use href="#wp-tree" x="359" y="139"/>
    <path d="M60 148V84l57-13 142 6 76 24v47" fill="#e1dfc8"/>
    <path d="M61 86h89v61H61z" fill="#f3edda"/><path d="M73 96h68v51H73z" fill="url(#wp-wood)"/>
    <path d="M116 88V39h152v52Z" fill="#faf7e9"/><path d="M268 39l37 12v45l-37-8Z" fill="#cfceb9"/>
    <path d="M111 35h160l40 13-7 4-36-11H111Z" fill="#243f39"/>
    <path d="M130 48h125v33H130zm32 46h101v52H162z" fill="url(#wp-window)"/>
    <path d="M137 81l25-33h12l-25 33zm43 65 34-52h20l-36 52Z" fill="#c5e8d8" opacity=".24"/>
    <path d="M153 48v33m32-33v33m34-33v33m-29 14v52m38-52v52" stroke="#203e3e" strokeWidth="3"/>
    <path d="M277 52l19 6v27l-19-5Z" fill="#436d65"/><path d="M273 94h32v53h-32z" fill="url(#wp-wood)"/>
    <path d="M279 145V99h19v46" fill="#294339"/><path d="M145 90h15v58h-15zm118 0h9v58h-9zm41 8h20v48h-20z" fill="#fff9e6"/>
    <path d="M54 81h220l67 17v6l-69-14H54Z" fill="#2a5147"/><path d="M143 85h131l63 14-67-11H143Z" fill="#ecf1dc"/>
    <path d="M48 146h288v5H48z" fill="#425d47"/><path d="M121 151h193l43 33H61z" fill="#d9dcbf"/>
    <path d="M116 151H58l-49 33h73Z" fill="#c6ceb3"/><path d="M190 151l-13 33m85-33 18 33m-163-19h214" fill="none" stroke="#a9baa1"/>
    <path d="M0 155q12-43 32-19 6-16 20-6 13 10 5 26H0m292 6q0-25 19-16 13-26 35-8 12-36 54-29v53Z" fill="#2f7451"/>
    <path d="M0 168q19-19 44-9l-39 25H0m314-21q17-26 38-9 24-25 48-5v35h-71Z" fill="#86b649"/>
  </svg>;
}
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
  return <details open className={panel}>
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

function TemplateStudio({sender,all,reload,agency,children}:{sender?:Connection;all:Template[];reload:()=>void;agency:string;children:ReactNode}){
  const api=useCommunications();
  const [drafts,list]=useState<Draft[]>([]),[d,edit]=useState<Draft>(initialDesign);
  const [busy,lock]=useState(false),[note,tell]=useState(''),[error,warn]=useState('');
  const [dirty,change]=useState(false),[search,find]=useState(''),[tab,setTab]=useState('all');
  const {user:editorUser}=useUser();
  const [fileError,fileWarning]=useState(false);
  const [url,setUrl]=useState(''),[remote,inspect]=useState<Template>();
  const call=useCallback((action:string,payload:object={})=>api('prospecting','POST',{...payload,action}),[api]);
  const load=useCallback(async()=>list((await call('listTemplates')).drafts),[call]);
  useEffect(()=>{void load().catch(e=>warn(message(e)));},[load]);
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  const modern=sender?.externalId.startsWith('ch_'),auth=d.category==='authentication';
  const parsed=draftSchema.safeParse(d);
  const issue=parsed.success?designError(parsed.data):'Verifică limba și limitele câmpurilor.',valid=!issue;
  const match=all.find(t=>t.name===d.name&&t.language===d.language);
  const invitationReady=d.category==='marketing'&&d.language==='ro'&&asksCollaboration(d.body)&&!sampleKeys(d).length;
  const choose=(draft:Draft,t?:Template)=>{
    if(dirty&&!window.confirm('Renunți la modificările nesalvate?'))return;
    edit({...initialDesign(),...draft});inspect(t);setUrl('');change(false);tell('');warn('');
  };
  const update=(patch:Partial<Draft>)=>{edit(prev=>({...prev,...patch}));change(true);tell('');warn('');};
  const act=async(fn:()=>Promise<unknown>)=>{
    lock(true);warn('');tell('');
    try{await fn();}catch(e){warn(message(e));}finally{lock(false);}
  };
  const save=async()=>{
    const result=await call('saveTemplateDraft',d);edit(result);change(false);
    list(old=>[result,...old.filter(x=>x.id!==result.id)]);tell('Schiță salvată în ImoDeus.');
    return result;
  };
  const send=async(preview:boolean)=>{
    if(!preview&&!window.confirm(d.providerId?'Retrimiți șablonul la Meta? Aprobarea va fi reluată.':'Trimiți acest șablon spre aprobare la Meta prin WhatChimp?'))return;
    const draft=preview?d:await save();
    const r=await call(preview?'previewTemplate':'submitTemplate',{...draft,connectionId:sender?.id});
    if(preview){if(!r.valid)warn(r.issues.join(' · ')||'WhatChimp a respins formatul.');else tell('Format acceptat de WhatChimp. Nu s-a cerut aprobarea Meta.'+(r.warnings?.length?' '+r.warnings.join(' · '):''));}
    else{tell('Șablon trimis la aprobare. Urmărește starea în bibliotecă.');reload();}
  };
  const upload=async(file:File)=>{
    const form=new FormData();form.set('file',file);form.set('action','templateMedia');form.set('connectionId',sender!.id);
    const media=await api('prospecting','POST',form);update({header:media});setUrl(URL.createObjectURL(file));tell('Fișier încărcat în WhatChimp. Salvează schița pentru a-l păstra în editor.');
  };
  const filter=(v:{name:string;body?:string})=>(v.name+' '+(v.body||'')).toLowerCase().includes(search.trim().toLowerCase());
  const shown=all.filter(t=>(tab==='all'||t.status===tab)&&filter({name:t.name,body:t.design?.body||t.components.find(c=>c.type==='BODY')?.text}));
  const saved=['all','draft'].includes(tab)?drafts.filter(filter):[];
  const status:Record<string,string>={APPROVED:'Aprobat',PENDING:'În verificare',REJECTED:'Respins',DRAFT:'Schiță',DISABLED:'Dezactivat',PAUSED:'În pauză'};
  const readOnly=!!remote&&!remote.editable;
  const duplicate=()=>{const {providerId,updatedAt,id,savedAt,...value}=d;choose({...value,name:''});};
  const blocked=busy||!modern||!valid||readOnly||!!match&&!d.providerId||!!d.providerId&&(!match?.editable||match.providerId!==d.providerId||match.updatedAt!==d.updatedAt);
  const h=d.header;
  useEffect(()=>{
    fileWarning(false);
    if(url||!h?.example||!sender||!editorUser||h.type==='document')return;
    const controller=new AbortController();
    const params=new URLSearchParams({templateFile:h.example,connectionId:sender.id,origin:h.origin||''});
    void (async()=>{
      const res=await fetch('/api/communications/prospecting?'+params,{headers:{Authorization:'Bearer '+await editorUser.getIdToken()},signal:controller.signal});
      if(!res.ok)throw Error();
      const f=await res.blob();
      if(!controller.signal.aborted)setUrl(URL.createObjectURL(f));
    })().catch(()=>{if(!controller.signal.aborted)fileWarning(true);});
    return ()=>controller.abort();
  },[h?.example,h?.origin,h?.type,sender?.id,editorUser,url]);
  const buttonPatch=(i:number,v:Partial<Design['buttons'][number]>)=>update({buttons:d.buttons.map((b,j)=>j===i?{...b,...v}:b)});
  const sample=(v:string)=>v.replace(/{{(\w+)}}/g,(tag,k)=>d.examples[k]||tag);
  const code:NonNullable<Design['code']>=d.code||{expiry_minutes:10,security_note:true,button:'copy' as const,button_text:'Copiază codul'};
  const adjustCode=(v:Partial<typeof code>)=>update({code:{...code,...v}});
  return <section className="wt">
    <header className="wt-top">
      <div><span className="wa-eyebrow"><LayoutTemplate size={16}/> WHATSAPP STUDIO</span><h2>Șabloane</h2></div>
      <div className="wt-actions"><button disabled={busy||!sender} className="wa-btn" onClick={()=>{reload();void act(load);}}><RefreshCw size={15}/>Sincronizează</button>
      <button disabled={busy} className="wa-btn wa-primary" onClick={()=>choose(initialDesign())}><Plus size={18}/>Șablon nou</button></div>
    </header>
    <div className="wt-grid">
      <section className="wt-rail">
        <h3>Bibliotecă <span>{all.length+drafts.length}</span></h3>
        <label className="wt-search"><Search size={16}/><input aria-label="Caută un șablon" placeholder="Caută un șablon" value={search} onChange={e=>find(e.target.value)}/></label>
        <select aria-label="Filtrează biblioteca" value={tab} onChange={e=>setTab(e.target.value)}><option value="all">Toate stările</option><option value="draft">Schițele mele</option>
          {Object.entries(status).map(([v,label])=><option key={v} value={v}>{label} · WhatChimp</option>)}</select>
        <div className="wt-library">
          {saved.map(t=><button key={t.id} disabled={busy} aria-pressed={t.id===d.id} onClick={()=>choose(t)}><small>Schiță locală · {t.language||'ro'}</small><strong>{t.name||'Fără nume'}</strong><span>{t.body}</span></button>)}
          {shown.map(t=><button key={t.providerId||t.name+t.language} disabled={busy} aria-pressed={remote===t} onClick={()=>choose({...t.design||{...initialDesign(),name:t.name,language:t.language,body:t.components.find(c=>c.type==='BODY')?.text||''},providerId:t.providerId,updatedAt:t.updatedAt},t)}>
            <small data-state={t.status}>{status[t.status]||t.status} · {t.language}</small><strong>{t.name}</strong><span>{t.design?.body||t.components.find(c=>c.type==='BODY')?.text}</span></button>)}
          {!shown.length&&!saved.length&&<p>{tab==='all'&&!search?'Șabloanele sincronizate și schițele salvate vor apărea aici.':'Niciun rezultat.'}</p>}
        </div>
      </section>
      <section className="wt-compose">
        <div className="wp-line"><h3>{remote?status[remote.status]||remote.status:d.id?'Editează schița':'Creează un șablon'}</h3>
          <div className="wt-actions"><button title="Duplică" aria-label="Duplică" className="wt-tool" disabled={busy||!d.body&&!auth} onClick={duplicate}><Copy size={16}/></button>
          {d.id&&<button title="Șterge schița" aria-label="Șterge schița" className="wt-tool" disabled={busy} onClick={()=>{if(window.confirm('Ștergi doar schița locală?'))void act(async()=>{await call('deleteTemplateDraft',d);list(old=>old.filter(x=>x.id!==d.id));edit(initialDesign());setUrl('');change(false);});}}><Trash2 size={16}/></button>}</div>
        </div>
        {remote?.issue&&<p role="alert">{remote.issue}</p>}
        {readOnly&&<p>Acest șablon poate fi consultat. Folosește „Duplică” pentru a crea o variantă proprie.{!remote?.design?' Se poate copia doar textul.':''}</p>}
        <fieldset disabled={busy||readOnly}>
          <div className="wt-meta"><label>Nume intern<input maxLength={512} disabled={!!d.providerId} value={d.name} onChange={e=>update({name:e.target.value.toLowerCase().replace(/\s/g,'_')})} placeholder="ex. invitatie_colaborare"/></label>
          <label>Categorie<select value={d.category} disabled={!!d.providerId} onChange={e=>update({category:e.target.value as Design['category'],ttl:null,...(e.target.value==='authentication'?{code}:{} )})}>
            <option value="marketing">Marketing</option><option value="utility">Utilitar</option><option value="authentication">Autentificare</option></select></label>
          <label>Limba<input list="wt-lang" maxLength={8} disabled={!!d.providerId} value={d.language} onChange={e=>update({language:e.target.value})}/><datalist id="wt-lang">{['ro','en','en_US','de','it','fr','hu','es'].map(v=><option key={v}>{v}</option>)}</datalist></label></div>
          {auth?<div className="wt-block">
            <h4>Cod de autentificare</h4>
            <label>Buton<select value={code.button} onChange={e=>adjustCode({button:e.target.value as 'copy'|'autofill'})}><option value="copy">Copiază codul</option><option value="autofill">Completare Android</option></select></label>
            <label>Text buton<input maxLength={25} value={code.button_text} onChange={e=>adjustCode({button_text:e.target.value})}/></label>
            <label>Expiră în minute<input type="number" min={1} max={90} value={code.expiry_minutes||''} onChange={e=>adjustCode({expiry_minutes:Number(e.target.value)||null})}/></label>
            <label><input type="checkbox" checked={code.security_note} onChange={e=>adjustCode({security_note:e.target.checked})}/> Mesaj de siguranță</label>
            {code.button==='autofill'&&<><label>Pachet Android<input value={code.package_name||''} onChange={e=>adjustCode({package_name:e.target.value})}/></label><label>Semnătura aplicației<input maxLength={11} value={code.signature_hash||''} onChange={e=>adjustCode({signature_hash:e.target.value})}/></label></>}
          </div>:<>
          <div className="wt-block">
            <h4>Antet <small>Opțional</small></h4>
            <div className="wt-types">{([['none','Fără',X],['text','Text',Type],['image','Poză',ImageIcon],['document','Document',FileText],['video','Video',Video]] as const).map(([v,label,Icon])=>
             <button key={v} aria-pressed={(h?.type||'none')===v} onClick={()=>{if(h?.type!==v){update({header:v==='none'?null:{type:v}});setUrl('');}}}><Icon size={16}/>{label}</button>)}</div>
            {h?.type==='text'?<input aria-label="Textul antetului" placeholder="Titlul mesajului" maxLength={60} value={h.text||''} onChange={e=>update({header:{type:'text',text:e.target.value}})}/>:h&&<>
              <label className="wt-upload"><Upload size={19}/>{h.filename||'Încarcă în WhatChimp'}<small>{h.type==='image'?'JPG sau PNG · 5 MB':h.type==='video'?'MP4 · 15 MB':'PDF · 15 MB'}</small>
              <input aria-label="Încarcă în WhatChimp" type="file" disabled={!modern} accept={h.type==='image'?'image/jpeg,image/png':h.type==='video'?'video/mp4':'application/pdf'} onChange={e=>{
                const f=e.target.files?.[0];e.target.value='';if(!f)return;
                if(f.size>(h.type==='image'?5:15)*1024*1024||!(h.type==='image'?['image/jpeg','image/png']:h.type==='video'?['video/mp4']:['application/pdf']).includes(f.type)){warn('Verifică tipul și mărimea fișierului.');return;}
                if(window.confirm('Încarci fișierul în WhatChimp? Acest fișier va însoți fiecare mesaj trimis cu șablonul. Nu include date private.'))void act(()=>upload(f));
              }}/></label>
              <small>Același fișier va însoți fiecare mesaj. Folosește doar materiale destinate tuturor destinatarilor.</small>
            </>}
          </div>
          <div className="wt-block"><label><span className="wp-line">Mesaj <small>{d.body.length} / 1024</small></span>
            <textarea maxLength={1024} rows={6} placeholder="Scrie mesajul pentru proprietar…" value={d.body} onChange={e=>update({body:e.target.value})}/></label>
            <div className="wt-actions"><button className="wt-link" onClick={()=>update({body:(d.body+' {{zona}}').trimStart().slice(0,1024)})}><Plus size={14}/>Variabilă</button>
            {invitationReady&&<small className="wt-good">Compatibil cu invitația Jarvis</small>}</div>
            <label>Subsol <input placeholder="Opțional · maximum 60 de caractere" maxLength={60} value={d.footer} onChange={e=>update({footer:e.target.value})}/></label>
          </div>
          <div className="wt-block">
            <h4>Butoane <small>{d.buttons.length} / 10</small></h4>
            {d.buttons.map((b,i)=><div className="wt-button-row" key={i}>
              <div className="wp-line"><b>{i+1} · {buttonLabels[b.type]}</b><div className="wt-actions">
                {i>0&&<button className="wt-tool" aria-label="Mută mai sus" onClick={()=>{const a=[...d.buttons];[a[i-1],a[i]]=[a[i],a[i-1]];update({buttons:a});}}><ArrowUp size={15}/></button>}
                <button className="wt-tool" aria-label="Elimină butonul" onClick={()=>update({buttons:d.buttons.filter((_,n)=>n!==i)})}><X size={15}/></button></div></div>
              {['quick_reply','call','url'].includes(b.type)&&<input aria-label={'Text buton '+(i+1)} value={b.text||''} placeholder="Textul butonului" maxLength={25} onChange={e=>buttonPatch(i,{text:e.target.value})}/>}
              {b.type==='call'&&<input aria-label="Număr de apel" type="tel" placeholder="+40…" maxLength={20} value={b.phone||''} onChange={e=>buttonPatch(i,{phone:e.target.value})}/>}
              {b.type==='url'&&<><input aria-label="Adresa paginii" maxLength={2000} type="url" placeholder="https://" value={b.url||''} onChange={e=>buttonPatch(i,{url:e.target.value})}/>
                <label><input type="checkbox" checked={!!b.dynamic} onChange={e=>buttonPatch(i,{dynamic:e.target.checked})}/> Sufix dinamic la trimitere</label></>}
            </div>)}
            <div className="wt-actions">{(Object.keys(buttonLabels) as ButtonKind[]).map(k=><button key={k} className="wt-add"
              disabled={d.buttons.length>=10||k!=='quick_reply'&&d.buttons.filter(b=>b.type===k).length>=(k==='url'?2:1)}
              onClick={()=>update({buttons:[...d.buttons,{type:k}]})}><Plus size={14}/>{buttonLabels[k]}</button>)}</div>
          </div>
          {!!sampleKeys(d).length&&<div className="wt-block"><h4>Exemple pentru aprobare</h4>
            {sampleKeys(d).map(k=><label key={k}>{k}<input maxLength={500} value={d.examples[k]||''} onChange={e=>update({examples:{...d.examples,[k]:e.target.value}})}/></label>)}
          </div>}
          </>}
          {d.category!=='marketing'&&<label>Valabilitatea livrării în secunde<input type="number" min={30} max={auth?900:43200} placeholder="Standard Meta" value={d.ttl||''} onChange={e=>update({ttl:Number(e.target.value)||null})}/></label>}
          <div className="wt-actions"><button className="wa-btn" disabled={!d.name&&!d.body&&!h} onClick={()=>void act(save)}><Save size={16}/>Salvează schița</button>
            <button className="wa-btn" disabled={blocked} onClick={()=>void act(()=>send(true))}>Verifică în WhatChimp</button>
            <button className="wa-btn wa-primary" disabled={blocked} onClick={()=>void act(()=>send(false))}><Send size={15}/>{d.providerId?'Retrimite la aprobare':'Trimite la aprobare'}</button></div>
          {!readOnly&&<small>{!modern?'Conectează un canal WhatChimp pentru aprobare.':match&&!d.providerId?'Numele este utilizat în această limbă.':issue||'Aprobarea Meta este separată de expedierea către proprietari.'}</small>}
        </fieldset>
        {error&&<p role="alert">{error}</p>}{(busy||note)&&<p role="status">{busy?'Se procesează…':note}</p>}
      </section>
      <div className="wt-preview">
        <div className="wt-phone">
          <div className="wt-contact"><span><House size={22}/></span><div><strong>{agency||'Agenție'}</strong><small>Previzualizare WhatsApp</small></div></div>
          <div className="wt-wall"><div className="wt-bubble">
            {auth?<><p>123456 este codul dvs. de verificare.{code.security_note?' Nu comunicați acest cod altor persoane.':''}</p><small>Exemplu · formularea finală aparține Meta</small></>:<>
              {h?.type==='text'?<strong>{h.text}</strong>:h&&<div className="wt-file">{url&&h.type==='image'?<img src={url} alt="Fotografia din antet"/>:url&&h.type==='video'?<video controls src={url}/>:<>{h.type==='image'?<ImageIcon size={28}/>:h.type==='video'?<Video size={28}/>:<FileText size={28}/>}{fileError?'Previzualizare indisponibilă':h.filename||'Fișier în antet'}</>}</div>}
              <p>{sample(d.body)||'Mesajul tău va apărea aici, pe măsură ce îl scrii.'}</p>
              {d.footer&&<small>{d.footer}</small>}
            </>}
            <time>10:24 <CheckCheck size={15}/></time>
            {auth?<div className="wt-response">{code.button_text}</div>:d.buttons.map((b,i)=><div key={i} className="wt-response">
              {b.type==='call'?<Phone size={15}/>:b.type==='url'?<ExternalLink size={15}/>:b.type==='copy_code'?<Copy size={15}/>:<Reply size={15}/>}{b.text||buttonLabels[b.type]}</div>)}
          </div></div>
        </div>
        <div className="wt-agent"><h4><Sparkles size={16}/> Agentul 2</h4>{children}</div>
      </div>
    </div>
  </section>;
}

function AccountPanel({templatesOnly,data,s,run,update,version,saved,all,reload}:{templatesOnly:boolean;data:Data;s:Settings;run:Run;update:(patch:Partial<Settings>)=>void;version:string;saved:(v:string)=>void;all:Template[];reload:()=>void}){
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
  const invitationChoices=all.filter(t=>t.status==='APPROVED'&&t.language==='ro'&&t.category==='MARKETING'&&t.sendable&&!t.bodyParameterCount&&t.name!==testTemplateName&&asksCollaboration(t.components.find(c=>c.type==='BODY')?.text||''));
  const settings={...s,currency,monthly:Number(monthly)};
  const expired=!a.until||Date.parse(a.until)<=Date.now();
  const near=!!a.until&&Date.parse(a.until)-Date.now()<=7*86400000;
  return <section className="space-y-4">
    <div hidden={templatesOnly} className={panel+' space-y-4'}>
      <div className="flex items-center gap-3"><Link2 className="text-teal-600"/><h2 className="text-lg font-semibold">Conexiune WhatChimp</h2></div>
      <p className={muted}>{data.deliveryAllowed?'Expediere autorizată pentru sesiunea curentă':'Expedieri blocate pe server'}</p>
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
    </div>
    <div hidden={templatesOnly} className={panel+' space-y-5'}>
      <div className="flex items-center gap-3"><Wallet className="text-teal-600"/><h2 className="text-lg font-semibold">Agenție și buget</h2></div>
      <div className={grid}>
        <Label title="Numele agenției"><input required maxLength={80} className={style} value={s.agencyName} onChange={e=>update({agencyName:e.target.value})}/></Label>
        <Label title="Moneda contului"><select value={currency} className={style} onChange={e=>setCurrency(e.target.value)}>{['EUR','USD','RON'].map(c=><option key={c}>{c}</option>)}</select></Label>
        <Label title="Plafon lunar WhatChimp (€)"><input className={style} type="number" step="0.01" min={0} max={150} value={monthly} onChange={e=>setMonthly(e.target.value)}/></Label>
        <Label title="Comision aprobat"><input className={style} value={s.approvedFee} onChange={e=>update({approvedFee:e.target.value})}/></Label>
      </div>
      <div className="rounded-xl bg-teal-500/[.07] p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{a.used.toFixed(2)} € consumați și rezervați</strong><span>{a.configured?'Plafon salvat · '+a.monthly+' €':'Salvează plafonul pentru a-l aplica'}</span></div>
        <progress aria-label="Buget utilizat" className="my-3 block h-2 w-full accent-teal-600" max={a.monthly||1} value={a.used}/>
        <p>Maximum 150 € pe agenție pentru mesajele WhatChimp din ImoDeus. Se reînnoiește lunar, la ora Bucureștiului. Abonamentul, taxele și mesajele din alte aplicații se facturează separat. Consumul OpenAI apare în Rapoarte.</p></div>
      {currency!=='EUR'&&<p role="alert">Bugetul este în EUR. Trimiterea rămâne blocată pentru o altă monedă.</p>}
      <div className="flex flex-wrap gap-4"><Check title="Încărcare privată a RLV" value={s.uploads} onChange={uploads=>update({uploads,vision:uploads})}/>
        {s.uploads&&<Check title="Verificare automată prin OCR" value={s.vision} onChange={vision=>update({vision})}/>}</div>
    </div>
    <div hidden={!templatesOnly}>
      <TemplateStudio key={data.uid} sender={sender} all={all} reload={reload} agency={s.agencyName}>
      <Label title="Invitație aprobată"><select className={style} value={s.template} onChange={e=>{const t=invitationChoices.find(t=>t.name===e.target.value);update({template:e.target.value,language:t?.language||'ro',variables:[]});}}>
        <option value="">Alege după aprobare</option>{invitationChoices.map(t=><option value={t.name} key={t.name+t.language}>{t.name} · {t.language}</option>)}
      </select></Label>
        <p>Alege un șablon de marketing în română care cere acordul de colaborare, fără variabile.</p>
              <button className={primary} disabled={!monthly||Number(monthly)>150||Number(monthly)<0||!s.paused} onClick={async()=>{const r=await run('account',{profile:settings,version});if(r)saved(r.version);}}>Salvează invitația</button>
        {!s.paused&&<span className={muted}>Oprește automatizările pentru a salva modificările.</span>}
      </TemplateStudio>
    </div>
    <div hidden={templatesOnly} className="flex flex-wrap items-center gap-3">
      <button className={primary} disabled={!monthly||Number(monthly)>150||Number(monthly)<0||!s.paused} onClick={async()=>{const r=await run('account',{profile:settings,version});if(r)saved(r.version);}}>{templatesOnly?'Salvează invitația':'Salvează contul și plafonul'}</button>
    {!s.paused&&<span className={muted}>Oprește automatizările pentru a salva modificările.</span>}</div>
  </section>;
}

function Configuration({data,run,area,selectArea,busy}:{data:Data;run:Run;area:string;selectArea:(key:string)=>void;busy:boolean}) {
  const api=useCommunications();
  const [s,set]=useState({...data.settings,connectionId:data.settings.connectionId||data.whatChimp?.connectionId||''});
  const [version,setVersion]=useState(data.version);
  const [reminderTemplates,setReminderTemplates]=useState<Template[]>([]);
  const [phase,choosePhase]=useState('invite'),[attachment,setAttachment]=useState(false);
  const [templates,setTemplates]=useState<Template[]>([]);
  const [warning,warn]=useState('');
  const [all,setAll]=useState<Template[]>([]);
  const [epoch,bump]=useState(0);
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
  const links=[['account','Cont și buget',Link2],...(data.manager?[['templates','Șabloane',LayoutTemplate]] as const:[]),
     ['draft','Contract PDF',FileText],...(data.admin?[['selection','Agentul 1',Users],['outreach','Agentul 2',Send],['jarvis','Jarvis',Sparkles]] as const:[]),
     ...(data.manager?[['test','Test izolat',FlaskConical]] as const:[])] as const;
  if(data.whatChimp?.mode==='test')return <Pilot data={data} run={run} s={s} templates={templates} update={update}/>;
  return <div className="wp-setup">
    <nav aria-label="Setări prospectare" className="wp-tabs">
      {links.map(([key,title,Icon])=><button type="button" key={key} aria-current={area===key?'page':undefined} onClick={()=>selectArea(key)}><Icon size={17}/>{title}</button>)}
    </nav>
    <div className="min-w-0 space-y-4">
      {area==='account'&&<PhoneAccess/>}
      <div hidden={area!=='draft'}><DraftInstructions data={data} run={run}/></div>
    <div hidden={area!=='account'&&area!=='templates'}>{data.manager?<AccountPanel templatesOnly={area==='templates'} data={data} run={run} s={s} update={update} all={all} reload={()=>bump(n=>n+1)} version={version} saved={setVersion}/>:<p className={panel}>Conexiunea agenției este administrată de alt coleg. Poți configura draftul și limita personală.</p>}</div>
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
    <div hidden={area!=='jarvis'} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"><div><h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles size={20} className="text-violet-500"/>Jarvis · Conversații</h2><p className={muted}>Sol scrie mesajul, iar Terra verifică textul final înainte de expediere.</p></div><ModelPair/></div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <section className={panel}>
        <h3 className="text-base font-semibold">Instrucțiunile agenției</h3>
      <div className={'mt-4 grid gap-3'}>{select('mode','Mod de răspuns',{off:'Oprit',assisted:'Cu aprobarea agentului',automatic:'Automat · colaborare, adresă, condiții și RLV'})}
        {input('delay','Așteptare minimă în secunde','number',15,30)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">{input('approvedFee','Comision aprobat pentru vânzări (opțional)')}
          {!s.approvedFee&&<button type="button" className={btn} onClick={()=>update({approvedFee:'2%'})}>Aplică 2% pentru această agenție</button>}
        </div>
        <p className={muted}>Jarvis comunică valoarea la cerere și împreună cu draftul. Introdu comisionul în %, EUR sau RON. Poți adăuga „+ TVA” sau „TVA inclus”. Dacă lași câmpul liber, agentul va răspunde la întrebările despre valoarea exactă.</p>
        {(Object.entries({personality:'Comportament',knowledge:'Informații aprobate',faq:'Întrebări și răspunsuri',objections:'Obiecții',examples:'Corecturi aprobate'}) as [keyof Settings,string][]).map(([key,title])=>
        <Label key={key} title={title}><textarea className={style} rows={3} value={String(s[key])} onChange={e=>update({[key]:e.target.value})}/></Label>)}
        </div>
      </section>
      <section className={panel+' order-first xl:sticky xl:top-24 xl:order-last'}>
        <h3 className="flex items-center gap-2 font-semibold"><FlaskConical size={18} className="text-teal-600"/>Simulator de conversații</h3>
        <p className={muted+' mt-2'}>Folosește date fictive. Simularea consumă credit OpenAI și nu trimite mesaje pe WhatsApp.</p>
        <fieldset disabled={busy} className="min-w-0">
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
        <div className="mt-3"><Label title="Mesajul proprietarului"><textarea className={style} rows={4} value={example} placeholder="De exemplu, cât mă costă dacă vând singur?" onChange={e=>{change(e.target.value);respond('');}}/></Label></div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Label title="Etapa conversației"><select className={style} value={phase} onChange={e=>{choosePhase(e.target.value);respond('');}}>
          <option value="invite">După invitație</option><option value="address">Așteptăm adresa</option><option value="conditions">Așteptăm acordul pentru condiții</option><option value="plan">Așteptăm RLV-ul</option>
        </select></Label><Check title="Cu fișier primit" value={attachment} onChange={v=>{setAttachment(v);respond('');}}/>
        <button className={primary} disabled={!example.trim()} onClick={async()=>{
          const previous=phase==='plan'?requestRLV:phase==='conditions'?contractText({previous:'',approvedFee:s.approvedFee}):phase==='address'?addressQuestion:template?.components.find(c=>c.type==='BODY')?.text||invitation;
          const r=await run('analyze',{settings:s,text:example,property,stage:phase,attachment,previous});
          respond(r?(r.ai?.verdict==='OK'?'Verificat de Terra':r.transfer?'De verificat de agent':r.closed?'Conversație închisă':'Fără expediere')+' · '+r.intent+'\n'+(r.reply||r.ai?.reason||'Fără răspuns automat')+(r.costUSD?'\n\nCost estimat · '+r.costUSD.toFixed(5)+' USD':''):'');
        }}>{busy?'Se verifică…':'Simulează fără expediere'}</button></div>
        </fieldset>
        {answer&&<div className="mt-3 space-y-3 rounded-xl bg-[#eee8df] p-4 text-sm text-slate-900">
          <div className="w-fit max-w-[88%] whitespace-pre-wrap rounded-xl rounded-tl-none bg-white p-3 shadow-sm">{example}</div>
          <div className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-xl rounded-tr-none bg-[#d9fdd3] p-3 shadow-sm">{answer}</div>
        </div>}
      </section></div>
    </div>
    <div className={['selection','outreach','jarvis'].includes(area)?'flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-md':'hidden'}>
      <button className={primary} onClick={async()=>{const result=await run('save',{settings:s,version});if(result)setVersion(result.version);}}>Salvează setările</button>
      <p className={muted}>Salvarea păstrează starea curentă a automatizărilor.</p>
    </div>
    </>}
    </div>
  </div>;
}



const phoneLabels:Record<string,string>={manual_empty:'Fără telefon',source_review:'Verifică sursa',missing_link:'Lipsește linkul',awaiting_connection:'Conectare necesară',local_login:'Autentificare necesară',local_attention:'Confirmare pe portal',local_challenge:'Verificare manuală',local_busy:'Profil deschis',local_missing:'Telefon neafișat',local_ambiguous:'Verifică numerele',local_mismatch:'Verifică anunțul',local_unavailable:'Anunț indisponibil',local_temporary:'Portal indisponibil',local_processing:'Verificare locală',unavailable:'Telefon indisponibil',failed:'Verificare nereușită',retrying:'Reîncercare programată'};
const rowStatus=(r:Row)=>r.decision==='collaborates'&&r.directCallAt&&!r.taken?'Colaborează':r.phone&&r.phoneManual&&r.state==='selected'&&!r.paused&&!r.excluded&&!r.closed&&!r.directCallAt?'Telefon completat':!r.taken&&!r.phone&&!r.acceptedAt&&!r.directCallAt&&!r.excluded&&!r.closed&&!r.paused&&phoneLabels[r.phoneStatus||'']?phoneLabels[r.phoneStatus!]:r.taken?'Preluat':r.decision==='does_not_collaborate'?'Nu colaborează':r.decision==='collaborates'&&r.paused?'Colaborează':r.excluded?'Exclus':r.paused?'Suspendat':r.human?'De preluat':r.closed?'Închis':r.rlv?rlvLabels[r.rlv]:r.termsAcceptedAt?'Condiții acceptate':r.contractSentAt?'Așteaptă acordul':r.addressComplete?'Adresă primită':r.decision==='collaborates'?'Așteaptă adresa':states[r.state]||r.state;
const inboxLink=(r:Row)=>'/inbox?conversationId='+encodeURIComponent(r.conversationId||'');
const contactDate=(r:Row)=>r.directCallAt||r.acceptedAt;
function Facts({r,extended=false}:{r:Row;extended?:boolean}){
  const rooms=String(Number(String(r.rooms||'').match(/\d+/)?.[0])||(/garsonier/i.test(r.title)?1:0));
  const area=r.area?.replace(/\s*(mp|m2|m²)\s*$/i,'');
  const facts=[
    [DoorOpen,rooms==='0'?'—':rooms,rooms==='1'?'Cameră':'Camere'],
    [Maximize2,area?area+' m²':'—','Suprafață'],
    [CalendarDays,r.year||'—','Construcție'],
    ...(r.floor?[[Building2,r.floor,'Etaj']]:[]),
    ...(extended&&r.bathrooms?[[Bath,r.bathrooms,'Băi']]:[]),
    ...(extended&&r.layout?[[Layers3,r.layout,'Compartimentare']]:[])
  ] as [typeof House,string,string][];
  return <div className="pd-facts">{facts.map(([Icon,value,label])=><div key={label}><Icon size={16}/><div><strong>{value}</strong><small>{label}</small></div></div>)}</div>;
}
function PropertyPhoto({r}:{r:Row}){
  const [failed,setFailed]=useState(false);
  return <div className="wp-photo">
    {!failed&&r.image?.startsWith('https://')?<img src={r.image} loading="lazy" alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<Building2 size={40} strokeWidth={1.4}/>}
    <span>{r.portalLabel||r.source||'Anunț'}</span>
    <div className="pd-photo-bottom"><strong>{r.price||'Preț la cerere'}</strong>{r.transactionType==='rent'?<b>Închiriere</b>:r.transactionType==='sale'?<b>Vânzare</b>:null}</div>
  </div>;
}
function ContactInfo({r}:{r:Row}){
  return r.phone&&/^\+?[0-9 ]{9,16}$/.test(r.phone)?<a className="wp-contact" data-phone="true" href={'tel:'+r.phone.replaceAll(' ','')}><Phone size={15}/>{r.phone}<ArrowUpRight size={14}/></a>:
    <div className="wp-contact" data-phone={!!r.phone}><Phone size={14}/>{r.phone||r.phoneInfo||'Telefon în așteptare'}</div>;
}
function PropertyCard({r,show,agent}:{r:Row;show:()=>void;agent:string}){
  const positive=r.taken||r.decision==='collaborates',caution=!positive&&(r.human||r.blocked||r.state==='failed'||r.state==='blocked'||r.decision==='does_not_collaborate');
  const who=r.directCallAgent||agent||'Neatribuit';
  const missing=!r.test&&r.addedToProspects&&!r.phone&&!contactDate(r)&&!r.taken&&!r.closed&&!r.excluded&&!r.human&&(!r.decision||r.decision==='pending');
  const initials=who.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
  return <article className="wp-card pc" data-tone={positive?'won':caution?'stop':missing?'wait':'live'}>
    <button className="wp-cover" type="button" onClick={show} aria-label={'Deschide fișa · '+r.title}><PropertyPhoto r={r}/></button>
    <div className="wp-body">
      <div className="wp-line"><span className={'wp-state '+(caution?'attention':positive?'positive':'')}>{r.phoneStatus==='missing_link'&&!contactDate(r)?'Lipsește linkul':rowStatus(r)}</span>
      {r.directCallAt?<span className="pd-call"><Phone size={13}/> Apel direct</span>:r.acceptedAt?<span className="wp-score"><MessageCircle size={15}/>WhatsApp</span>:r.manual?<span className="wp-score"><UserRoundCheck size={15}/>Manual</span>:<span className="wp-score"><Activity size={14}/>{r.score}/100</span>}</div>
      <button type="button" onClick={show} className="wp-title">{r.title||'Proprietate fără titlu'}</button>
      <p className="wp-location"><MapPin size={14}/>{[...new Set([r.location,r.city].filter(Boolean))].join(' · ')||'Zonă neprecizată'}</p>
      <Facts r={r}/>
      <div className="pc-meta"><div className="pc-agent"><b aria-hidden="true">{initials}</b><div><strong>{who}</strong><time>{format(contactDate(r)||r.addedAt)}</time></div></div>
        {r.phone?<button className="pc-number" type="button" onClick={show}><Phone size={14}/>{/^\+?[\d ]{9,16}$/.test(r.phone)?'0'+r.phone.replace(/\D/g,'').slice(-9,-8)+'•• ••• '+r.phone.slice(-3):'Vezi telefonul'}</button>:
        missing?<button className="pc-add" type="button" onClick={show}><Phone size={14}/>Completează <Plus size={14}/></button>:<span className="wp-score">Fără telefon</span>}</div>
      {r.acceptedAt&&<div className="wp-progress" aria-label="Etapele prospectării">
        {([['Acord',positive],['Adresă',r.addressComplete],['Contract',r.contractSentAt],['Condiții',r.termsAcceptedAt],['RLV',r.rlv==='complete']] as const).map(([label,done])=>
          <span key={label} data-done={!!done}>{done&&<Tick size={12}/>} {label}</span>)}</div>}
    </div>
    <footer><button className="wa-btn wa-primary" onClick={show}>Vezi fișa <ChevronRight size={15}/></button>
      {r.conversationId?<Link className="wa-btn" href={inboxLink(r)}><Inbox size={15}/> Inbox <ArrowUpRight size={14}/></Link>:
        /^https:\/\//.test(r.originalLink||r.link)?<a href={r.originalLink||r.link} target="_blank" rel="noreferrer" className="pd-source">Anunț <ExternalLink size={14}/></a>:null}</footer>
  </article>;
}
type FullDetail={facts:Partial<Row>;images:string[];description:string;details:{label:string;value:string}[];notice:string};
function Gallery({r}:{r:Row}){
  const api=useCommunications();
  const [detail,loaded]=useState<FullDetail>(),[index,select]=useState(0),[expanded,expand]=useState(false);
  const [retry,reload]=useState(0),[error,fail]=useState(false);
  useEffect(()=>{
    let current=true;
    fail(false);
    api('prospecting?property='+encodeURIComponent(r.id)).then(d=>{if(current&&Array.isArray(d.images))loaded(d);else if(current)fail(true);}).catch(()=>{if(current)fail(true);});
    return ()=>{current=false;};
  },[api,r.id,retry]);
  const images=detail?.images?.length?detail.images:r.image?.startsWith('https://')?[r.image]:[];
  const move=(d:number)=>select(n=>(n+d+images.length)%images.length);
  const type=({house:'Casă',apartment:'Apartament',commercial:'Spațiu comercial',land:'Teren'} as Record<string,string>)[r.propertyType||''];
  return <div className="pd-detail">
    {images.length>0&&<div className={'pd-gallery'+(expanded?' pd-large':'')} tabIndex={0} onKeyDown={e=>{
      if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1);if(e.key==='Escape'&&expanded){e.preventDefault();expand(false);}
    }}>
      <button className="pd-main" aria-label={expanded?'Micșorează imaginea':'Mărește imaginea'} onClick={()=>expand(!expanded)}><img referrerPolicy="no-referrer" src={images[index]} alt={'Fotografia '+(index+1)+' · '+r.title}/></button>
      <span>{index+1} / {images.length}</span>
      <button aria-label={expanded?'Închide galeria':'Extinde galeria'} className="pd-full" onClick={()=>expand(!expanded)}>{expanded?<X/>:<Maximize2 size={18}/>}</button>
      {images.length>1&&<><button aria-label="Fotografia anterioară" className="pd-prev" onClick={()=>move(-1)}><ArrowLeft/></button><button aria-label="Fotografia următoare" className="pd-next" onClick={()=>move(1)}><ArrowRight/></button></>}
    </div>}
    {images.length>1&&<div className="pd-thumbs">{images.map((src,i)=><button key={src} aria-label={'Fotografia '+(i+1)} aria-pressed={i===index} onClick={()=>select(i)}><img referrerPolicy="no-referrer" loading="lazy" alt="" src={src}/></button>)}</div>}
    <div className="pd-headline"><div><small>{[r.portalLabel||r.source,type,r.transactionType==='rent'?'Închiriere':r.transactionType==='sale'?'Vânzare':''].filter(Boolean).join(' · ')}</small>
      <h3>{r.title}</h3><span>{[r.location,r.city].filter(Boolean).join(' · ')}</span></div><strong>{r.price||'Preț la cerere'}</strong></div>
    <Facts r={{...r,...detail?.facts}} extended/>
    <div className="pd-links"><ContactInfo r={r}/>{[r.link,r.originalLink].map((link,i)=>link?.startsWith('https://')?<a className="pd-source" key={i} href={link} rel="noreferrer" target="_blank">{i?'Oferta originală':'Vezi anunțul'} <ExternalLink size={14}/></a>:null)}</div>
    {r.directCallAt&&<div className="pd-call"><Phone size={16}/> Contactat direct prin apel · {r.directCallAgent} · {format(r.directCallAt)}</div>}
    {!detail&&!error&&<p role="status">Se încarcă galeria și descrierea…</p>}
    {(error||detail?.notice)&&<div className="wa-alert">{detail?.notice||'Nu am putut încărca toate detaliile.'} <button className="underline" onClick={()=>reload(v=>v+1)}>Reîncearcă</button></div>}
    {detail&&<><h4>Descriere</h4><p className="pd-description">{detail.description||'Anunțul nu are o descriere disponibilă.'}</p>
      {!!detail.details.length&&<><h4>Caracteristici</h4><dl>{detail.details.map(({label,value},i)=><div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></>}</>}
  </div>;
}
function PropertySheet({r,run,data,close,refresh}:{r:Row;run:Run;data:Data;close:()=>void;refresh:()=>Promise<unknown>}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close();},[]);
  const [original,editLink]=useState('');
  const action=(name:string)=>run(name,{id:r.id});
  return <dialog ref={ref} aria-label="Fișa proprietății" className="wp-sheet" onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <div><header><span className="wa-eyebrow"><House size={16}/> FIȘA PROPRIETĂȚII</span><button aria-label="Închide fișa" className={iconButton} onClick={close}><X size={20}/></button></header>
    <div className="space-y-5 p-5 sm:p-7">
    {!r.test&&(r.uid===data.uid||data.admin)&&<ManualPhone row={r} refresh={refresh} edit={!!r.addedToProspects&&r.uid===data.uid&&!contactDate(r)&&!r.taken&&!r.human&&!r.closed&&!r.excluded&&(!r.decision||r.decision==='pending')}/>}
    <Gallery r={r}/>
    <div className="flex flex-wrap gap-4"><div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm">{data.agents.find(a=>a.id===r.uid)?.name || 'Agent indisponibil'} · {format(contactDate(r)||r.addedAt)} · {r.assignment}</p>
        {!r.directCallAt&&<p className={muted}>{r.consent?<><CheckCircle2 size={15} className="inline text-emerald-600"/> Acord de contactare · {r.consentSource}</>:'Fără acord confirmat'} · {r.matches} cereri compatibile</p>}
      </div>
      <div className="space-y-2 text-sm"><span className="inline-block rounded-full bg-muted px-3 py-1 font-medium">{rowStatus(r)}</span>
        {!r.manual&&<details><summary className="cursor-pointer">Scor {r.score}/100</summary>{Object.entries(r.reasons||{}).map(([k,v])=><div key={k}>{k} +{v}</div>)}</details>}
      </div>
    </div>
    {!r.phone&&!r.originalLink&&!contactDate(r)&&r.uid===data.uid&&['missing_link','source_review'].includes(r.phoneStatus||'')&&<div className="pd-local">
      <strong>Link direct · {r.portalLabel}</strong>
      <p>Conectează Imoradar24 din bara paginii sau deschide anunțul, autentifică-te și apasă „Vezi anunțul pe {r.portalLabel}”. Verifică proprietatea și lipește aici adresa finală din browser.</p>
      <input type="url" aria-label="Link direct al anunțului" className={style} value={original} placeholder="https://…" onChange={e=>editLink(e.target.value)}/>
      <button className={primary} disabled={!original.trim()} onClick={()=>{if(window.confirm('Confirmi că este aceeași proprietate și același proprietar?'))void run('originalLink',{mode:window.imodeusDesktop?.localPhone?'local':'manual',id:r.id,link:original});}}>Salvează și preia telefonul</button>
    </div>}
    {r.reason&&!r.phoneInfo&&<p className="text-sm text-amber-700 dark:text-amber-400">{r.reason}</p>}
    {r.acceptedAt&&<ol className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 text-xs sm:px-5">
      {([['Invitație',r.acceptedAt],['Colaborare',r.decision==='collaborates'],['Adresă',r.addressComplete],['Contract',r.contractSentAt],['Condiții',r.termsAcceptedAt],['RLV',r.rlv==='complete']] as const).map(([label,done],i)=>
      <li key={label} className={'inline-flex items-center gap-1.5 '+(done?'font-medium text-teal-700 dark:text-teal-300':'text-muted-foreground')}><span className={'grid size-5 place-items-center rounded-full text-[11px] '+(done?'bg-teal-600 text-white':'bg-muted')}>{done?<Tick size={12}/>:i+1}</span>{label}</li>)}</ol>}
    {r.ownerAddress&&<p className="text-sm"><strong>{r.addressComplete?'Adresă comunicată':'Adresă parțială'}</strong> · {displayAddress(r.ownerAddress)}</p>}
    {r.termsAcceptedAt&&<p className="text-sm">Condiții confirmate · {format(r.termsAcceptedAt)} · „{r.termsQuote}”</p>}
    {r.ownerAI?.verdict==='AGENT'&&<p className="wa-alert">{r.ownerAI.reason}</p>}
    {r.conversationId&&<Link className="wa-btn wa-primary" href={inboxLink(r)}><Inbox size={16}/>Deschide conversația în Inbox<ArrowUpRight size={15}/></Link>}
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

      {!r.excluded && !r.closed && (!r.directCallAt||r.acceptedAt) && <>
        {r.conversationId&&r.acceptedAt&&<button className={btn} onClick={()=>action(r.human?'resume':'takeover')}>{r.human?'Redă lui Jarvis':'Preia conversația'}</button>}
        <button className={btn} onClick={()=>action('suspend')}>{r.paused?'Reia':'Suspendă'}</button>
        <button className={btn} onClick={()=>action('check')}>Reverifică</button>
        <button className={btn} onClick={()=>{if(window.confirm('Excluzi definitiv această proprietate din automatizare?'))void action('exclude');}}>Exclude</button>
      </>}
    </div>

    {data.admin&&!r.test&&r.acceptedAt&&<Contract key={r.financeVersion || 'new'} r={r} run={run}/>}
    </div></div></dialog>;
}

export default function ProspectingWhatsApp() {
  const api=useCommunications();
  const {user}=useUser();
  const [data,set]=useState<Data>();
  const [area,navigate]=useState('added'),[selected,pick]=useState(''),[filters,expand]=useState(false),[limits,limitsOpen]=useState(false);
  const settings=!['added','contacted','reports'].includes(area);
  const open=(enabled:boolean)=>navigate(enabled?'account':'added');
  const [gridView,setGridView]=useState(true),[sort,sortBy]=useState('recent');
  const navigation=useRef<HTMLDivElement>(null);
  const focusApplied=useRef(false);
  const focusId=useRef('');
  const [error,warn]=useState('');
  const [feedback,notify]=useState('');
  const [busy,lock]=useState(false);
  const sent=area==='contacted';
  const [section,showSection]=useState('');
  const sections:Record<string,string>={active:'Conversații active',accepted:'Colaborări obținute',documents:'Documente în așteptare',ready:'Pregătite',attention:'Necesită intervenție',without:'Fără RLV',closed:'Închise'};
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
    if(!focusApplied.current)focusId.current=new URLSearchParams(window.location.search).get('listingId')||'';
    const result:Data=await api('prospecting'+(cursor?'?cursor='+encodeURIComponent(cursor):focusId.current?'?listingId='+encodeURIComponent(focusId.current):''));
    if(!focusApplied.current){
      focusApplied.current=true;
      const chosen=result.items.find(r=>r.id===focusId.current);
      if(chosen){navigate(contactDate(chosen)?'contacted':'added');pick(chosen.id);}
    }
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
      if(['prepareTest','closeTest','allowLive'].includes(action)){open(false);move(['']);showSection('');find('');filter('');assign('');status('');decide('');since('');}
      if(action==='connect'||action==='provisionHook'){
        await refresh().catch(()=>warn('Configurarea a fost salvată. Reîncarcă pagina pentru actualizare.'));
        return result;
      }
      const updated=await refresh();
      notify(action==='approve'?'Răspuns adăugat în coadă.':action==='check'?'Reverificare programată.':'Modificările au fost salvate.');
      return {...result,version:updated.version};
    } catch(e){if(action==='originalLink')window.alert(message(e));if(['discover','connect','provisionHook'].includes(action))throw e;warn(message(e));} finally{lock(false);}
  };
  if(!data)return <div className="p-6" role="status">{error || 'Se încarcă prospectarea WhatsApp…'}</div>;
  const s=data.settings;
  const rows=data.items.filter(r=>(!decision||(r.decision||'pending')===decision)&&(!source||(r.portalLabel||r.source)===source)&&(!agent||r.uid===agent)&&(!state||r.state===state)&&
    (!date||localTime(r.addedAt).date>=date)&&[r.title,r.location,r.phone,r.portalLabel||r.source].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const missingPhone=(r:Row)=>!!r.addedToProspects&&!contactDate(r)&&!r.phone&&!r.test&&!r.closed&&!r.taken&&!r.excluded&&!r.human&&(!r.decision||r.decision==='pending');
  const matchesSection=(r:Row,key:string)=>key==='missingPhone'?missingPhone(r):key==='calls'?!!r.directCallAt:key==='accepted'?r.decision==='collaborates':r.directCallAt&&!r.acceptedAt?key==='closed'&&(r.taken||r.decision==='does_not_collaborate'):stage(r)===key;
  const visible=rows.filter(r=>Boolean(contactDate(r))===sent&&(!section||matchesSection(r,section))).sort((a,b)=>sort==='score'?b.score-a.score:sort==='matches'?b.matches-a.matches:sort==='old'?a.addedAt-b.addedAt:sent?Date.parse(contactDate(b)!)-Date.parse(contactDate(a)!):b.addedAt-a.addedAt);
  const contacted=data.items.filter(r=>contactDate(r)),added=data.items.length-contacted.length;
  const accepted=contacted.filter(r=>r.decision==='collaborates').length;
  const connected=data.connections.find(c=>c.id===data.whatChimp?.connectionId&&c.provider==='whatchimp');
  const current=data.items.find(r=>r.id===selected);
  const filterCount=[source,agent,state,decision,date].filter(Boolean).length;
  const clear=()=>{showSection('');find('');filter('');assign('');status('');decide('');since('');pick('');};
  const go=(key:string)=>{
    navigate(key);warn('');notify('');limitsOpen(false);showSection('');pick('');
    if(navigation.current)navigation.current.scrollIntoView({block:'start'});
  };
  const tabs=[['added','Proprietăți adăugate',Layers3],['contacted','Proprietăți prospectate',Send],['account','Setări',Settings2],...(data.admin?[['reports','Rapoarte',ChartNoAxesCombined]] as const:[])] as const;
  const searchBar=<div className="flex items-center gap-2"><label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-muted/75 px-3 py-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-teal-500/60">
    <Search size={16}/><input aria-label="Caută în pagină" className="w-full min-w-0 bg-transparent text-sm text-foreground outline-none" placeholder="Proprietate, zonă sau telefon" value={search} onChange={e=>{find(e.target.value);pick('');}}/>
    </label><button aria-label="Filtre" aria-expanded={filters} className={iconButton+(filterCount||filters?' bg-teal-500/10 text-teal-700':'')} onClick={()=>expand(!filters)}><SlidersHorizontal size={17}/>{filterCount||''}</button></div>;
  const fields=<div className="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-3">
          <select className={style} aria-label="Portal" value={source} onChange={e=>{filter(e.target.value);pick('');}}><option value="">Toate portalurile</option>{Array.from(new Set(['OLX','Publi24','Imoradar24',...data.items.map(r=>r.portalLabel||r.source),source].filter(Boolean))).map(p=><option key={p}>{p}</option>)}</select>
          <select className={style} aria-label="Agent" value={agent} onChange={e=>{assign(e.target.value);pick('');}}><option value="">Toți agenții</option>{data.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <select className={style} aria-label="Decizie colaborare" value={decision} onChange={e=>{decide(e.target.value);pick('');}}><option value="">Toate deciziile</option>{Object.entries(decisions).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
          <select className={style} aria-label="Stare" value={state} onChange={e=>{status(e.target.value);pick('');}}><option value="">Toate stările</option>{Object.entries(states).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
          <input className={style} type="date" aria-label="Adăugate începând cu" value={date} onChange={e=>{since(e.target.value);pick('');}}/>
    <button className="text-sm font-medium text-teal-700 dark:text-teal-300" onClick={clear}>Șterge filtrele</button></div>;

  return <div className="wa-studio wp-studio">
    <header className="wa-hero">
      <div className="wa-hero-copy">
        <div className="wa-eyebrow"><MessageCircle size={16}/> {s.agencyName||'IMODEUS'} · PROPRIETARI</div>
        <h1>Prospectare <span>WhatsApp.</span></h1>
        <p>De la primul anunț la o colaborare.<br/>Urmărește fiecare proprietate, de la selecție la releveu.</p>
        <div className="wa-actions"><Link href="/inbox" className="wa-btn wa-primary"><Inbox size={17}/>Deschide Inbox <ArrowUpRight size={17}/></Link>
          {data.manager&&<button className="wa-btn" onClick={()=>go(data.whatChimp?.mode==='test'?'test':'templates')}><LayoutTemplate size={17}/>{data.whatChimp?.mode==='test'?'Test izolat':'Șabloane'}</button>}</div>
      </div>
      <div className="wa-hero-visual" aria-hidden="true">
        <div className="wa-composer-art wp-art">
          <Villa/>
          <div className="wp-caption"><span className="wa-art-avatar"><House size={21}/></span><div><strong>Proprietăți în lucru</strong><small>{added} {added===1?'adăugată':'adăugate'} · {contacted.length} {contacted.length===1?'prospectată':'prospectate'}</small></div></div>
        </div>
        <span className="wa-art-sticker">ACORD · CONTRACT · RELEVEU</span><span className="wa-send-art"><KeyRound size={36} strokeWidth={1.8}/></span>
      </div>
    </header>
    {(data.cursor||cursor)&&<p className="wp-muted pt-4 text-xs">Indicatorii, căutarea și filtrele se aplică proprietăților de pe pagina {pages.length}.</p>}
    <div className="wa-metrics">
      {([[Layers3,'Proprietăți adăugate',added,'Înainte de prima invitație','added'],[Building2,'Proprietăți prospectate',contacted.length,'WhatsApp și apeluri directe','contacted'],[Handshake,'Colaborări obținute',accepted,contacted.filter(r=>r.rlv==='complete').length+' cu releveu complet','accepted']] as const).map(([Icon,label,value,hint,key])=>
        <button key={key} className="wa-metric" onClick={()=>{clear();go(key==='accepted'?'contacted':key);if(key==='accepted')showSection('accepted');}}>
          <span className="wa-icon"><Icon size={22}/></span><div><span>{label}</span><strong>{value}</strong><small>{hint}</small></div><ArrowUpRight size={17}/></button>)}
    </div>
    <div ref={navigation} className="wa-navigation scroll-mt-24">
      <nav aria-label="Prospectare WhatsApp">{tabs.map(([key,title,Icon])=>
        <button key={key} aria-current={(settings?'account':area)===key?'page':undefined} onClick={()=>go(key)}><Icon size={17}/>{title}</button>)}</nav>
      <button className="wa-refresh" disabled={busy} onClick={()=>{warn('');void refresh().catch(e=>warn(message(e)));}}><RefreshCw size={15}/>Actualizează</button>
    </div>
    <div className="wp-status">
      <span><i data-ok={!!connected}/>{connected?'WhatChimp conectat':data.manager?'Conectare în așteptare':s.agencyName||'Contul agenției'}</span>
      <ImoradarConnect refresh={refresh} rows={data.items} uid={data.uid}/>
      <LocalPhones refresh={refresh} rows={data.items} uid={data.uid}/>
      {!data.deliveryAllowed&&<span className="wp-locked"><LockKeyhole size={13}/>Expedieri blocate</span>}
      <button aria-expanded={limits} onClick={()=>limitsOpen(!limits)}><Clock3 size={15}/>{data.used} / {s.hourly} proprietari pe oră · {s.paused?'În pauză':'Activ'} <SlidersHorizontal size={14}/></button>
        {(!s.paused||data.deliveryAllowed)&&<>
          {(data.admin||data.whatChimp?.uid===data.uid)&&<><button className={s.paused?primary:btn+' text-red-600'} disabled={busy||!data.configured||(s.paused&&data.whatChimp?.mode==='test'&&!data.deliveryAllowed)} onClick={()=>{
            if(!s.paused||window.confirm(data.whatChimp?.mode==='test'?'Pornești testul? Se pot trimite mesaje WhatsApp reale, cu cost, doar către +'+data.whatChimp.phone+'.':'Pornești automatizările salvate? Trimiterile active pot contacta proprietari reali.')) {
              open(false);void run('pause',{paused:!s.paused,version:data.version,testId:data.whatChimp?.id});
            }
          }}>{s.paused?<Play size={16}/>:<Pause size={16}/>}{s.paused?(data.whatChimp?.mode==='test'?'Pornește testul':'Pornește'):'Oprește automatizările'}</button></>}
        </>}
    </div>
    {limits&&<section className={panel+' space-y-4'}>
      <div className={grid}>{[['Proprietari noi · 60 min',data.used+' / '+s.hourly],['Proprietari noi astăzi',data.today+' / '+s.daily],['Locuri disponibile',data.available],['Buget utilizat',data.account.used.toFixed(2)+' / '+data.account.monthly+' €']].map(([label,v])=><div key={label} className="rounded-xl bg-muted/60 p-4"><p className={muted}>{label}</p><p className="pt-1 text-xl font-semibold">{v}</p></div>)}</div>
      <div className="flex flex-wrap items-end justify-between gap-3"><div className={muted}><p>Ai folosit {data.own} din {data.limit} locuri. Răspunsurile și documentele nu consumă locuri.</p>
      <p>{!data.available&&'Următorul loc la '+format(data.next)+' · '}Ultima procesare {format(data.lastRun)} · {data.backlog||0} proprietăți în lot · {data.lagSeconds||0} s întârziere</p></div>
      <form className="flex items-end gap-2" onSubmit={e=>{e.preventDefault();void run('limit',{limit:Number(new FormData(e.currentTarget).get('limit'))});}}>
        <Label title="Proprietari noi pe oră · limita mea"><input className={style} type="number" min={1} max={s.hourly} required name="limit" key={data.limit} defaultValue={data.limit}/></Label>
        <button className={btn} disabled={busy}>Salvează</button></form>
      </div></section>}
    {(error||feedback||data.error)&&<div role="status" className={'sticky top-2 z-10 rounded-lg border bg-background p-3 shadow '+(error||data.error?'text-red-600':'text-emerald-700')}>{error||data.error||feedback}</div>}
    {data.whatChimp?.mode==='test'?<div className="space-y-2 rounded-xl border border-amber-500 p-4 text-sm">
      {!data.deliveryAllowed&&<p role="status" className="font-semibold">Expedierile sunt blocate pe server. Testul poate fi pregătit și verificat fără a trimite mesaje.</p>}
      <strong>Test izolat WhatChimp {data.whatChimp.phone?'· +'+data.whatChimp.phone:''} · {s.paused?'în pauză':'activ'}</strong>
      <p>Trimiterile WhatsApp prin WhatChimp sunt reale și pot genera costuri. Jarvis folosește un PDF demonstrativ. Pentru oprire definitivă, pune testul în pauză și închide-l din Setări.</p>
      {data.testPreview&&<p className="whitespace-pre-line">{data.testPreview}</p>}
    </div>:null}
    {settings?<Configuration data={data} run={run} area={area} selectArea={go} busy={busy}/>:area==='reports'?<section className="space-y-4">
    <div className={panel+' grid gap-3 lg:grid-cols-2'}>{searchBar}{fields}</div>
        {data.admin&&<details open className={panel}>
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
            <div className={grid}>{Object.entries({'Selectate':report.selected,'În așteptare':report.pending,'Contactați pe WhatsApp':report.contacted,'Proprietăți cu apel direct':report.directCalls,'Livrate':report.delivered,'Citite':report.read,'Răspunsuri':report.replies,'Rată de răspuns':report.rate===null?'Indisponibilă':report.rate+'%','Interesați':report.interested,'Colaborări acceptate':report.accepted,'Nu colaborează':report.declined,'Decizie în așteptare':report.pendingDecision,'Drafturi acceptate':report.draftsSent,'Drafturi livrate':report.draftsDelivered,'Drafturi eșuate sau incerte':report.draftFailures,'Intervenții':report.escalations,'Reveniri':report.reminders,'RLV complete':report.rlvComplete,'RLV parțiale':report.rlvPartial}).map(([label,value])=><div key={label} className="rounded-lg bg-muted p-3">{label} <strong>{value}</strong></div>)}</div>
            <p>Cost decontat pentru invitații · {Object.entries(report.costs).map(([c,v])=>v.toFixed(4)+' '+c).join(', ')||'Nicio sumă decontată'}</p>
            <p>Cost estimat al analizelor Jarvis salvate · {report.aiCostUSD.toFixed(4)} USD</p>
            <FinancialResults result={report.financial}/>
          </div>}
        </details>}
    </section>:<div className={'wp-workspace '+(sent?'wp-contacted':'wp-added')}>
      <main>
        <div className="wa-section-heading wp-heading">
          <div className="wp-group"><span className="wp-heading-icon">{sent?<Send size={24}/>:<Layers3 size={24}/>}</span><div>
            <h2>{sent?'Proprietăți prospectate':'Proprietăți adăugate'} <span>{visible.length}</span></h2>
            <p>{sent?'Urmărește răspunsurile, contractele și releveele.':'Verifică datele de contact înainte de prima invitație.'}</p>
          </div></div>
          <div className="wp-group wp-actions">{sent?<button className="wa-btn" onClick={()=>go('added')}><Layers3 size={16}/>Vezi selecția</button>:<Link href="/owner-listings" className="wa-btn wa-primary"><Plus size={16}/>Adaugă din anunțuri</Link>}
          <div className="wp-switch">{([[true,LayoutGrid,'Grilă'],[false,List,'Listă']] as const).map(([v,Icon,label])=><button key={label} aria-label={label} aria-pressed={gridView===v} onClick={()=>setGridView(v)}><Icon size={17}/></button>)}</div>
          </div>
        </div>
        {!sent&&<div className="wp-scopes pc-scopes"><button aria-pressed={!section} onClick={()=>showSection('')}>Toate <b>{added}</b></button>
          <button aria-pressed={section==='missingPhone'} onClick={()=>showSection(section==='missingPhone'?'':'missingPhone')}><Phone size={14}/>Fără telefon <b>{data.items.filter(missingPhone).length}</b></button>
          {(data.cursor||pages.length>1)&&<small>Pe pagina curentă</small>}</div>}
        {sent&&<div className="wp-scopes">{([['','Toate'],['calls','Apel direct'],['accepted','Colaborează'],['documents','Așteaptă documente'],['ready','Pregătite'],['attention','Necesită atenție'],['closed','Închise']] as const).map(([k,label])=><button key={k} aria-pressed={section===k} onClick={()=>showSection(k)}>{label} <b>{k?contacted.filter(r=>matchesSection(r,k)).length:contacted.length}</b></button>)}</div>}
        <div className="wp-filters">
          <div className="wp-toolbar">
            {searchBar}
            {sent&&<select aria-label="Etapa prospectării" className={style} value={section} onChange={e=>showSection(e.target.value)}>
              <option value="">Toate etapele</option>{Object.entries(sections).map(([key,title])=><option key={key} value={key}>{title} · {contacted.filter(r=>matchesSection(r,key)).length}</option>)}</select>}
            <select className={style} aria-label="Sortare" value={sort} onChange={e=>sortBy(e.target.value)}>
              <option value="recent">Cele mai recente</option><option value="old">Cele mai vechi</option><option value="score">Scor descrescător</option><option value="matches">Cele mai multe potriviri</option>
            </select>
          </div>
          {filters&&fields}
          {!!(filterCount||search||section)&&<button className="wp-reset" onClick={clear}>{visible.length} rezultate · Elimină filtrele <X size={14}/></button>}
        </div>
        <div className={'wp-properties '+(gridView?'':'wp-list')}>
          {visible.map(r=><PropertyCard key={r.id} r={r} show={()=>pick(r.id)} agent={data.agents.find(a=>a.id===r.uid)?.name||'Neatribuit'}/>)}
        </div>
        {!visible.length&&<div className="wp-empty">
          <div className="wp-deck" aria-hidden="true"><div><Villa/><b/><i/></div><span>{sent?<CheckCheck size={28}/>:<Plus size={28}/>}</span></div>
          <div className="wp-empty-copy"><span className="wa-eyebrow">{filterCount||search||section?'REZULTATE':sent?'DUPĂ PRIMUL CONTACT':'SELECȚIA TA'}</span>
          <h3>{filterCount||search||section?'Nicio potrivire':sent?'Nicio proprietate prospectată încă':'Nu ai proprietăți adăugate încă'}</h3>
          <p>{filterCount||search||section?'Schimbă sau elimină filtrele pentru a vedea mai multe proprietăți.':sent?'Aici apar proprietățile contactate prin WhatsApp și cele pentru care ai înregistrat un apel direct.':'În Anunțuri proprietari, apasă „Prospectare WhatsApp”. Proprietatea apare aici și ImoDeus începe preluarea telefonului.'}</p>
          {filterCount||search||section?<button className="wa-btn" onClick={clear}>Resetează filtrele</button>:sent?<button className="wa-btn" onClick={()=>go('added')}>Vezi proprietățile adăugate <ArrowRight size={16}/></button>:<div className="wt-actions"><Link href="/owner-listings" className="wa-btn wa-primary">Deschide anunțurile <ArrowRight size={16}/></Link>{data.admin&&<button className="wa-btn" onClick={()=>go('selection')}><SlidersHorizontal size={16}/>Selecție automată</button>}</div>}
          </div>
        </div>}
        {(!!data.cursor||pages.length>1)&&<div className="wp-pager"><span>Pagina {pages.length} · {visible.length} din {data.items.length} {data.items.length===1?'proprietate':'proprietăți'}</span>
         <button aria-label="Pagina anterioară" disabled={pages.length===1} onClick={()=>move(pages.slice(0,-1))}><ArrowLeft size={16}/></button>
         <button aria-label="Pagina următoare" disabled={!data.cursor} onClick={()=>move([...pages,data.cursor!])}><ArrowRight size={16}/></button></div>}
      </main>
    </div>}
    {current&&<PropertySheet refresh={refresh} key={current.id} data={data} r={current} run={run} close={()=>pick('')}/>}
  </div>;
}
