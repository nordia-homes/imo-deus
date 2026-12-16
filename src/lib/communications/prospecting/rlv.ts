import {temporaryDownload} from './document-access';
import {scanPlan} from './plan-scanner';
import type {DocumentData,DocumentReference,Firestore,Transaction} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {adminStorage} from '@/firebase/admin';

import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { prospectOwner } from '@/lib/crm/prospect';
import { seal,unseal,stableId } from '../crypto';
import { agencyCollection,CommunicationError,nowIso } from '../server';
import { listingRef, favoriteRef, testListing, matchesTest } from './isolation';
import { activeMember } from './routing';
import { plainText } from './guards';
import type {Actor} from '../model';

export const maxPlanBytes=10*1024*1024;
type Binding={agencyId:string;listingId:string;conversationId:string;uid:string;phone:string;expires:number};
export function planLink(job:DocumentData,phone:string){
  const origin=new URL(process.env.APP_BASE_URL || 'https://imodeus.ro');
  if(origin.protocol!=='https:')throw new Error('Domeniu de încărcare invalid.');
  const token=seal(JSON.stringify({agencyId:job.agencyId,uid:job.uid,listingId:job.workflow.listingId,
    conversationId:job.conversationId,phone,expires:Date.now()+6*86400000}));
  return origin.origin+'/releveu#'+encodeURIComponent(token);
}
export function readPlanToken(token:string):Binding{
  try {
    const data=JSON.parse(unseal(token));
    if(data.expires>Date.now() && data.listingId && data.phone && data.conversationId)return data;
  }catch{}
  throw new CommunicationError('Link invalid sau expirat. Solicitați un link nou în conversație.',403);
}
export function planMime(bytes:Buffer){
  if(!bytes.length||bytes.length>maxPlanBytes)throw new CommunicationError('Fișierul trebuie să aibă cel mult 10 MB.');
  if(bytes.subarray(0,5).toString()==='%PDF-' && bytes.subarray(-2048).includes('%%EOF'))return 'application/pdf';
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')))return 'image/jpeg';
  throw new CommunicationError('Trimiteți un PDF, JPG sau PNG valid.');
}
export async function boundedBytes(stream:ReadableStream<Uint8Array>|null) {
  if(!stream)throw new CommunicationError('Fișier absent.');
  const reader=stream.getReader(),chunks:Buffer[]=[];
  let size=0;
  while(true){
    const part=await reader.read();
    if(part.done)break;
    size+=part.value.byteLength;
    if(size>maxPlanBytes){await reader.cancel();throw new CommunicationError('Fișier prea mare.',413);}
    chunks.push(Buffer.from(part.value));
  }
  return Buffer.concat(chunks);
}
const level=z.enum(['subsol','demisol','parter','etaj 1','etaj 2','etaj 3','mansardă','apartament']);
const assessment=z.object({kind:z.enum(['plan','unreadable','other','uncertain']),whole:z.boolean(),
  dimensions:z.boolean(),levels:z.array(level).max(8),confidence:z.number().min(0).max(1),
  missing:z.enum(['none','margini','dimensiuni','camere','niveluri','neclar'])});
type Assessment=z.infer<typeof assessment>;
export function planVerdict(a:Assessment,property:DocumentData,prior:string[]=[]){
  const levels=Array.from(new Set([...prior,...a.levels]));
  const result=(status:string,missing:string,covered=prior)=>({status,missing,levels:covered});
  if(a.confidence<0.92 || a.kind==='uncertain')return result('review','verificarea agentului');
  if(a.kind==='other')return result('other','planul locuinței');
  if(a.kind==='unreadable')return result('unreadable','o copie mai clară');
  if(!a.dimensions)return result('partial','dimensiunile sau suprafețele lizibile');
  if(!a.whole || !['none','niveluri'].includes(a.missing))
    return result('partial',a.missing==='camere'?'toate încăperile':'pagina întreagă, fără margini tăiate');
  const description=plainText([property.title,property.description,property.heightRegime].join(' '));
  const house=property.propertyType==='house'||/\b(casa|vila|duplex)\b/.test(description);
  if(house){
    const spec=/\bp\s*\+\s*([123m])(?:\s*e)?(?:\s*\+\s*(m))?\b/.exec(description);
    const count=spec?Number(spec[1])||0:/\b(cu etaj|parter si etaj|un etaj)\b/.test(description)?1:0;
    if(!spec && !count && !/\b(doar parter|numai parter|un singur nivel|pe parter)\b/.test(description))
      return result('review','regimul de înălțime',levels);
    const required=['parter',...Array.from({length:count},(_,i)=>'etaj '+(i+1))];
    if(spec?.[1]==='m'||spec?.[2]||/\bmansarda\b/.test(description))required.push('mansardă');
    if(/\b(?:subsol|s\s*\+\s*p)\b/.test(description))required.push('subsol');
    if(/\b(?:demisol|d\s*\+\s*p)\b/.test(description))required.push('demisol');
    const missing=required.filter(l=>!levels.includes(l));
    if(missing.length)return result('partial','planul pentru '+missing.join(', '),levels);
    if(a.missing==='niveluri' && !prior.length)return result('review','nivelurile locuinței',levels);
  } else if(property.propertyType!=='apartment' || a.missing!=='none' || !a.levels.length)
    return result('review','tipul proprietății și paginile',levels);
  return result('complete','',levels);
}

