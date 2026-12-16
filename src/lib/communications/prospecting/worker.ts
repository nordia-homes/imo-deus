import type { Firestore, DocumentSnapshot } from 'firebase-admin/firestore';
import { isDemoAgencyId } from '@/lib/demo/guards';
import { agencyCollection, nowIso } from '../server';
import type { Actor, Connection } from '../model';
import { favoriteRef, testListing } from './isolation';
import { collectOne, processItem } from './selection';
import { checkReceipt, drainWhatChimp, syncWhatChimp } from './sync';
import { safeToRetryOutbound,retryOutboundMessage,reconcileOutboundMessage } from '../outbound';
import { intervention, scheduleNext } from './schedule';
import { processPlan } from './rlv';
import { reviewReply } from './jarvis';
import { settingsSchema, type Settings } from './settings';
import { activeMember } from './routing';
import { workspace } from './dispatch';

async function monitor(db:Firestore,actor:Actor,item:DocumentSnapshot,s:Settings,revision:string) {
  const row = item.data()!;
  let job = await db.collection('communicationOutboundJobs').doc(row.jobId).get();
  if (job.get('agencyId')!==actor.agencyId || job.get('conversationId')!==row.conversationId)
    throw new Error('Expediere neidentificată.');
  const connection = (await agencyCollection(db,actor.agencyId,'channelConnections').doc(job.get('connectionId')).get()).data() as Connection;
  const acceptedAt = job.get('acceptedAt') || job.get('providerAcceptedAt') || null;
  let status = job.get('status');
  const externalId = job.get('externalId') || null;
  const followup=row.replyJob ? await db.collection('communicationOutboundJobs').doc(row.replyJob).get():null;
  let reply=followup?.get('conversationId')===row.conversationId && followup?.get('agencyId')===actor.agencyId ? followup:null;
  let contract=row.contractJob && row.contractJob!==row.replyJob ? await db.collection('communicationOutboundJobs').doc(row.contractJob).get() : row.contractJob ? reply:null;
  let reminder=row.followJob?await db.collection('communicationOutboundJobs').doc(row.followJob).get():null;
  const receipts=[job,contract,reply,reminder].filter((d,i,all)=>d && all.indexOf(d)===i && d.get('agencyId')===actor.agencyId &&
    d.get('conversationId')===row.conversationId);
  const errors:string[]=[];
  let historyError=false;
  const phone='40'+row.phone.slice(1);
  if(connection?.provider==='whatchimp' && connection.status==='connected'){
    if((acceptedAt || status==='unknown') && Date.now()>=(row.nextSync||0)){
      try{
        await syncWhatChimp(db,actor.agencyId,connection.id,phone);
        await item.ref.update({nextSync:Date.now()+900000,syncBlocked:false});
      }catch{historyError=true;errors.push('Istoricul WhatChimp nu a putut fi sincronizat.');}
    }
    if(Date.now()>=(row.nextReceipt||0)){
      for(const doc of receipts){
        if(!doc?.get('externalId') || doc.get('status')!=='accepted')continue;
        try{await checkReceipt(db,connection,phone,doc.get('externalId'));}
        catch{errors.push('WhatChimp nu a confirmat livrarea.');}
      }
      await item.ref.update({nextReceipt:Date.now()+(errors.length?120000:600000)});
    }
  }
  const latestReceipts=await db.getAll(...receipts.flatMap(d=>d?[d.ref]:[]));
  const byId=(id?:string)=>latestReceipts.find(d=>d.id===id)||null;
  job=byId(row.jobId) || job;status=job.get('status');
  reply=byId(row.replyJob);contract=byId(row.contractJob);reminder=byId(row.followJob);
  const fresh=(await item.ref.get()).data()!;
  const failed=latestReceipts.find(doc=>['failed','unknown'].includes(doc?.get('status')));
  if(failed && !s.paused && !fresh.excluded && !fresh.closed && !fresh.human && !fresh.paused && !historyError){
    if(failed.get('status')==='unknown' && failed.get('externalId')){
      const result=await reconcileOutboundMessage(db,actor,row.conversationId,failed.id);
      if(result.reconciled){await item.ref.update({nextCheck:Date.now(),blocked:''});return;}
    }
    const transient=/timeout|timed out|fetch failed|temporar|HTTP (?:429|50[0234])|unavailable|econnreset/i.test(failed.get('error')||'');
    if(transient && safeToRetryOutbound(failed.data()||{}) && failed.get('budgetSettled') &&
       (fresh.retryCount||0)<2 && failed.get('workflow.revision')===revision && s.mode==='automatic'){
      await item.ref.update({retryCount:(fresh.retryCount||0)+1,nextCheck:Date.now()+120000});
      const result=await retryOutboundMessage(db,actor,row.conversationId,failed.id,failed.get('failureId'));
      if(result.requeued){await item.ref.update({blocked:'',reason:'Reluare după o eroare temporară anterioară expedierii.'});return;}
    }
  }
  const failedContract=contract?.get('status')==='failed';
  const resetRequest=failedContract && fresh.rlv==='requested';
  const reason=errors[0] || failed?.get('error') || '';
  const tick=Date.now();
  const delay=status==='failed'||fresh.closed||fresh.excluded ? 86400000 :
    fresh.pendingDocument || fresh.documentNotice || fresh.awaitingWindow || errors.length?60000:
    acceptedAt && tick-Date.parse(acceptedAt)>86400000?3600000:60000;
  const updates={state:status,acceptedAt,externalId,reason,syncBlocked:historyError,
    ...(reply && fresh.replyJob===reply.id && fresh.replyState!=='draft'?{replyState:reply.get('status')}:{}),
    ...(contract?.get('status') && fresh.contractJob===contract.id?{contractStatus:contract.get('status')}:{}),
    ...(reminder?.get('status') && fresh.followJob===reminder.id?{followStatus:reminder.get('status')}:{}),
    ...(resetRequest?{rlv:null}:{}),
    settledMicros:job.get('settledAmountMicros') || 0,currency:job.get('estimate.currency') || '',
    nextCheck:Math.min(tick+delay,fresh.followAt>tick?fresh.followAt:Infinity,fresh.nextCheck>tick?fresh.nextCheck:Infinity)};
  await db.runTransaction(async tx=>{
    const current=await tx.get(item.ref);
    if(current.get('replyId')!==fresh.replyId || current.get('documentVersion')!==fresh.documentVersion ||
       current.get('rlv')!==fresh.rlv || current.get('contractJob')!==fresh.contractJob)return;
    tx.update(item.ref,updates);
    if(resetRequest && current.get('rlv')==='requested')tx.update(favoriteRef(db,actor.agencyId,item.id),{whatsappRlv:null});
  });
  if(failed && !fresh.closed && !fresh.excluded && (failed.id!==fresh.replyJob || fresh.replyState!=='draft'))
    await intervention(db,actor,item.ref,failed.get('status')==='unknown'?'Expediere incertă. Verifică mesajul în WhatChimp înainte de retrimitere.':
      'Mesaj nelivrat. Verifică motivul în Inbox înainte de reluare.');
  if(!acceptedAt || s.paused || fresh.closed || fresh.human || fresh.paused || fresh.excluded)return;
  // Receipt API outages never block an already ingested answer. History failures fence dispatch separately.
  await reviewReply(db,actor,item.ref,{...fresh,...updates},s,revision);
  const latest=(await item.ref.get()).data()!;
  if(latest.pendingDocument && latest.decision==='collaborates' && latest.termsAcceptedAt && latest.contractSentAt && !latest.human && !latest.closed)
    await processPlan(db,actor,item.ref,latest,s.vision);
  await scheduleNext(db,actor,item.ref,s,revision);
  if(fresh.failures)await item.ref.update({failures:0});
}

