import type { Firestore, DocumentData } from 'firebase-admin/firestore';
import { bucharestLocalToIso } from '@/lib/bucharest-time';
import { stableId } from '../crypto';
import type { Connection, Message } from '../model';
import { agencyCollection, ingestMessage, nowIso } from '../server';
import { connectionToken } from '../meta';
import { recordInboundOptOut } from '../optout';
import {importProviderPlan} from './rlv';
import {platform,platformKey,platformMessages} from './platform';
import { whatChimp } from './whatchimp';

export function messageTime(raw: string,zone='Europe/Bucharest') {
  const local = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d):(\d\d)$/.exec(raw);
  if (!local) return new Date(raw).toISOString();
  if(zone==='UTC')return new Date(raw.replace(' ','T')+'Z').toISOString();
  const iso = bucharestLocalToIso(local[1],local[2]);
  if (!iso) throw new Error('Oră WhatChimp invalidă.');
  return new Date(Date.parse(iso)+Number(local[3])*1000).toISOString();
}

export function whatChimpContent(raw:unknown) {
  let payload:any=raw;
  if(typeof raw==='string' && raw.trim().startsWith('{') && raw.length<=64000) {
    try {payload=JSON.parse(raw);} catch {payload=raw;}
  }
  if(!payload || typeof payload!=='object') return {text:String(payload || '').slice(0,4000),attachments:[]};
  const media=payload.document || payload.image;
  const type=payload.document?'document':payload.image?'image':String(payload.type || '');
  const attachment=['document','image'].includes(type);
  // Only surface attachment metadata. The provider may return external URLs which must not be fetched blindly.
  const text=payload.button?.text || payload.interactive?.button_reply?.title || payload.interactive?.list_reply?.title ||
    payload.text?.body || (typeof payload.text==='string'?payload.text:'') || media?.caption || payload.caption || '';
  return {text:String(text).slice(0,4000),attachments:attachment?[{type,name:String(media?.filename || payload.filename || type).slice(0,160)}]:[]};
}

export function messageStatus(value: string): Message['status'] | undefined {
  if (value === 'sent') return 'accepted';
  if (['read','failed','delivered'].includes(value)) return value as Message['status'];
}

