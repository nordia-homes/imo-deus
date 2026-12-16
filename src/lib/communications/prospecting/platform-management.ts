import type {Firestore} from 'firebase-admin/firestore';
import {z} from 'zod';
import {createHmac} from 'node:crypto';
import type {Actor} from '../model';
import {agencyCollection,CommunicationError,nowIso} from '../server';
import {seal,stableId,secretMatches} from '../crypto';
import {connectionToken} from '../meta';
import {activeMember} from './routing';
import {channels,channelId,normalizePlatformTemplate,platform,platformKey} from './platform';

export function signedEvent(raw:string,headers:Headers,secret:string){
  const id=headers.get('webhook-id'),ts=headers.get('webhook-timestamp')||'';
  if(!id||!/^\d+$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300||!secret.startsWith('whsec_'))return false;
  const digest=createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(id+'.'+ts+'.'+raw).digest('base64');
  return (headers.get('webhook-signature')||'').split(' ').some(s=>secretMatches(s,'v1,'+digest));
}

async function managed(db:Firestore,actor:Actor,id:string){
  if(!/^[a-f0-9]{64}$/.test(id))throw new CommunicationError('Alege numărul conectat.');
  const ref=agencyCollection(db,actor.agencyId,'channelConnections').doc(id);
  const [user,root,sender]=await Promise.all([db.collection('users').doc(actor.uid).get(),db.collection('whatsappProspecting').doc(actor.agencyId).get(),ref.get()]);
  if(!activeMember(user.data(),actor.agencyId)||user.get('role')!==actor.role||
    !(actor.role==='admin'||actor.role==='agent'&&sender.get('configuredBy')===actor.uid)||
    root.get('whatChimp.connectionId')!==id||sender.get('provider')!=='whatchimp')
    throw new CommunicationError('Doar responsabilul conexiunii poate modifica aceste setări.',403);
  const {connection,token}=await connectionToken(db,actor,id,'templates');
  if(!channelId.test(connection.externalId)||!platformKey(token))throw new CommunicationError('Este necesar un canal din noua platformă WhatChimp.',409);
  return {ref,root,channel:connection.externalId,token};
}
export async function checkSavedAccount(db:Firestore,actor:Actor,id:string){
  const {channel,token}=await managed(db,actor,id);
  const match=(await channels(token)).find(c=>c.phoneId===channel);
  if(!match)throw new CommunicationError('Cheia salvată nu mai are acces la acest număr. Actualizează cheia.',409);
  const ref=db.collection('communicationSecrets').doc(id);
  const record=await ref.get();
  const endpoint=record.get('endpointId');
  const ep=endpoint?await platform(token,'/webhook_endpoints/'+endpoint):null;
  const url=(process.env.APP_BASE_URL||'').replace(/\/$/,'')+'/api/webhooks/whatchimp?connection='+id;
  return {checkedAt:nowIso(),savedAt:record.get('verifiedAt')||null,phone:match.display,
    hook:Boolean(ep&&ep.url===url&&ep.status==='on'&&ep.channels?.includes(channel)&&record.get('signingSecret')&&
      ['message.incoming','message.outgoing','message.delivered','message.read','message.failed'].every(k=>ep.events?.includes(k)))};
}
export async function provisionHook(db:Firestore,actor:Actor,id:string){
  const {ref,root,channel,token}=await managed(db,actor,id);
  const secrets=db.collection('communicationSecrets').doc(id);
  const current=await secrets.get();
  const url=(process.env.APP_BASE_URL||'').replace(/\/$/,'')+'/api/webhooks/whatchimp?connection='+id;
  if(!/^https:\/\/[^/?#@]+\/api\//.test(url))throw new CommunicationError('Lipsește adresa HTTPS a aplicației.',409);
  const prior=current.get('endpointId');
  const events=['message.incoming','message.outgoing','message.delivered','message.read','message.failed'];
  if(prior&&current.get('signingSecret')){
    const ep=await platform(token,'/webhook_endpoints/'+prior);
    if(ep.url!==url||ep.status!=='on'||!ep.channels?.includes(channel)||!events.every(e=>ep.events?.includes(e)))throw new CommunicationError('Verifică adresa, canalul și evenimentele webhookului ImoDeus în WhatChimp.',409);
    return {ready:true};
  }
  const ep=await platform(token,'/webhook_endpoints','POST',{url,name:'ImoDeus · WhatsApp',events,channels:[channel]},
    stableId('webhook',id,root.get('whatChimp.id')));
  if(!/^we_[a-zA-Z0-9]+$/.test(ep.id)||!ep.secret?.startsWith('whsec_')||ep.status!=='on'||ep.url!==url)
    throw new CommunicationError('WhatChimp nu a confirmat webhookul.',409);
  await db.runTransaction(async tx=>{
    const fresh=await tx.get(secrets);
    if(fresh.get('token')!==current.get('token'))throw new CommunicationError('Conexiunea a fost înlocuită.',409);
    tx.update(secrets,{endpointId:ep.id,signingSecret:seal(ep.secret)});
    tx.update(ref,{endpointId:ep.id});
  });
  return {ready:true};
}
export async function submitTemplate(db:Firestore,actor:Actor,body:unknown){
  const input=z.object({connectionId:z.string(),providerId:z.string().regex(/^tpl_[A-Za-z0-9]+$/).optional(),
    updatedAt:z.string().datetime({offset:true}).optional(),name:z.string().regex(/^[a-z][a-z0-9_]{1,99}$/),
    body:z.string().trim().min(1).max(1024).refine(v=>!/[{}]/.test(v))}).parse(body);
  const {channel,root,token}=await managed(db,actor,input.connectionId);
  let result;
  if(input.providerId){
    if(root.get('whatChimp.mode')!=='locked'||root.get('settings.paused')===false)
      throw new CommunicationError('Oprește testul și automatizările înainte să editezi șablonul.',409);
    const path='/templates/'+input.providerId;
    const t=await platform(token,path);
    if(t.id!==input.providerId||t.name!==input.name||!normalizePlatformTemplate(t,channel).editable||
      !input.updatedAt||t.updated_at!==input.updatedAt)
      throw new CommunicationError('Versiune schimbată, în verificare sau incompatibilă. Reîncarcă șabloanele.',409);
    result=await platform(token,path,'PATCH',{expected_updated_at:input.updatedAt,body:input.body});
  }else{
    result=await platform(token,'/templates','POST',{channel_id:channel,name:input.name,body:input.body,language:'ro',category:'marketing'},
      stableId('template',channel,input.name,input.body));
  }
  if(!result.id||result.name!==input.name)throw new CommunicationError('Sincronizează lista înainte de a reîncerca.',502);
  return {status:String(result.status).toUpperCase()};
}
const draftSchema=z.object({name:z.string().trim().max(100),body:z.string().trim().min(1).max(1024),
  providerId:z.string().regex(/^tpl_[A-Za-z0-9]+$/).optional(),updatedAt:z.string().max(50).optional()});
export async function templateDraft(db:Firestore,actor:Actor,body:any){
  const user=await db.collection('users').doc(actor.uid).get();
  if(!activeMember(user.data(),actor.agencyId)||!['admin','agent'].includes(actor.role||'')||user.get('role')!==actor.role)
    throw new CommunicationError('Acces refuzat.',403);
  const drafts=db.collection('whatsappProspecting').doc(actor.agencyId).collection('agents').doc(actor.uid).collection('templateDrafts');
  if(body.action==='listTemplates')return {drafts:(await drafts.orderBy('savedAt','desc').limit(100).get()).docs.map(d=>({...d.data(),id:d.id}))};
  const ref=body.id?drafts.doc(z.string().regex(/^[a-zA-Z0-9]{20}$/).parse(body.id)):drafts.doc();
  return db.runTransaction(async tx=>{
    const prev=await tx.get(ref);
    if(body.id&&(!prev.exists||!body.savedAt||prev.get('savedAt')!==body.savedAt))throw new CommunicationError('Schița s-a schimbat. Reîncarcă pagina.',409);
    if(body.action==='deleteTemplateDraft'){
      if(!body.id)throw new CommunicationError('Alege o schiță.');
      tx.delete(ref);return {deleted:true};
    }
    const value={...draftSchema.parse(body),savedAt:nowIso()};
    tx.set(ref,value);return {...value,id:ref.id};
  });
}
