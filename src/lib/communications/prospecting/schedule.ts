import type {Firestore,DocumentData,DocumentReference} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {type Actor,withinResponseWindow} from '../model';
import {getConversation,nowIso} from '../server';
import {stableId} from '../crypto';
import {queueMessage} from '../outbound';
import {type Settings,inSchedule} from './settings';
import {followPlan} from './follow';
import {resolveOwner} from './owner-dialogue';

export async function intervention(db:Firestore,actor:Actor,item:DocumentReference,reason:string){
  const key=stableId('prospect-alert',item.path,reason);
  await db.runTransaction(async tx=>{
    const row=await tx.get(item);
    if(!row.exists || row.get('closed') || row.get('uid')!==actor.uid || row.get('blocked')===reason)return;
    tx.update(item,{blocked:reason,followAt:null,updatedAt:nowIso()});
    const notice=db.collection('users').doc(actor.uid).collection('notifications').doc(key);
    tx.set(notice,{eventId:key,recipientId:actor.uid,agencyId:actor.agencyId,type:'ai_assistant',category:'propertyAssignments',
      priority:'action_required',title:'Prospectare WhatsApp · verificare necesară',body:reason,
      actionUrl:'/owner-listings/prospecting/whatsapp',entityType:'ownerListing',entityId:item.id,isRead:false,createdAt:nowIso()});
  });
}
export async function scheduleNext(db:Firestore,actor:Actor,item:DocumentReference,s:Settings,revision:string){
  const row=(await item.get()).data()!;
  if(!row.acceptedAt || row.human || row.closed || row.excluded || row.paused || s.paused || s.mode!=='automatic' ||
     row.pendingDocument || row.consent!==true || row.blocked || row.syncBlocked)return;
  const chat=await getConversation(db,actor,row.conversationId);
  if(chat.assigneeId!==actor.uid || (chat as DocumentData).humanTakeover)return;
  const inWindow=withinResponseWindow(chat.lastInboundAt);
  const expired=Boolean(chat.needsReply && !inWindow && row.replyState==='draft' && row.autoReady && row.replyVersion===chat.version);
  if(chat.needsReply && !expired)return;
  if(row.followJob){
    const previous=await db.collection('communicationOutboundJobs').doc(row.followJob).get();
    if(!['delivered','read'].includes(previous.get('status')))return;
  }
  if(row.replyJob && !expired && !['read','delivered'].includes(row.replyState))return;
  const notice=row.documentNotice && row.decision==='collaborates' && row.termsAcceptedAt && row.contractSentAt && !expired?row.documentNotice:null;
  const plan=followPlan(row,s,expired);
  if(!plan && !notice){
    if(expired && row.reopenedFor!==row.replyId)await intervention(db,actor,item,'Fereastră expirată. Verifică eligibilitatea și șablonul de reluare.');
    else if(row.followAt)await item.update({followAt:null});
    return;
  }
  if(notice && !inWindow){
    if(row.rlv==='complete'){await item.update({documentNotice:null});return;}
    if(!plan)return intervention(db,actor,item,'Releveu de completat după expirarea ferestrei WhatsApp.');
  }
  const documentReply=Boolean(notice && inWindow);
  if(!documentReply && plan){
    if(row.followAt!==plan.due)await item.update({followAt:plan.due});
    if(plan.due>Date.now() || !inSchedule(s,Date.now()))return;
    if(!inWindow && !plan.template)return intervention(db,actor,item,'Lipsește șablonul aprobat pentru revenire după 24 de ore.');
  }
  const requestId=row.followRequest||randomUUID();
  let text='',costUSD=0;
  if(inWindow){
    const event=documentReply?(row.rlv==='complete'?'complete':'partial'):plan!.kind;
    const latest=event==='complete'?'Releveu verificat complet':event==='partial'?'Releveu parțial':'Revenire permisă · '+event;
    const result=await resolveOwner(actor,s,latest,{previous:'',decision:row.decision,sent:!!row.contractSentAt,
      termsAccepted:!!row.termsAcceptedAt,propertyTitle:row.title,rlv:row.rlv},[row.lastReply?'Proprietar: '+row.lastReply:'',row.draft?'Agenție: '+row.draft:''].filter(Boolean),
      row.summary||'',undefined,{event,missing:row.missing});
    if(!result.action.reply||result.ai?.verdict!=='OK')return intervention(db,actor,item,result.ai?.reason||'Verifică revenirea.');
    text=result.action.reply;costUSD=result.costUSD;
  }
  const claimed=await db.runTransaction(async tx=>{
    const fresh=await tx.get(item);
    if(fresh.get('followRequest')!==row.followRequest || fresh.get('followJob')!==row.followJob ||
       fresh.get('replyId')!==row.replyId || fresh.get('uid')!==actor.uid || fresh.get('documentVersion')!==row.documentVersion ||
       fresh.get('closed') || fresh.get('paused') || fresh.get('human') || fresh.get('excluded'))return false;
    tx.update(item,{followRequest:requestId,reviewedFollow:inWindow?stableId(requestId,text):null,aiCostUSD:(fresh.get('aiCostUSD')||0)+costUSD});
    return true;
  });
  if(!claimed)return;
  const input=inWindow?{requestId,text}:{requestId,template:{name:plan!.template,language:s.language,parameters:[]}};
  await queueMessage(db,actor,chat.id,input,false,{listingId:item.id,revision,version:chat.version,documentVersion:row.documentVersion||0,
    ...(documentReply?{notice}:{follow:plan!.kind,...(expired?{replyId:row.replyId}:{})})});
}