export async function runAgency(db:Firestore,agencyId:string,deadline=Infinity) {
  const root = workspace(db,agencyId);
  const config = await root.get();
  if (!config.get('settings') || isDemoAgencyId(agencyId)) return;
  const s = settingsSchema.parse(config.get('settings'));
  const revision = config.get('revision');
  const actor = {agencyId,uid:s.agentId};
  const pilot=config.get('whatChimp.mode')==='test';
  const sender=s.connectionId && await agencyCollection(db,agencyId,'channelConnections').doc(s.connectionId).get();
  if (!pilot && sender && sender.get('provider')==='whatchimp' &&
      (config.get('whatChimp.mode')!=='live' || config.get('whatChimp.connectionId')!==s.connectionId)) {
    await root.update({lastRun:nowIso(),nextRun:Date.now()+60000});
    return;
  }
  if (!pilot && !s.paused && s.collect && !(config.get('nextSelection')>Date.now())) await collectOne(db,actor,s,revision);
  const pending = pilot ? await root.collection('items').where('id','==',config.get('whatChimp.listingId')).limit(1).get()
    : await root.collection('items').where('nextCheck','<=',Date.now()).orderBy('nextCheck').limit(15).get();
  for (const item of pending.docs) {
    if (Date.now()>=deadline) break;
    try {
      if (testListing(item.id) && (!pilot || item.id!==config.get('whatChimp.listingId'))) {
        await item.ref.update({nextCheck:Date.now()+86400000});continue;
      }
      if (pilot && (!item.get('test') || s.paused || item.get('nextCheck')>Date.now())) continue;
      const profile = await db.collection('users').doc(item.get('uid')).get();
      if (!activeMember(profile.data(),agencyId)) throw new Error('Acces revocat. Verifică responsabilul.');
      const responsible={agencyId,uid:profile.id,role:profile.get('role')};
      if (item.get('jobId')) await monitor(db,responsible,item,s,revision);
      else if (!s.paused && !item.get('paused') && !item.get('excluded') && !item.get('closed'))
        await processItem(db,responsible,item.ref,s,revision);
      else await item.ref.update({nextCheck:Date.now()+300000});
    } catch (error) {
      const failures=(item.get('failures')||0)+1;
      if(failures>=3 && item.get('jobId'))await intervention(db,{agencyId,uid:item.get('uid')},item.ref,
        'Conversație blocată după trei încercări. Verifică Inbox și configurația WhatChimp.');
      await item.ref.update({failures,reason:error instanceof Error ? error.message.slice(0,240):'Verifică prospectul.',
        nextCheck:Date.now()+Math.min(3600000,60000*2**Math.min(failures,6)),...(item.get('jobId') ? {}:{state:'error'})});
    }
  }
  await root.update({lastRun:nowIso(),error:'',nextRun:Date.now()+30000,backlog:pending.size,
    lagSeconds:pending.empty?0:Math.max(0,Math.floor((Date.now()-pending.docs[0].get('nextCheck'))/1000))});
}

export async function drainProspecting(db:Firestore) {
  const deadline=Date.now()+20000;
  await drainWhatChimp(db,deadline);
  const ready = await db.collection('whatsappProspecting').where('nextRun','<=',Date.now()).orderBy('nextRun').limit(8).get();
  for (const config of ready.docs) {
    if (Date.now()>=deadline) break;
    try { await runAgency(db,config.id,deadline); }
    catch (error) { await config.ref.update({nextRun:Date.now()+120000,error:error instanceof Error ? error.message.slice(0,240):'Verifică setările.'}); }
  }
}