export async function inspectPlan(bytes:Buffer,mime:string){
  const {readFloorPlan}=await import('./rlv-local');
  return {assessment:assessment.parse(await readFloorPlan(bytes,mime)),cost:0};
}
const itemFor=(db:Firestore,b:Binding)=>db.collection('whatsappProspecting').doc(b.agencyId).collection('items').doc(b.listingId);
const filePath=(agencyId:string,id:string)=>'privateCommunications/'+agencyId+'/rlv/'+id;
async function authorize(db:Firestore,tx:Transaction,b:Binding,source:string){
  const item=itemFor(db,b),agency=item.parent.parent!;
  const [row,root,chat,user,favorite]=await Promise.all([tx.get(item),tx.get(agency),
    tx.get(agencyCollection(db,b.agencyId,'conversations').doc(b.conversationId)),tx.get(db.collection('users').doc(b.uid)),
    tx.get(favoriteRef(db,b.agencyId,b.listingId))]);
  const owner=prospectOwner(favorite.data()||{},Date.now());
  if((testListing(b.listingId) || root.get('whatChimp.mode')==='test') &&
     !matchesTest(root.get('whatChimp'),b.listingId,b.uid,b.phone,chat.get('connectionId')))
    throw new CommunicationError('Sesiunea de test nu mai este activă.',403);
  if(!root.get('settings.uploads') || root.get('settings.paused') || row.get('paused') || b.expires<Date.now() || row.get('closed') || row.get('excluded') || row.get('consent')!==true ||
    row.get('conversationId')!==b.conversationId || row.get('uid')!==b.uid || !activeMember(user.data(),b.agencyId) ||
    !favorite.get('isFavoriteActive') || (owner && owner!==b.uid) || chat.get('assigneeId')!==b.uid ||
    chat.get('externalParticipantId')!==b.phone || chat.get('prospectItemId')!==b.listingId ||
    normalizeRomanianPhone(favorite.get('ownerPhone'))!==normalizeRomanianPhone(b.phone) ||
    (source==='link' && (row.get('decision')!=='collaborates' || !row.get('addressComplete') || !row.get('termsAcceptedAt') || !row.get('contractSentAt'))) ||
    ['refused','unavailable'].includes(row.get('rlv')))throw new CommunicationError('Încărcarea nu mai este disponibilă.',403);
  return {row,root,favorite};
}

export async function savePlan(db:Firestore,b:Binding,bytes:Buffer,source='link'){
  const mime=planMime(bytes),item=itemFor(db,b);
  const id=stableId(b.agencyId,b.listingId,createHash('sha256').update(bytes).digest('hex'));
  const doc=item.collection('documents').doc(id);
  const existing=await db.runTransaction(async tx=>{
    const {row}=await authorize(db,tx,b,source);
    const prior=await tx.get(doc);
    if(prior.exists)return true;
    if((row.get('uploadAttempts')||0)>=15)throw new CommunicationError('Limita de încărcări a fost atinsă.',429);
    tx.update(item,{uploadAttempts:(row.get('uploadAttempts')||0)+1});
    return false;
  });
  if(existing)return {saved:true,duplicate:true};
  await scanPlan(bytes,mime);
  const file=adminStorage.bucket().file(filePath(b.agencyId,id));
  try{
    await file.save(bytes,{resumable:false,preconditionOpts:{ifGenerationMatch:0},metadata:{contentType:mime,
      contentDisposition:'attachment; filename="releveu.'+(mime.split('/')[1])+'"',cacheControl:'private, no-store'}});
  }catch(error){if((error as {code?:number}).code!==412)throw error;}
  await db.runTransaction(async tx=>{
    const {row,favorite}=await authorize(db,tx,b,source);
    if((await tx.get(doc)).exists)return;
    const ids=[...(row.get('planIds')||[]),id];
    const queue=[...(row.get('planQueue')||[]),id];
    tx.create(doc,{id,source,mime,size:bytes.length,at:nowIso(),status:'received'});
    const keep=row.get('rlv')==='complete';
    tx.update(item,{planIds:ids,planQueue:queue,pendingDocument:true,nextCheck:Date.now(),followAt:null,followRequest:null,
      documentVersion:(row.get('documentVersion')||0)+1,...(keep?{}:{rlv:'review',rlvAt:nowIso()})});
    if(!keep)tx.update(favorite.ref,{whatsappRlv:'review'});
  });
  return {saved:true};
}

