import type { Firestore, DocumentData } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { stableId } from '../crypto';
import { connectionToken } from '../meta';
import { CommunicationError, agencyCollection, nowIso } from '../server';
import { bodyParameterCount, renderTemplateBody } from '../templates';
import { whatsappRate } from '../outbound';
import type { Actor } from '../model';
import { asksCollaboration } from './collaboration';
import { deliveryAllowed, favoriteRef, listingRef, type Gate } from './isolation';
import { whatChimpTemplates } from './whatchimp';
import { phoneClaim, previousContact, workspace } from './dispatch';
import { defaults, settingsSchema, type Settings } from './settings';
import { activeMember } from './routing';
import {effectiveLimit,wcBudget} from './account';
import { planScannerReady } from './plan-scanner';

const testTitle='TEST ImoDeus · apartament fictiv cu două camere';
const phoneSchema=z.string().trim().max(28).transform(value=>value.replace(/[\s.()-]/g,''))
  .refine(value=>/^(?:\+40|0040|40|0)7\d{8}$/.test(value),'Introdu un singur număr mobil românesc de test.')
  .transform(value=>'40'+value.slice(-9));

function testSettings(actor:Actor,input:DocumentData) {
  const {connectionId,template,language,variables,mode,uploads,vision,historyZone}=input;
  return settingsSchema.parse({connectionId,template,language,variables,agentId:actor.uid,
    mode:z.enum(['assisted','automatic']).parse(mode),paused:true,collect:false,send:true,
    start:'00:00',end:'23:59',reminders:0,approvedFee:'2%',uploads,vision,historyZone});
}