export async function syncWhatChimp(db: Firestore, agencyId: string, connectionId: string, phone: string) {
  const {connection,token} = await connectionToken(db,{agencyId},connectionId,'templates');
  if (connection.provider !== 'whatchimp' || !/^\d{8,15}$/.test(phone)) throw new Error('Identitate WhatChimp invalidă.');
  const ref = agencyCollection(db,agencyId,'conversations').doc(stableId(connectionId,phone));
  const before = await ref.get();
  const config=await db.collection('whatsappProspecting').doc(agencyId).get();
  const since = before.get('providerCursor') || connection.updatedAt;
  const zone=config.get('settings.historyZone') || 'Europe/Bucharest';
  const recentAfter=new Date(Math.max(Date.parse(connection.updatedAt),Date.parse(since)-86400000)).toISOString();
  let complete=false;
  const messages: DocumentData[] = [];
  if(platformKey(token)){
    messages.push(...await platformMessages(token,connection.externalId,phone,recentAfter));complete=true;
  }else for (let offset=1; offset<=4951; offset+=50) {
    const result = await whatChimp(token,'get/conversation',{phone_number_id:connection.externalId,phone_number:phone,limit:'50',offset:String(offset)});
    if (!Array.isArray(result.message)) throw new Error('Istoric WhatChimp invalid.');
    const page = result.message.map((row:DocumentData)=>({...row,at:messageTime(row.conversation_time,zone)}));
    messages.push(...page);
    if(page.length<50){complete=true;break;}
    if(page.length>50 || (offset>1 && page[0]?.wa_message_id===messages[0]?.wa_message_id))
      throw new Error('Paginare WhatChimp neconfirmată. Verifică ordinea mesajelor.');
  }
  if(!complete)throw new Error('Istoric extins. Verifică sincronizarea conversației.');
  messages.sort((a,b)=>a.at.localeCompare(b.at));
  for (const row of messages) {
    if (!row.wa_message_id || !row.sender) continue;
    const inbound = row.sender === 'subscriber';
    const externalId = String(row.wa_message_id);
    const parsed=whatChimpContent(row.message_content);
    const attachments=parsed.attachments;
    const text=inbound?parsed.text:parsed.text.replace(/https:\/\/[^\s]+(?:X-Goog-Signature=|releveu#)\S+/gi,'[link privat]');
    const live=row.at>=recentAfter && row.at>=connection.updatedAt;
    if(!live && before.get('providerCursor') && row.at<since && !inbound)continue;
    const event = {channel:'whatsapp' as const,accountId:connection.externalId,participantId:phone,externalId,text,
      createdAt:row.at,attachments,imported:!live,direction:inbound?'received' as const:'sent' as const,
      ...(row.reply_to ? {replyTo:String(row.reply_to)}:{})};
    await recordInboundOptOut(db,connection,event);
    await ingestMessage(db,connection,event);
    if(inbound && live && attachments.length && config.get('settings.uploads') && before.get('prospectItemId')){
      const listingId=before.get('prospectItemId');
      await importProviderPlan(db,{agencyId,listingId,uid:before.get('assigneeId'),conversationId:ref.id,phone,expires:Date.now()+60000},
        row.message_content,externalId,platformKey(token)?token:undefined).catch(async()=>{
          await config.ref.collection('items').doc(listingId).update({mediaError:'Fișierul nu a putut fi preluat. Folosește linkul securizat.'});
        });
    }
    if (!inbound) {
      const status = messageStatus(row.message_status);
      if (status) await ingestMessage(db,connection,{...event,status});
      if (row.sender !== 'bot' && !event.imported && row.at>=since) {
        const mapping = await db.collection('communicationMessageMappings').doc(stableId(connectionId,externalId)).get();
        const message = mapping.get('messageId') && await ref.collection('messages').doc(mapping.get('messageId')).get();
        if (message && message.get('origin')==='native') await ref.update({humanTakeover:true});
      }
    }
  }
  if (messages.length && (await ref.get()).exists) {
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref);
      if(current.exists && (current.get('providerCursor')||since)<messages.at(-1)!.at)
        tx.update(ref,{providerCursor:messages.at(-1)!.at});
    });
  }
  await agencyCollection(db,agencyId,'channelConnections').doc(connectionId).update({
    lastSyncAt:nowIso(),...(messages.some(m=>m.sender==='subscriber' && m.at>=connection.updatedAt)?
      {'capabilities.receive':{status:'active',reason:'Mesaj primit confirmat prin API WhatChimp.'}}:{}),
  });
}

export async function checkReceipt(db: Firestore, connection: Connection, phone:string, externalId:string) {
  const {token} = await connectionToken(db,connection,connection.id,'templates');
  if(platformKey(token)){
    if(!/^msg_[a-zA-Z0-9]+$/.test(externalId))return;
    const m=await platform(token,'/messages/'+externalId);
    if(m.id!==externalId||m.channel?.id!==connection.externalId||m.direction!=='outgoing')return;
    const status=messageStatus(m.status);
    if(status)await ingestMessage(db,connection,{channel:'whatsapp',accountId:connection.externalId,participantId:phone,
      externalId,direction:'sent',text:'',createdAt:nowIso(),status,attachments:[]});
    return;
  }
  const result = await whatChimp(token,'get/message-status',{whatsapp_bot_id:connection.botId!,wa_message_id:externalId});
  const status = messageStatus(result.message?.message_status);
  if (status) await ingestMessage(db,connection,{channel:'whatsapp',accountId:connection.externalId,participantId:phone,
    externalId,direction:'sent',text:'',createdAt:nowIso(),status,attachments:[]});
}

export async function drainWhatChimp(db: Firestore,deadline=Infinity) {
  const due = await db.collection('whatChimpSync').where('due','<=',Date.now()).orderBy('due').limit(12).get();
  for (const event of due.docs) {
    if (Date.now()>=deadline) break;
    const row = event.data();
    try {
      await syncWhatChimp(db,row.agencyId,row.connectionId,row.phone);
      await event.ref.delete({lastUpdateTime:event.updateTime});
    } catch {
      const attempts = (row.attempts || 0)+1;
      await event.ref.update({attempts,due:Date.now()+Math.min(3600000,60000*2**Math.min(attempts,6))},
        {lastUpdateTime:event.updateTime}).catch(()=>undefined);
    }
  }
}