export async function viewPlan(item:DocumentReference,agencyId:string,id:string){
  if(!/^[a-f0-9]{64}$/.test(id) || !(await item.collection('documents').doc(id).get()).exists)
    throw new CommunicationError('Document indisponibil.',404);
  const url=await temporaryDownload(filePath(agencyId,id),300000);
  return {url};
}

export async function processPlan(db:Firestore,actor:Actor,item:DocumentReference,row:DocumentData,vision:boolean){
  const id=row.planQueue?.[0];
  if(!id)return;
  const ref=item.collection('documents').doc(id);
  const original=await ref.get();
  const property=(await listingRef(db,actor.agencyId,item.id).get()).data() || {};
  let verdict={status:'review',missing:'verificarea agentului',levels:row.coveredLevels||[]},cost=0;
  let analysis:Assessment|null=null;
  if(vision && original.exists && row.decision==='collaborates'){
    try {
      const [bytes]=await adminStorage.bucket().file(filePath(actor.agencyId,id)).download();
      const result=await inspectPlan(bytes,planMime(bytes));
      analysis=result.assessment;cost=result.cost;
      verdict=planVerdict(analysis,property,row.coveredLevels);
    }catch{verdict.missing='analiza automată indisponibilă';}
  }
  await db.runTransaction(async tx=>{
    const [fresh,config,doc]=await Promise.all([tx.get(item),tx.get(item.parent.parent!),tx.get(ref)]);
    if(!doc.exists || fresh.get('excluded') || fresh.get('paused') || fresh.get('human') || config.get('settings.paused') || fresh.get('planQueue')?.[0]!==id || fresh.get('closed') || fresh.get('uid')!==actor.uid ||
      (fresh.get('documentVersion')||0)!==(row.documentVersion||0) || config.get('settings.vision')!==vision && vision)return;
    const queue=fresh.get('planQueue').slice(1),at=nowIso();
    const keep=fresh.get('rlv')==='complete';
    const current=keep?'complete':verdict.status;
    tx.update(ref,{...verdict,analysis,reviewedAt:at,costUSD:cost});
    tx.update(item,{planQueue:queue,pendingDocument:queue.length>0,aiCostUSD:(fresh.get('aiCostUSD')||0)+cost,
      nextCheck:Date.now(),documentVersion:(fresh.get('documentVersion')||0)+1,
      ...(!keep?{rlv:current,rlvAt:at,rlvDocument:id,coveredLevels:verdict.levels,missing:verdict.missing,
        rlvVerifiedBy:analysis?'Jarvis':null,documentNotice:current!=='review'?id:null,followAt:null,followRequest:null,promisedFor:null}:{})});
    tx.update(favoriteRef(db,actor.agencyId,item.id),
      {whatsappRlv:current,whatsappPlanIds:fresh.get('planIds'),whatsappPlanAt:at});
    const notice=db.collection('users').doc(actor.uid).collection('notifications').doc(id);
    tx.set(notice,{eventId:id,recipientId:actor.uid,agencyId:actor.agencyId,type:'ai_assistant',category:'propertyAssignments',
      priority:current==='review'?'action_required':'normal',title:current==='complete'?'Releveu complet':current==='review'?'Verifică releveul':'Releveu de completat',
      body:row.title||'Document primit',actionUrl:'/owner-listings/prospecting/whatsapp',entityType:'ownerListing',entityId:item.id,isRead:false,createdAt:at});
  });
}

// Only download structured provider media from an explicitly configured provider origin.
// Never resolve a URL pasted in chat, follow redirects or forward API credentials.
export function mediaLocation(raw:unknown) {
  const origin=process.env.WHATCHIMP_MEDIA_ORIGIN;
  if(!origin)return null;
  try{
    const body=typeof raw==='string'?JSON.parse(raw):raw;
    const media=body.document||body.image;
    if(!media?.url)return null;
    const url=new URL(media.url);
    if(url.protocol!=='https:' || url.username || url.password || url.port || url.origin!==origin ||
      !/^(?:[a-z0-9-]+\.)+whatchimp\.com$/.test(url.hostname))return null;
    return url;
  }catch{return null;}
}
export async function importProviderPlan(db:Firestore,b:Binding,raw:unknown,source:string,token?:string) {
  const media=(raw as any)?.document||(raw as any)?.image;
  const url=token?(/^med_[a-zA-Z0-9]+$/.test(media?.mediaId)?new URL('https://api.whatchimp.com/v1/media/'+media.mediaId):null):mediaLocation(raw);
  if(!url)return;
  const ref=itemFor(db,b).collection('mediaImports').doc(stableId(source));
  if((await ref.get()).exists)return;
  await db.runTransaction(tx=>authorize(db,tx,b,source));
  const result=await fetch(url,{...(token?{headers:{Authorization:'Bearer '+token}}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!result.ok)throw new Error('Fișier indisponibil.');
  await savePlan(db,b,await boundedBytes(result.body),source);
  await ref.set({source,at:nowIso()});
}