export async function pilotChecks(db:Firestore,actor:Actor,s:Settings,phone:string) {
  if(!['admin','agent'].includes(actor.role||''))throw new CommunicationError('Acces refuzat.',403);
  const checks:{label:string;ok:boolean;optional:boolean}[]=[];
  const add=(label:string,ok:boolean,optional=false)=>checks.push({label,ok,optional});
  const sender=agencyCollection(db,actor.agencyId,'channelConnections').doc(s.connectionId);
  const [conn,progress,secret]=await Promise.all([sender.get(),db.collection('communicationWorkerProgress').doc('prospecting').get(),
    db.collection('communicationSecrets').doc(s.connectionId).get()]);
  if(actor.role!=='admin'&&conn.get('configuredBy')!==actor.uid)throw new CommunicationError('Conexiunea este gestionată de alt coleg.',403);
  const currency=conn.get('currency');
  const connected=conn.get('provider')==='whatchimp' && conn.get('status')==='connected' &&
    conn.get('agencyId')===actor.agencyId && Boolean(conn.get('botId') && (String(conn.get('externalId')).startsWith('ch_')?secret.get('signingSecret')&&secret.get('endpointId'):secret.get('webhookHash')));
  add('Conexiune WhatChimp și webhook configurat',connected);
  add('Cheie de criptare disponibilă',Boolean(process.env.META_TOKEN_ENCRYPTION_KEY || process.env.TOKEN_ENCRYPTION_KEY));
  add('Adresă HTTPS pentru PDF-ul demonstrativ',/^https:\/\/[^/?#@\s]+\/?$/.test(process.env.APP_BASE_URL||''));
  add('Procesarea mesajelor a rulat în ultimele 5 minute',progress.get('at')>Date.now()-300000);
  add('Cheie OpenAI pentru întrebările libere',Boolean(process.env.OPENAI_API_KEY));
  let preview='';
  if(connected)try{
    const {connection,token}=await connectionToken(db,actor,s.connectionId,'templates');
    const template=(await whatChimpTemplates(connection.externalId,token)).find(t=>
      t.name===s.template && t.language===s.language && t.category==='MARKETING' && t.status==='APPROVED');
    if(template && bodyParameterCount(template)===s.variables.length && s.variables.every(key=>key==='title') && s.variables.length<=1) {
      const body=renderTemplateBody(template,s.variables.map(()=>testTitle));
      if(body && asksCollaboration(body))preview=body;
    }
  }catch{ /* Absence of a verified template blocks activation. */ }
  add('API accesibil și invitație aprobată, fără variabile sau cu titlul în {{1}}',Boolean(preview));
  const [marketing,service]=await Promise.all(['marketing','service'].map(category=>
    whatsappRate(db,category,phone,currency,category==='service','whatchimp').catch(()=>null)));
  add('Tarif pentru invitația inițială',Boolean(marketing));
  add('Tarif pentru răspunsurile din conversație',Boolean(service));
  const [budget,config]=await Promise.all([wcBudget(db,actor.agencyId).get(),workspace(db,actor.agencyId).get()]);
  const free=effectiveLimit(config.data(),budget.data(),currency)-(budget.get('reservedMicros')||0)-(budget.get('spentMicros')||0);
  add('Bugetul este în EUR și corespunde contului',currency==='EUR');
  add('Buget pentru invitație și primul răspuns',Boolean(marketing && service && free>=marketing.amountMicros+service.amountMicros));
  add('Antivirus ImoDeus pentru încărcarea privată a RLV',await planScannerReady(),!s.uploads);
  add('Mesaj primit confirmat prin istoricul WhatChimp',conn.get('capabilities.receive.status')==='active',true);
  const session=config.get('whatChimp.id');
  for(const direction of ['incoming','outgoing']){
    add(direction==='incoming'?'Webhook de primire confirmat în acest test':'Webhook de trimitere confirmat în acest test',
      Boolean(session && conn.get('testWebhook_'+direction)===stableId(session,s.connectionId,phone)),true);
  }
  if(s.vision && process.env.K_REVISION){
    const diagnostics=await db.collection('communicationWorkerProgress').doc('whatChimpDocuments').get();
    add('Probă de stocare, acces temporar și OCR finalizată',diagnostics.get('revision')===process.env.K_REVISION && diagnostics.get('ready')===true);
  }
  return {checks,preview,ready:checks.every(c=>c.ok||c.optional),amount:marketing?.amountMicros,currency:currency||''};
}

export async function pilotAction(db:Firestore,actor:Actor,body:DocumentData) {
  if(!['admin','agent'].includes(actor.role||'') || body.action==='allowLive'&&actor.role!=='admin')throw new CommunicationError('Acces administrator necesar.',403);
  const {agencyId,uid}=actor;
  const root=workspace(db,agencyId);
  const prepare=body.action==='prepareTest';
  const live=body.action==='allowLive';
  const phone=prepare || body.action==='checkTest'?phoneSchema.parse(body.phone):'';
  const s=prepare || body.action==='checkTest'?testSettings(actor,body.settings||{}):null;
  if(s) {
    const result=await pilotChecks(db,actor,s,phone);
    if(!prepare)return result;
    if(!result.ready || body.preview!==result.preview)throw new CommunicationError('Verifică din nou condițiile și textul invitației.',409);
    if(body.confirmed!==true || phone!==phoneSchema.parse(body.repeat))
      throw new CommunicationError('Confirmă că ambele numere coincid și că ai acordul pentru test.');
  }
  return db.runTransaction(async tx=>{
    const [config,member]=await Promise.all([tx.get(root),tx.get(db.collection('users').doc(uid))]);
    if(!activeMember(member.data(),agencyId) || member.get('role')!==actor.role)throw new CommunicationError('Acces revocat.',403);
    const current=config.get('settings') || defaults;
    if(actor.role!=='admin' && (config.get('whatChimp.mode')==='live'||!prepare&&config.get('whatChimp.uid')!==uid))
      throw new CommunicationError('Acest test nu îți aparține.',403);
    const gate=config.get('whatChimp') as Gate|undefined;
    if(!current.paused || body.version!==(config.get('version')||''))throw new CommunicationError('Oprește automatizările și actualizează pagina.',409);
    const version=randomUUID(),updatedAt=nowIso(),at=Date.now();
    const base={version,updatedAt,updatedBy:uid,nextRun:at,revision:randomUUID()};
    if(prepare && s) {
      if(gate?.mode==='test')throw new CommunicationError('Închide testul anterior.',409);
      const {connectionId}=s;
      const sender=await tx.get(agencyCollection(db,agencyId,'channelConnections').doc(connectionId));
      if(actor.role!=='admin' && (sender.get('configuredBy')!==uid||config.get('whatChimp.connectionId')!==connectionId))throw new CommunicationError('Acces refuzat.',403);
      if(sender.get('provider')!=='whatchimp'||sender.get('status')!=='connected'||sender.get('agencyId')!==agencyId)
        throw new CommunicationError('Alege o conexiune WhatChimp activă.');
      const conversationId=stableId(connectionId,phone);
      const consents=agencyCollection(db,agencyId,'communicationConsents');
      const [claim,chat,consent,all]=await Promise.all([tx.get(phoneClaim(db,agencyId,phone)),
        tx.get(agencyCollection(db,agencyId,'conversations').doc(conversationId)),
        tx.get(consents.doc(stableId(connectionId,phone,'marketing'))),tx.get(consents.doc(stableId(connectionId,phone,'all')))]);
      if(claim.exists || chat.exists || consent.exists || all.exists || await previousContact(db,tx,agencyId,phone))
        throw new CommunicationError('Alege un număr de test nou, fără istoric, refuz sau acord anterior în ImoDeus.',409);
      const listingId='wc-test-'+version;
      const whatChimp:Gate={mode:'test',id:version,phone,listingId,uid,connectionId};
      const listing={id:listingId,test:true,title:testTitle,location:'București · exemplu',source:'test',price:'100 000 EUR',
        transactionType:'sale',propertyType:'apartment',postedAt:at,roomsValue:2,areaValue:55,link:'',image:''};
      const local='0'+phone.slice(2);
      tx.create(listingRef(db,agencyId,listingId),listing);
      tx.create(favoriteRef(db,agencyId,listingId),{test:true,ownerPhone:local,isFavoriteActive:true,reservedByAgentId:uid});
      tx.create(root.collection('items').doc(listingId),{...listing,uid,phone:local,score:0,reasons:{},matches:0,
        addedToProspects:true,addedAt:at,nextCheck:at,state:'selected',requestId:randomUUID(),assignment:'Test izolat'});
      const receipt={conversationId,connectionId,ownerListingId:listingId,externalParticipantId:phone,agencyId,
        purpose:'marketing',status:'granted',source:'whatchimp-test',testId:version,recordedBy:uid,recordedAt:updatedAt};
      tx.create(consent.ref,receipt);
      tx.create(consent.ref.collection('history').doc(version),receipt);
      tx.set(root,{...base,settings:{...s,agencyName:current.agencyName||s.agencyName,approvedFee:config.get('whatChimpProfile')&&current.approvedFee||'2%'},whatChimp,beforeTest:current,testPreview:body.preview},{mergeFields:[...Object.keys(base),'settings','whatChimp','beforeTest','testPreview']});
    } else {
      if(live && (gate?.mode==='test' || body.confirmation!=='PRODUCȚIE' || !gate?.connectionId))
        throw new CommunicationError('Confirmă separat activarea pentru proprietari reali.',409);
      if(!live && (body.action!=='closeTest' || gate?.mode!=='test'))throw new CommunicationError('Test indisponibil.',409);
      if(!gate)throw new CommunicationError('Conectează WhatChimp.');
      if(live && !await deliveryAllowed(db,agencyId,{...gate,mode:'live'},tx))
        throw new CommunicationError('Expedierile către proprietari reali sunt blocate pe server.',403);
      if(gate.mode==='test') {
        const consent=await tx.get(agencyCollection(db,agencyId,'communicationConsents').doc(stableId(gate.connectionId,gate.phone!,'marketing')));
        if(consent.get('testId')===gate.id && consent.get('status')==='granted'){
          tx.update(consent.ref,{status:'expired',endedAt:updatedAt});
          tx.create(consent.ref.collection('history').doc(version),{status:'expired',endedAt:updatedAt,recordedBy:uid});
        }
        tx.update(root.collection('items').doc(gate.listingId!),{closed:true,excluded:true,paused:true,consent:false,nextCheck:at+86400000});
      }
      const restored=gate.mode==='test'?config.get('beforeTest'):current;
      tx.update(root,{...base,whatChimp:{id:version,mode:live?'live':'locked',connectionId:gate.connectionId},
        settings:{...restored,paused:true,collect:false,send:false,mode:'off'},beforeTest:null,testPreview:null});
    }
    tx.create(root.collection('versions').doc(version),{...base,action:body.action,connectionId:s?.connectionId||gate!.connectionId});
    return {saved:true,version};
  });
}
