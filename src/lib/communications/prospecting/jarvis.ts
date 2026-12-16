import type { Firestore, DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import {resolveOwner} from './owner-dialogue';
export {analyze,resolveOwner} from './owner-dialogue';
import { localTime, type Settings } from './settings';
import { phoneClaim, workspace } from './dispatch';
import { stableId } from '../crypto';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { prospectOwner } from '@/lib/crm/prospect';
import { favoriteRef, testListing } from './isolation';
import { activeDraft } from './drafts';
import { contractMarker,goodbye,uploadMarker,type Context,type Action } from './collaboration';
import { CommunicationError,getConversation, nowIso, agencyCollection } from '../server';
import { memoryFacts, promiseDate } from './follow';
import { withinResponseWindow } from '../model';
import { requiredHandoff } from './guards';
import { queueMessage, safeToRetryOutbound } from '../outbound';
import type { Actor } from '../model';

export async function queueReply(db:Firestore,actor:Actor,item:DocumentReference,text:string,approved:boolean,replyId:string) {
  const row = (await item.get()).data()!;
  if (row.replyId!==replyId || row.replyState!=='draft' || row.paused || row.excluded || row.closed || !text.trim())
    throw new CommunicationError('Propunerea nu mai este disponibilă.',409);
  if(!approved&&!row.farewellPending&&(row.ownerAI?.verdict!=='OK'||row.reviewedReply!==stableId(replyId,text)||text!==row.draft))
    throw new CommunicationError('Răspunsul nu mai corespunde verificării Terra.',409);
  const contract=row.contractPending===true;
  if(row.decision==='does_not_collaborate'&&(!row.farewellPending||text!==goodbye))throw new CommunicationError('Colaborarea a fost refuzată.',409);
  if(row.planRequestPending&&(!row.termsAcceptedAt||text!==row.draft))throw new CommunicationError('Verifică acordul pentru condițiile colaborării.',409);
  if(contract && (text!==row.draft || !text.includes(contractMarker) || row.decision!=='collaborates' || (row.contractSentAt && !row.renewPending)))
    throw new CommunicationError('Verifică acordul și draftul contractului.',409);
  const document=contract ? await activeDraft(db,actor) : null;
  if(contract && !document) throw new CommunicationError('Încarcă draftul PDF în instrucțiunile Jarvis.',409);
  if(row.renewPending && document?.id!==row.contractDraftId) throw new CommunicationError('Versiunea contractului s-a schimbat.',409);
  if(text.includes(uploadMarker) && text!==row.draft) throw new CommunicationError('Linkul RLV este rezervat solicitării aprobate.',409);
  if(!contract && text.includes(contractMarker)) throw new CommunicationError('Draftul necesită acord de colaborare.',409);
  return queueMessage(db,actor,row.conversationId,{text,requestId:row.replyRequest},false,
    {listingId:item.id,revision:row.replyRevision,replyId,version:row.replyVersion,approved,goodbye:!!row.farewellPending,requestPlan:!!row.planRequestPending,...(document?{contractId:document.id,renew:Boolean(row.renewPending)}:{}),documentVersion:row.documentVersion||0});
}

export async function reviewReply(db:Firestore,actor:Actor,item:DocumentReference,row:DocumentData,s:Settings,revision:string) {
  const chat = await getConversation(db,actor,row.conversationId);
  const chatRef = agencyCollection(db,actor.agencyId,'conversations').doc(chat.id);
  if (!chat.needsReply || !chat.lastInboundAt || chat.lastInboundAt<=row.acceptedAt ||
      Date.parse(chat.lastInboundAt)+s.delay*1000>Date.now()) return;
  const recent = await chatRef.collection('messages').orderBy('createdAt','desc').limit(20).get();
  const messages=recent.docs.filter(d=>d.get('direction')==='received' || ['accepted','read','delivered'].includes(d.get('status')));
  const last = messages[0];
  if (!last || last.get('direction')!=='received' || last.get('imported')) return;
  if(last.id===row.replyId) {
    if(!row.blocked && row.replyState==='draft' && row.autoReady && s.mode==='automatic' && !row.human && row.replyRevision===revision && row.replyVersion===chat.version && withinResponseWindow(chat.lastInboundAt))
      await queueReply(db,actor,item,row.draft,false,last.id);
    return;
  }
  if(row.decision==='does_not_collaborate')return;
  const incoming:typeof messages=[];
  for(const d of messages) {
    if(d.get('direction')!=='received' || d.get('imported') || d.id===row.replyId) break;
    incoming.push(d);
  }
  const batch=incoming.map(d=>String(d.get('text') || '').trim());
  const text=batch.slice().reverse().filter(Boolean).join('. ').replace(/[.]{2,}/g,'.').trim();
  const previous=messages.find(d=>d.get('direction')==='sent');
  const flags=batch.map(requiredHandoff);
  const stop=flags.includes('retragere')?'retragere':flags.includes('refuz')?'refuz':null;
  const human = row.human || (await chatRef.get()).get('humanTakeover');
  const conflict = previous?.get('viewingConfirmation') || incoming.some(d=>d.get('replyTo') &&
    d.get('replyTo')!==previous?.get('externalId'));
  const attachment=incoming.some(d=>d.get('attachments')?.length);
  const history=messages.slice().reverse().map(d=>(d.get('direction')==='received'?'Proprietar: ':'Agenție: ')+String(d.get('text')||'').slice(0,1600));
  const priorText=String(previous?.get('text') || '');
  const ownQuestion=previous?.get('origin')==='imodeus' || previous?.get('externalId')===row.externalId;
  const context:Context={previous:ownQuestion?priorText:'',decision:row.decision,sent:Boolean(row.contractSentAt),
    address:row.ownerAddress,propertyTitle:row.title,apartment:/apartament|apartment|garsonier|studio/i.test((row.propertyType||'')+' '+(row.title||'')),termsAccepted:Boolean(row.termsAcceptedAt),feeAtProposal:row.proposalFee,
    attachment,rlv:row.rlv,clarifications:row.clarifications || 0,renewable:Boolean(row.contractDraftId && !row.renewedAt &&
    Date.now()-Date.parse(row.contractSentAt)>=6*86400000)};
  const fallback:Action=stop?{intent:stop,reply:'',closed:true,...(stop==='refuz'?{decision:'does_not_collaborate' as const}:{})}
    : {intent:'operator',reply:'',transfer:true};
  const outcome:Awaited<ReturnType<typeof resolveOwner>>=stop==='retragere' || human || conflict || s.mode==='off'
    ? {action:fallback,costUSD:0,summary:text.slice(0,800),quote:text.slice(0,500)}
    : stop==='refuz'?{action:{...fallback,reply:goodbye},costUSD:0,summary:text.slice(0,800),quote:text.slice(0,500)}
    : await resolveOwner(actor,s,text,context,history,JSON.stringify({title:row.title,price:row.price,location:row.location,
      memory:row.facts || {},summary:row.summary,decision:row.decision,contractSent:Boolean(row.contractSentAt),rlv:row.rlv,termsAccepted:!!row.termsAcceptedAt,addressReceived:!!row.addressComplete}),undefined,
      {at:Date.parse(chat.lastInboundAt),secureUpload:Boolean(row.decision==='collaborates'&&row.contractSentAt&&row.termsAcceptedAt&&s.uploads&&!row.pendingDocument&&!row.rlvDocument&&row.rlv!=='complete')});
  let action=outcome.action;
  const {costUSD,summary,quote}=outcome;
  const due=action.promise?promiseDate(text,Date.parse(chat.lastInboundAt)):null;
  if(attachment&&!action.closed&&row.rlv!=='complete')action={...action,rlv:'review'};
  if(action.reply===priorText&&action.reply&&!action.renew)action={intent:'operator',reply:'',transfer:true};
  if((action.contract || action.renew) && row.contractJob) {
    const prior=await db.collection('communicationOutboundJobs').doc(row.contractJob).get();
    if(!(action.renew && ['delivered','read'].includes(prior.get('status'))) && !['queued','deferred'].includes(prior.get('status')) && !safeToRetryOutbound(prior.data() || {}))
      action={...action,contract:false,renew:false,reply:'',transfer:true,intent:'verifică trimiterea draftului'};
  }
  const {intent,reply}=action;
  const farewell=action.intent==='refuz'&&action.reply===goodbye&&s.mode==='automatic'&&!human&&!conflict&&withinResponseWindow(chat.lastInboundAt);
  const closed=Boolean(action.closed&&!farewell);
  const decision=action.decision || row.decision || 'pending';
  const accepted=action.decision==='collaborates';
  const draft=Boolean(reply) && !closed && !human;
  const transfer=Boolean(action.transfer || human || conflict);
  const autoReady=draft && !transfer && s.mode==='automatic'&&(farewell||outcome.ai?.verdict==='OK');
  const windowOpen=withinResponseWindow(chat.lastInboundAt);
  const eventId = stableId('prospect',actor.agencyId,item.id,last.id);
  const notice = db.collection('users').doc(actor.uid).collection('notifications').doc(eventId);
  const favorite=favoriteRef(db,actor.agencyId,item.id);
  const saved = await db.runTransaction(async tx => {
    const [current, fresh, config, prospect] = await Promise.all([tx.get(chatRef),tx.get(item),tx.get(workspace(db,actor.agencyId)),tx.get(favorite)]);
    const owner=prospectOwner(prospect.data() || {},Date.now());
    if (current.get('version')!==chat.version || (fresh.get('documentVersion')||0)!==(row.documentVersion||0) || fresh.get('replyId')===last.id || fresh.get('paused') || fresh.get('closed') || fresh.get('human') ||
        !prospect.get('isFavoriteActive') || (owner && owner!==actor.uid) || fresh.get('uid')!==actor.uid ||
        current.get('assigneeId')!==actor.uid || normalizeRomanianPhone(prospect.get('ownerPhone'))!==normalizeRomanianPhone(chat.externalParticipantId) ||
        fresh.get('excluded') || config.get('revision')!==revision || config.get('settings.paused')) return false;
    const at=nowIso();
    const evidence={decision,decisionAt:chat.lastInboundAt,decisionMessage:last.id,decisionQuote:quote};
    tx.update(item,{replyId:last.id,replyVersion:chat.version,replyRevision:revision,replyRequest:randomUUID(),
      ownerAI:outcome.ai||null,reviewedReply:outcome.ai?.verdict==='OK'?stableId(last.id,reply):null,
      aiCostUSD:(fresh.get('aiCostUSD') || 0)+costUSD,lastReply:text.slice(0,1600) || '[Fișier primit]',intent,summary,quote,human:transfer,
      decision,...(action.decision?evidence:{}),
      ...(action.address?{ownerAddress:action.address,addressComplete:!!action.addressComplete,addressMessage:last.id}:{}),
      ...(action.termsAccepted?{termsAcceptedAt:chat.lastInboundAt,termsMessage:last.id,termsQuote:quote}:{}),
      ...(action.contract?{proposalFee:s.approvedFee}:{}),
      farewellPending:farewell,planRequestPending:!!action.requestPlan,contractPending:Boolean(action.contract||action.renew),renewPending:Boolean(action.renew),autoReady,
      lastOwnerAt:chat.lastInboundAt,facts:memoryFacts(text,chat.lastInboundAt!,last.id,row.facts,intent),
      clarifications:intent==='în clarificare'?(row.clarifications||0)+1:0,
      promisedFor:due,followAt:null,followRequest:null,followJob:null,blocked:'',failures:0,
      awaitingWindow:Boolean(autoReady && !windowOpen),nextCheck:Date.now()+15000,
      ...(action.rlv?{rlv:action.rlv,rlvAt:at,rlvMessage:last.id}:{}),
      draft:draft ? reply:'',replyState:draft?'draft':'review',closed,updatedAt:at});
    for(const incomingMessage of incoming) {
      const files=incomingMessage.get('attachments')||[];
      for(const [index,file] of files.entries()) {
        const docId=stableId(incomingMessage.id,String(index));
        tx.set(item.collection('attachments').doc(docId),{message:incomingMessage.id,index,
          type:String(file.type||''),name:String(file.name||'').slice(0,160),at:incomingMessage.get('createdAt')},{merge:true});
      }
    }
    tx.set(item.collection('memory').doc(last.id),{intent,decision,summary,quote,reply,costUSD,ownerAI:outcome.ai||null,createdAt:chat.lastInboundAt});
    tx.update(favorite,{whatsappOutcome:intent,whatsappOutcomeAt:at,...(action.decision?{collaborationStatus:decision,
      whatsappDecision:evidence,updatedAt:at,updatedBy:actor.uid}:{}),...(action.rlv?{whatsappRlv:action.rlv}:{})});
    if (intent==='retragere'||intent==='refuz') tx.set(phoneClaim(db,actor.agencyId,chat.externalParticipantId),
      intent==='retragere' ? {revoked:true,revokedAt:chat.lastInboundAt} : {refused:true,closingMessage:farewell?last.id:null},{merge:true});
    if (!testListing(item.id) && transfer && !closed && !human && ['apel','operator','amânare'].includes(intent)) {
      const task = agencyCollection(db,actor.agencyId,'tasks').doc(eventId);
      tx.set(task,{id:eventId,ownerListingId:item.id,ownerListingTitle:row.title,description:summary || 'Verifică mesajul proprietarului în Inbox.',
        agentId:actor.uid,participantPhone:row.phone,dueDate:localTime(Date.now()).date,status:'open',updatedAt:at});
    }
    if (transfer || accepted || closed || action.rlv || (draft && !autoReady)) tx.set(notice,{eventId,recipientId:actor.uid,agencyId:actor.agencyId,type:'ai_assistant',
      category:'propertyAssignments',priority:'action_required',title:accepted?'Colaborare acceptată · '+row.title:action.rlv==='review'?'Verifică documentul primit':'Răspuns WhatsApp · '+row.title,
      body:summary || 'Fișier primit în Inbox',actionUrl:'/inbox?conversationId='+chat.id,entityType:'ownerListing',entityId:item.id,isRead:false,createdAt:at});
    return autoReady;
  });
  if(saved && windowOpen) await queueReply(db,actor,item,reply,false,last.id);
}
