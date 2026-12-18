import {createHash,randomUUID} from 'node:crypto';
import {FieldValue,type Firestore,type DocumentData} from 'firebase-admin/firestore';
import {z} from 'zod';
import {CommunicationError} from '@/lib/communications/server';
import {stableId} from '@/lib/communications/crypto';
import {activeMember} from '@/lib/communications/prospecting/routing';
import {workspace,phoneClaim,previousContact,declinesAgencies} from '@/lib/communications/prospecting/dispatch';
import {originalPortal,phoneListingUrl} from './prospect-origin';
import {normalizeRomanianPhone} from './phone';

export type Operator={agencyId:string;uid:string;keyHash?:string};
const invalid=(message:string,status=409)=>new CommunicationError(message,status);
export function mobileNumber(input:string){
  const digits=input.trim().replace(/[\s.()-]/g,'');
  if(!/^(?:0|\+40|0040)7\d{8}$/.test(digits))throw invalid('Introdu un număr mobil românesc complet, de forma 07xx xxx xxx sau +40 7xx xxx xxx.',400);
  return '+40'+digits.slice(-9);
}
export function masked(value:string){
  return value?'+40 '+value.slice(-9,-7)+'• ••• '+value.slice(-3):'—';
}
const schema=z.object({
  phone:z.string().max(40).nullable(),source:z.string().max(60).optional(),
  replace:z.boolean().default(false),expected:z.string().max(40).optional(),duplicateId:z.string().max(500).optional()
});
export function editable(r:DocumentData,uid:string){
  return r.uid===uid&&r.addedToProspects&&!r.test&&!r.removedFromQueue&&!r.directCallAt&&!r.acceptedAt&&!r.taken&&!r.closed&&
    (!r.human||!r.conversationId&&!r.jobId)&&!r.excluded&&(!r.decision||r.decision==='pending');
}
export function originLink(listing:DocumentData,r:DocumentData){
  const p=originalPortal(listing).toLowerCase().replace(/\.ro$/,'');
  return r.originalLink||(['olx','publi24','anuntul'].includes(p)&&phoneListingUrl(listing,p as 'olx'|'publi24'|'anuntul'))||r.link||'';
}
export async function savePhone(db:Firestore,actor:Operator,id:string,input:unknown){
  const cmd=schema.parse(input);
  const number=cmd.phone===null?'':mobileNumber(cmd.phone);
  const {uid,agencyId}=actor;
  const root=workspace(db,agencyId),agency=db.collection('agencies').doc(agencyId);
  const items=root.collection('items'),item=items.doc(id),favorites=agency.collection('ownerListingFavorites');
  const hash=createHash('sha256').update(agencyId+':'+id).digest('hex');
  return db.runTransaction(async tx=>{
    const [row,f,l,user,config,olx,pub]=await tx.getAll(item,favorites.doc(id),db.collection('ownerListings').doc(id),
      db.collection('users').doc(uid),root,db.collection('ownerListingOlxPhoneQueue').doc(hash),
      db.collection('ownerListingEnrichmentQueue').doc('prospecting_'+hash+'_phone'));
    if(actor.keyHash){
      const k=await tx.get(db.collection('prospectingPhoneKeys').doc(actor.keyHash));
      if(k.get('uid')!==uid||k.get('agencyId')!==agencyId||!(k.get('expires')>Date.now()))throw invalid('Cheie revocată sau expirată.',401);
    }
    const r=row.data(),listing=l.data();
    if(!r||!listing||!activeMember(user.data(),agencyId)||!editable(r,uid)||!f.get('isFavoriteActive')||
      (f.get('whatsappAgentId')&&f.get('whatsappAgentId')!==uid)||f.get('takenByAgentId')||f.get('collaborationStatus')||
      r.link!==listing.link||r.source!==listing.source||!listing.isCanonical||listing.publicationStatus!=='ready')
      throw invalid('Anunțul nu mai este editabil sau aparține altui agent.',403);
    const portal=originalPortal(listing);
    if(cmd.source&&cmd.source!=='manual'&&cmd.source!=='manual_'+portal.toLowerCase().replace(/\.ro$/,''))throw invalid('Sursa nu corespunde anunțului.',400);
    const oldLocal=normalizeRomanianPhone(f.get('ownerPhone')||r.phone);
    const old=oldLocal?'+40'+oldLocal.slice(1):'';
    const blocked=f.get('aiDoNotCall')||listing.ownerType!=='owner'||declinesAgencies(listing);
    if(number&&blocked)throw invalid('Nu se contactează. Anunț de agenție, refuz sau restricție de contact.');
    if(number===old)return {saved:true,unchanged:true,state:r.state};
    if(old&&(!cmd.replace||!cmd.expected))return {confirm:'replace',previous:masked(old)};
    if(cmd.expected!==undefined&&normalizeRomanianPhone(cmd.expected)!==oldLocal)throw invalid('Numărul s-a modificat între timp. Reîncarcă fișa.');
    const participant=number.slice(1),local=normalizeRomanianPhone(number);
    if(number){
      const claim=await tx.get(phoneClaim(db,agencyId,participant));
      const connection=config.get('settings.connectionId')||config.get('whatChimp.connectionId');
      const consents=connection?await tx.getAll(...['all','marketing'].map(scope=>agency.collection('communicationConsents').doc(stableId(connection,participant,scope)))):[];
      if(claim.get('revoked')||claim.get('refused')||consents.some(c=>c.get('status')==='revoked'))
        throw invalid('Nu se contactează. Proprietarul a refuzat colaborarea sau a cerut oprirea mesajelor.');
      if(claim.get('whatsappJobId')||await previousContact(db,tx,agencyId,participant))
        throw invalid('Acest număr a fost deja contactat. Verifică istoricul înainte de a continua.');
      const variants=[number,participant,local,'00'+participant];
      const [byItem,byFav]=await Promise.all([tx.get(items.where('phone','in',variants)),tx.get(favorites.where('ownerPhone','in',variants))]);
      const others=new Map(byItem.docs.map(d=>[d.id,d.data()]));
      for(const doc of byFav.docs){
        if(doc.id===id)continue;
        if(doc.get('aiDoNotCall')||doc.get('collaborationStatus')==='does_not_collaborate')throw invalid('Nu se contactează. Există un refuz pentru acest număr.');
        if(!others.has(doc.id)){
          const linked=await tx.get(items.doc(doc.id));if(linked.exists)others.set(doc.id,linked.data()!);
        }
      }
      for(const [otherId,other] of others){
        if(otherId===id||other.test)continue;
        if(other.decision==='does_not_collaborate'||other.revoked)throw invalid('Nu se contactează. Există un refuz pentru acest număr.');
        if(other.removedFromQueue||other.excluded||other.closed)continue;
        if(other.jobId||other.acceptedAt||other.directCallAt)throw invalid('Există deja o contactare pentru această persoană.');
        if(cmd.duplicateId!==otherId)return {confirm:'duplicate',id:otherId,title:other.uid===uid?other.title:'Anunț atribuit altui agent'};
      }
    }
    const chat=r.conversationId?await tx.get(agency.collection('conversations').doc(r.conversationId)):null;
    if(chat&&(!chat.exists||chat.get('ownerListingId')!==id||chat.get('lastInboundAt')||chat.get('lastOutboundAt')||
      chat.get('assigneeId')&&chat.get('assigneeId')!==uid))throw invalid('Există deja o conversație. Verifică Inbox.');
    const job=r.jobId?await tx.get(db.collection('communicationOutboundJobs').doc(r.jobId)):null;
    if(job&&(!chat||job.get('agencyId')!==agencyId||job.get('conversationId')!==chat.id||job.get('workflow.listingId')!==id||
      !['queued','deferred'].includes(job.get('status'))||job.get('externalId')||job.get('providerAcceptedAt')))
      throw invalid('Expedierea a început sau are rezultat incert. Verifică Inbox.');
    const reserved=job&&!job.get('budgetSettled')&&!job.get('reservationReleased')?Number(job.get('estimate.amount')||0):0;
    const budget=reserved&&job?await tx.get(agency.collection('communicationBudgets').doc(job.get('budgetId'))):null;
    const now=Date.now(),at=new Date(now).toISOString();
    if(job&&chat){
      if(budget)tx.update(budget.ref,{reservedMicros:Math.max(0,(budget.get('reservedMicros')||0)-reserved)});
      tx.update(job.ref,{status:'cancelled',budgetSettled:true,reservationReleased:true,cancelledAt:at,reason:'Telefon modificat înainte de expediere.'});
      tx.set(chat.ref.collection('messages').doc(job.id),{status:'cancelled'},{merge:true});
    }
    if(chat)tx.update(chat.ref,{ownerListingId:FieldValue.delete(),prospectItemId:FieldValue.delete(),version:FieldValue.increment(1)});
    for(const q of [olx,pub])if(q.exists&&q.get('agencyId')===agencyId&&q.get('listingId')===id){
      if(q.get('status')==='processing'&&Date.parse(q.get('lockedAt'))>now-900000)throw invalid('Preluarea este în curs. Reîncearcă după finalizarea verificării.');
      tx.update(q.ref,{status:'cancelled',updatedAt:at});
    }
    tx.delete(item.collection('private').doc('localPhone'));
    const state=number?'selected':'phone',source='Manual · verificare '+portal;
    tx.update(f.ref,{ownerPhone:number||FieldValue.delete(),phoneManualOverride:true,phoneResolvedBy:number?'manual':null,
      phoneResolvedAt:number?at:null,phoneExtractionStatus:number?'available':'manual_empty',phoneExtractionError:null,
      phoneExtractionMessage:number?'Telefon completat manual.':'Completează telefonul în fișă.',phoneExtractionNextAttemptAt:null,
      phoneExtractionCompletedAt:number?at:null,whatsappAgreement:FieldValue.delete(),updatedAt:at});
    tx.update(item,{phone:number,phoneManual:true,state,reason:'',...(r.human?{paused:true}:{}),updatedAt:at,updatedBy:uid,requestId:randomUUID(),
      conversationId:FieldValue.delete(),jobId:FieldValue.delete(),consent:false,consentSource:FieldValue.delete(),nextCheck:now,failures:0});
    tx.create(item.collection('phoneHistory').doc(),{uid,operator:user.get('displayName')||user.get('name')||uid,at,
      source,via:actor.keyHash?'API':'CRM',link:originLink(listing,r),before:old,after:number,from:r.state||'phone',to:state});
    return {saved:true,state,cancelled:!!job,held:!!r.human};
  });
}
