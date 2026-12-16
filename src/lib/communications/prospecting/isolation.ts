import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { Conversation } from '../model';
import { CommunicationError } from '../server';
import { stableId } from '../crypto';

export type Gate = { mode:'locked'|'test'|'live'; id:string; connectionId:string; phone?:string; listingId?:string; uid?:string };
export const testListing = (id?:string) => Boolean(id?.startsWith('wc-test-'));
export const testDraftId = 'whatchimp-test-draft';
export function favoriteRef(db:Firestore,agencyId:string,id:string) {
  return testListing(id) ? db.collection('whatsappProspecting').doc(agencyId).collection('testFavorites').doc(id)
    : db.collection('agencies').doc(agencyId).collection('ownerListingFavorites').doc(id);
}
export function listingRef(db:Firestore,agencyId:string,id:string) {
  return testListing(id) ? db.collection('whatsappProspecting').doc(agencyId).collection('testListings').doc(id)
    : db.collection('ownerListings').doc(id);
}
export function matchesTest(gate:Gate|undefined, id:string, uid:string, phone:string, connectionId:string) {
  return gate?.mode==='test' && testListing(id) && gate.listingId===id && gate.uid===uid &&
    /^407\d{8}$/.test(phone) && gate.phone===phone && gate.connectionId===connectionId;
}

// Deployment interlock. No client, including an agency administrator, may
// grant this permission. A test permit expires with this exact session.
export async function deliveryAllowed(db:Firestore,agencyId:string,gate:Gate|undefined,tx?:Transaction) {
  if(!gate?.connectionId || gate.mode==='locked')return false;
  const ref=db.collection('whatChimpOperations').doc(agencyId);
  const grant=await (tx?tx.get(ref):ref.get());
  if(grant.get('connectionId')!==gate.connectionId || grant.get('mode')!==gate.mode)return false;
  return gate.mode==='live' || (gate.mode==='test' && !!gate.id && grant.get('testId')===gate.id);
}

// Read only server-owned records. The request cannot opt out by omitting the
// listing, marking a message as manual, or retrying a job from an older session.
export async function checkDestination(db:Firestore,c:Conversation,uid:string,tx?:Transaction,expectedGate?:string) {
  if(c.channel!=='whatsapp')return '';
  const ref=db.collection('agencies').doc(c.agencyId).collection('channelConnections').doc(c.connectionId);
  const root=db.collection('whatsappProspecting').doc(c.agencyId);
  const [sender,config]=await Promise.all([tx?tx.get(ref):ref.get(),tx?tx.get(root):root.get()]);
  const gate=config.get('whatChimp') as Gate|undefined;
  const pilot=testListing(c.ownerListingId);
  const reject=()=>{throw new CommunicationError('Expediere blocată. Verifică modul WhatChimp, expeditorul și destinatarul testului.',403);};
  if(sender.get('provider')!=='whatchimp') {
    if(pilot || expectedGate || gate?.mode==='test' && gate.connectionId===c.connectionId)reject();
    return '';
  }
  if(!gate?.id || gate.connectionId!==c.connectionId || sender.get('status')!=='connected' ||
    sender.get('agencyId')!==c.agencyId || (expectedGate!==undefined && gate.id!==expectedGate))return reject();
  if(!await deliveryAllowed(db,c.agencyId,gate,tx))return reject();
  if(gate.mode==='live' && !pilot)return gate.id;
  if(!matchesTest(gate,c.ownerListingId||'',uid,c.externalParticipantId,c.connectionId) ||
     c.id!==stableId(c.connectionId,c.externalParticipantId) || config.get('settings.paused')!==false ||
     config.get('settings.connectionId')!==c.connectionId || c.assigneeId!==uid) return reject();
  const item=root.collection('items').doc(gate.listingId!);
  const row=await (tx?tx.get(item):item.get());
  if(!row.get('test') || row.get('uid')!==uid || row.get('conversationId')!==c.id || row.get('closed') ||
     row.get('paused') || row.get('excluded') || !row.get('consent'))return reject();
  return gate.id;
}
