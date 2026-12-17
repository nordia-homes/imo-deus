import {prospectOrigins} from '@/lib/owner-listings/prospect-origin';
import type { Firestore, DocumentData } from 'firebase-admin/firestore';
import { z } from 'zod';
import { costing, returnsReport, verifiedRows } from './finance';
import { workspace } from './dispatch';
import { localTime } from './settings';
import { bucharestLocalToIso } from '@/lib/bucharest-time';
import { CommunicationError } from '../server';

export function pipeline(rows:DocumentData[]) {
  const contacted = new Map<string,DocumentData>();
  const costs:Record<string,number>={};
  let aiCostUSD=0;
  for (const row of rows) {
    aiCostUSD+=Number(row.aiCostUSD || 0);
    if (row.settledMicros && row.currency) costs[row.currency]=(costs[row.currency] || 0)+row.settledMicros/1000000;
    if (row.acceptedAt && row.phone) contacted.set(row.phone,row);
  }
  const people=[...contacted.values()];
  const replies=people.filter(r=>r.lastReply).length;
  return {directCalls:rows.filter(r=>r.directCallAt).length,selected:rows.length,contacted:people.length,delivered:people.filter(r=>['read','delivered'].includes(r.state)).length,
    read:people.filter(r=>r.state==='read').length,replies,rate:people.length?Math.round(1000*replies/people.length)/10:null,
    interested:people.filter(r=>['interes','condiționat','acceptă'].includes(r.intent)).length,
    accepted:people.filter(r=>r.decision==='collaborates').length,
    declined:people.filter(r=>r.decision==='does_not_collaborate').length,
    pendingDecision:people.filter(r=>!r.decision||r.decision==='pending').length,
    draftsSent:people.filter(r=>r.contractSentAt && !['failed','unknown'].includes(r.contractStatus)).length,
    draftsDelivered:people.filter(r=>['read','delivered'].includes(r.contractStatus)).length,
    draftFailures:people.filter(r=>['failed','unknown'].includes(r.contractStatus)).length,
    escalations:people.filter(r=>r.human || r.blocked).length,reminders:people.reduce((sum,r)=>sum+(r.followCount||0),0),
    rlvComplete:people.filter(r=>r.rlv==='complete').length,rlvPartial:people.filter(r=>r.rlv==='partial').length,
    pending:rows.filter(r=>['queued','deferred','sending','unknown'].includes(r.state)).length,costs,aiCostUSD};
}

export async function report(db:Firestore,agencyId:string,input:unknown) {
  const filter=z.object({from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    costs:costing,source:z.string().trim().max(80),agent:z.string().max(128),search:z.string().max(200)}).parse(input);
  const from=bucharestLocalToIso(filter.from,'00:00'),to=bucharestLocalToIso(filter.to,'23:59');
  if (!from || !to || from>to || Date.parse(to)-Date.parse(from)>93*86400000)
    throw new CommunicationError('Alege un interval de cel mult 92 de zile.');
  const selected=await workspace(db,agencyId).collection('items').where('addedAt','>=',Date.parse(from))
    .where('addedAt','<',Date.parse(to)+60000).orderBy('addedAt','desc').limit(7501).get();
  if (selected.size>7500) throw new CommunicationError('Restrânge perioada raportului.');
  const scoped=selected.docs.filter(d=>!d.get('test') && (!filter.agent || d.get('uid')===filter.agent));
  const origins=filter.source||filter.search.trim()?await prospectOrigins(db,scoped):null;
  const rows=scoped.filter(d=>{
    const label=origins?.get(d.id)?.portalLabel||'';
    const r=d.data();
    return (!filter.source || label.toLowerCase()===filter.source.toLowerCase()) &&
      [r.title,r.location,r.phone,label].join(' ').toLowerCase().includes(filter.search.trim().toLowerCase());
  }).map(d=>d.data());
  const stats=pipeline(rows);
  const financial=returnsReport(await verifiedRows(db,agencyId,rows),stats.costs,stats.aiCostUSD,filter.costs);
  return {...stats,financial,filter,generated:localTime(Date.now()).date};
}
