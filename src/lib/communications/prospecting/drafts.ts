import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { adminStorage } from '@/firebase/admin';
import type { Actor } from '../model';
import { CommunicationError, nowIso } from '../server';
import { testDraftId } from './isolation';
import {temporaryDownload} from './document-access';
import { scanPlan } from './plan-scanner';
import { activeMember } from './routing';

export type Draft={id:string;name:string;uploadedBy:string;at:string};
const root=(db:Firestore,a:Actor)=>db.collection('whatsappProspecting').doc(a.agencyId);
function path(agencyId:string,id:string) {
  if(!/^[a-f0-9-]{36}$/.test(id)) throw new CommunicationError('Draft invalid.');
  return 'privateCommunications/'+agencyId+'/collaborationDrafts/'+id+'.pdf';
}

export async function activeDraft(db:Firestore,actor:Actor,tx?:Transaction):Promise<Draft|undefined> {
  const agency=root(db,actor),personal=agency.collection('agents').doc(actor.uid);
  const config=await (tx?tx.get(agency):agency.get());
  if(config.get('whatChimp.mode')==='test' && config.get('whatChimp.uid')===actor.uid)
    return {id:testDraftId,name:'Exemplu demonstrativ · fără valoare contractuală',at:config.get('updatedAt'),uploadedBy:actor.uid};
  const a=await (tx?tx.get(personal):personal.get());
  if(a.get('contractDraft')) return a.get('contractDraft');
  return config.get('contractDraft');
}

export async function setDraft(db:Firestore,actor:Actor,scope:string,file:File|null) {
  if(scope!=='personal' && (scope!=='agency'||actor.role!=='admin')) throw new CommunicationError('Acces refuzat.',403);
  const agency=root(db,actor);
  const target=scope==='agency'?agency:agency.collection('agents').doc(actor.uid);
  const id=randomUUID();
  let contractDraft:Draft|null=null;
  if(file) {
    if(!file.size || file.size>10*1024*1024) throw new CommunicationError('Alege un PDF de maximum 10 MB.');
    const bytes=Buffer.from(await file.arrayBuffer());
    if(bytes.subarray(0,5).toString()!=='%PDF-' || !bytes.subarray(-2048).includes('%%EOF'))
      throw new CommunicationError('Documentul nu este un PDF valid.');
    if(process.env.SALES_DOCUMENT_SCAN_URL || process.env.SALES_DOCUMENT_SCAN_TOKEN)await scanPlan(bytes,'application/pdf');
    else {
    const scanner=process.env.COMMUNICATIONS_SCAN_URL;
    if(!scanner?.startsWith('https://')) throw new CommunicationError('Configurează verificarea de siguranță a PDF-urilor în ImoDeus.',503);
    const response=await fetch(scanner,{method:'POST',redirect:'error',headers:{'Content-Type':'application/pdf',
      Authorization:'Bearer '+(process.env.COMMUNICATIONS_SCAN_TOKEN || '')},body:bytes,signal:AbortSignal.timeout(20000)});
    const verdict=response.ok ? await response.json() : null;
    if(verdict?.safe!==true || verdict.infected===true) throw new CommunicationError('PDF-ul nu a trecut verificarea de siguranță.');
    }
    await adminStorage.bucket().file(path(actor.agencyId,id)).save(bytes,{resumable:false,preconditionOpts:{ifGenerationMatch:0},
      metadata:{contentType:'application/pdf',contentDisposition:'attachment; filename="Contract-colaborare-draft.pdf"',cacheControl:'private, no-store'}});
    contractDraft={id,name:file.name.replace(/[^\p{L}\p{N}._ -]/gu,'_').slice(0,120),uploadedBy:actor.uid,at:nowIso()};
  }
  await db.runTransaction(async tx=>{
    const member=await tx.get(db.collection('users').doc(actor.uid));
    if(!activeMember(member.data(),actor.agencyId)||member.get('role')!==actor.role) throw new CommunicationError('Acces revocat.',403);
    tx.set(target,{contractDraft},{merge:true});
    tx.create(agency.collection('draftHistory').doc(id),{contractDraft,scope,uid:actor.uid,at:nowIso()});
  });
  return {saved:true};
}

export async function draftLink(agencyId:string,id:string) {
  if(id===testDraftId) {
    const origin=new URL(process.env.APP_BASE_URL || '');
    if(origin.protocol!=='https:')throw new CommunicationError('Configurează adresa HTTPS a aplicației.',503);
    return origin.origin+'/api/communications/whatchimp-demo/draft';
  }
  const file=adminStorage.bucket().file(path(agencyId,id));
  if(!(await file.exists())[0]) throw new CommunicationError('Draftul nu mai este disponibil.',409);
  return temporaryDownload(path(agencyId,id),6*86400000);
}
