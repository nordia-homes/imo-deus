import type { Firestore, DocumentData } from 'firebase-admin/firestore';
import {discoverBots} from './discovery';
import {activeMember} from './routing';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { seal, stableId } from '../crypto';
import type { Actor, Connection } from '../model';
import type { WhatsAppTemplate } from '../templates';
import { agencyCollection, CommunicationError, nowIso } from '../server';

export class ProviderRejected extends Error {}
export async function whatChimp(token: string, operation: string, values: Record<string,string>) {
  const response = await fetch('https://app.whatchimp.com/api/v1/whatsapp/' + operation, {
    method:'POST', body:new URLSearchParams({apiToken:token,...values}),
    cache:'no-store', redirect:'error', signal:AbortSignal.timeout(12000),
  });
  if (response.status === 401 || response.status === 403) throw new ProviderRejected('Verifică autorizarea WhatChimp.');
  if (!response.ok) throw new Error('WhatChimp HTTP ' + response.status);
  const result = await response.json();
  if(operation==='template/list'&&String(result?.status)==='0'&&/^no (?:message )?templates? (?:found|available)\.?$/i.test(String(result?.message).trim()))return {status:1,message:[]};
  if (String(result?.status) === '0') throw new ProviderRejected('WhatChimp a respins cererea. Verifică abonamentul, parametrii și șablonul.');
  if (String(result?.status) !== '1') throw new Error('Răspuns WhatChimp neconfirmat.');
  return result;
}

export function parseTemplates(message: unknown): WhatsAppTemplate[] {
  if(message===null||message===''||message===undefined)return [];
  const rows = z.array(z.object({
    template_name:z.string(),locale:z.string(),status:z.string(),body_content:z.string().nullish(),
    category:z.string().nullish(),header_type:z.string().nullish(),
  })).parse(Array.isArray(message) ? message : [message]);
  return rows.map(t => ({
    name:t.template_name,language:t.locale,status:t.status.toUpperCase(),
    category:(t.category || 'MARKETING').toUpperCase(),
    components:[{type:'BODY',text:t.body_content || ''},
      ...(!t.body_content || t.header_type?.toLowerCase() === 'media' ? [{type:'UNSUPPORTED'}] : [])],
  }));
}

export async function whatChimpTemplates(phoneId: string, token: string) {
  const result = await whatChimp(token,'template/list',{phone_number_id:phoneId});
  return parseTemplates(result.message);
}

export async function sendWhatChimp(connection: Connection, token: string, phone: string, input: DocumentData) {
  const values: Record<string,string> = {phone_number_id:connection.externalId,phone_number:phone};
  if (input.template) {
    values.template_name = input.template.name;
    values.language_code = input.template.language;
    input.template.parameters.forEach((value:string,index:number) => { values['variable'+(index+1)] = value; });
  } else values.message = input.text;
  const result = await whatChimp(token,'send',values);
  return z.string().min(1).parse(result.wa_message_id);
}

export async function connectWhatChimp(db: Firestore, actor: Actor, input: unknown) {
  if(!['admin','agent'].includes(actor.role||''))throw new CommunicationError('Acces refuzat.',403);
  const data = z.object({
    phoneId:z.string().regex(/^\d{1,32}$/),botId:z.string().regex(/^\d{1,32}$/),
    name:z.string().trim().min(1).max(100),currency:z.enum(['EUR','RON','USD']),
    token:z.string().trim().min(8).max(4096),discovered:z.boolean().default(false),
  }).parse(input);
  if(data.discovered || actor.role!=='admin'){
    const bots=await discoverBots(data.token);
    if(!bots.some(b=>b.botId===data.botId && (b.phoneId===data.phoneId || !b.phoneId && actor.role==='admin') &&
      (!b.currency || b.currency===data.currency)))throw new CommunicationError('Numărul, moneda sau botul nu corespund contului verificat.',409);
  }
  const templates = await whatChimpTemplates(data.phoneId,data.token).catch(()=>{throw new CommunicationError('Verifică accesul WhatChimp la șabloanele acestui număr.',409);});
  const id = stableId(actor.agencyId,'whatsapp',data.phoneId);
  const ref = agencyCollection(db,actor.agencyId,'channelConnections').doc(id);
  const owner = db.collection('communicationAccountOwners').doc(stableId('whatsapp',data.phoneId));
  const webhook = randomBytes(32).toString('hex');
  const active = {status:'active',reason:'WhatChimp'} as const;
  const connection: Connection = {
    id, agencyId:actor.agencyId, externalId:data.phoneId, botId:data.botId, name:data.name, currency:data.currency,
    channel:'whatsapp',provider:'whatchimp',updatedAt:nowIso(),status:'connected',
    capabilities:{send:active,templates:active,receive:{status:'configuration_required',reason:'Așteaptă primul webhook verificat.'}},
  };
  await db.runTransaction(async tx => {
    const root=db.collection('whatsappProspecting').doc(actor.agencyId);
    const config=await tx.get(root);
    if(config.get('whatChimp.mode')==='test' || config.get('settings.paused')===false)
      throw new CommunicationError('Oprește automatizările și închide testul înainte de reconectare.',409);
    const [existing,previous,member] = await Promise.all([tx.get(owner),tx.get(ref),tx.get(db.collection('users').doc(actor.uid))]);
    if(!activeMember(member.data(),actor.agencyId)||member.get('role')!==actor.role) throw new CommunicationError('Acces revocat.',403);
    if(actor.role!=='admin' && (config.get('whatChimpProfile.uid')&&config.get('whatChimpProfile.uid')!==actor.uid ||
      config.get('settings.agentId')&&config.get('settings.agentId')!==actor.uid || previous.exists && previous.get('configuredBy')!==actor.uid ||
      config.get('whatChimp.mode')==='live' || config.get('whatChimp.connectionId') && config.get('whatChimp.connectionId')!==id))
      throw new CommunicationError('Conexiunea agenției nu poate fi înlocuită de alt agent.',403);
    if (existing.exists && existing.get('agencyId') !== actor.agencyId) throw new CommunicationError('Numărul este deja asociat.',409);
    if (previous.get('status') === 'connected' && previous.get('provider') !== 'whatchimp')
      throw new CommunicationError('Reconciliază mesajele și deconectează mai întâi furnizorul curent.',409);
    tx.set(owner,{agencyId:actor.agencyId,connectionId:id,channel:'whatsapp',externalId:data.phoneId});
    tx.set(ref,{...connection,configuredBy:actor.uid});
    tx.set(root,{whatChimp:{id:randomBytes(16).toString('hex'),mode:'locked',connectionId:id},
      version:randomBytes(16).toString('hex')},{merge:true});
    tx.set(db.collection('communicationSecrets').doc(id),{agencyId:actor.agencyId,token:seal(data.token),webhookHash:stableId(webhook),verifiedAt:nowIso()});
  });
  return {id,webhook,templates:templates.length};
}
