import type {Firestore,DocumentData} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {agencyCollection,CommunicationError,nowIso} from '../server';
import type {Actor} from '../model';
import {settingsSchema,localTime} from './settings';
import {activeMember} from './routing';
import {testTemplateName} from './collaboration';

export const maxMonthlyMicros=150_000_000;
export const monthId=()=> 'wc-'+localTime(Date.now()).date.slice(0,7)+'-EUR';
export const wcBudget=(db:Firestore,agencyId:string)=>agencyCollection(db,agencyId,'communicationBudgets').doc(monthId());
export function effectiveLimit(config:DocumentData|undefined,budget:DocumentData|undefined,currency:string){
  const limit=config?.whatChimpProfile?.limitMicros??budget?.limitMicros??0;
  if(currency!=='EUR'||!Number.isSafeInteger(limit)||limit<0)return 0;
  return Math.min(maxMonthlyMicros,limit);
}
const schema=z.object({
  agencyName:z.string().trim().min(1).max(80),currency:z.enum(['EUR','USD','RON']),
  monthly:z.number().min(0).max(150).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-7),
  uploads:z.boolean(),vision:z.boolean(),template:z.string().max(200),language:z.string().min(1).max(20),
  variables:z.array(z.enum(['title','location','price','area','link'])).max(20),
  inviteReminder:z.string().max(200),planReminder:z.string().max(200),reopenTemplate:z.string().max(200),
  approvedFee:z.string().max(40)
});
export async function saveAccount(db:Firestore,actor:Actor,body:DocumentData){
  const input=schema.parse(body.profile);
  if(input.template===testTemplateName)throw new CommunicationError('Șablonul demonstrativ se folosește doar la test.');
  const {monthly,currency,...values}=input;
  const root=db.collection('whatsappProspecting').doc(actor.agencyId);
  const version=randomUUID(),limitMicros=Math.round(monthly*100)*10000;
  return db.runTransaction(async tx=>{
    const ref=wcBudget(db,actor.agencyId);
    const [config,member,budget]=await Promise.all([tx.get(root),tx.get(db.collection('users').doc(actor.uid)),tx.get(ref)]);
    if(!activeMember(member.data(),actor.agencyId)||member.get('role')!==actor.role)throw new CommunicationError('Acces revocat.',403);
    const prior=config.get('settings'),gate=config.get('whatChimp');
    if(prior?.paused===false || gate?.mode==='test'|| body.version!==(config.get('version')||''))throw new CommunicationError('Oprește testul și actualizează configurarea.',409);
    const sender=gate?.connectionId?await tx.get(agencyCollection(db,actor.agencyId,'channelConnections').doc(gate.connectionId)):null;
    const owner=sender?.get('configuredBy')||config.get('whatChimpProfile.uid')||prior?.agentId;
    if(actor.role!=='admin'&&(owner && owner!==actor.uid||gate?.mode==='live'))throw new CommunicationError('Conexiunea este gestionată de alt coleg.',403);
    if(sender?.exists && sender.get('currency')!==currency)throw new CommunicationError('Moneda diferă. Reconectează mai întâi expeditorul în moneda contului.',409);
    const used=(budget.get('spentMicros')||0)+(budget.get('reservedMicros')||0);
    if(limitMicros<used)throw new CommunicationError('Plafonul nu poate fi mai mic decât suma consumată și rezervată.',409);
    if(actor.role!=='admin'&&prior?.connectionId && prior.connectionId!==gate?.connectionId)throw new CommunicationError('Selectează mai întâi conexiunea WhatChimp în configurarea agenției.',409);
    const settings=settingsSchema.parse({...prior,...values,agentId:prior?.agentId||actor.uid,paused:true,connectionId:gate?.connectionId||''});
    const profile={limitMicros,currency,uid:owner||actor.uid,updatedAt:nowIso()};
    tx.set(ref,{limitMicros,currency:'EUR'},{merge:true});
    tx.set(root,{settings,whatChimpProfile:profile,version,revision:version,updatedAt:profile.updatedAt,updatedBy:actor.uid},{mergeFields:['settings','whatChimpProfile','version','revision','updatedAt','updatedBy']});
    tx.create(root.collection('versions').doc(version),{action:'account',uid:actor.uid,limitMicros,currency,at:profile.updatedAt});
    return {saved:true,version};
  });
}
export async function accountOverview(db:Firestore,actor:Actor,config:DocumentData){
  const [budget,rates,diagnostics,progress]=await Promise.all([wcBudget(db,actor.agencyId).get(),db.collection('whatChimpRates').where('prefix','==','40').get(),
    db.collection('communicationWorkerProgress').doc('whatChimpDocuments').get(),db.collection('communicationWorkerProgress').doc('prospecting').get()]);
  const currency=config.whatChimpProfile?.currency||'EUR',now=nowIso();
  const valid=['marketing','service'].map(cat=>rates.docs.filter(r=>r.get('currency')===currency&&r.get('category')===cat&&r.get('validFrom')<=now&&r.get('validUntil')>now).sort((a,b)=>String(b.get('validFrom')).localeCompare(a.get('validFrom')))[0]);
  const until=valid.every(Boolean)?valid.map(r=>r.get('validUntil')).sort()[0]:null;
  return {currency,configured:Boolean(config.whatChimpProfile),monthly:(config.whatChimpProfile?.limitMicros??maxMonthlyMicros)/1e6,
    used:((budget.get('spentMicros')||0)+(budget.get('reservedMicros')||0))/1e6,until,
    processing:progress.get('at')>Date.now()-300000,documents:diagnostics.get('revision')===process.env.K_REVISION&&diagnostics.get('ready')===true};
}
