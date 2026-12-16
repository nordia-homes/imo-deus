import { phoneClaim } from './prospecting/dispatch';
import type { Firestore } from 'firebase-admin/firestore';
import { agencyCollection, nowIso } from './server';
import { stableId } from './crypto';
import type { Connection } from './model';
import type { IncomingEvent } from './normalize';

import { plainText, wantsStop } from './prospecting/guards';

export const stopRequest = wantsStop;
export async function recordInboundOptOut(db: Firestore, connection: Connection, event: IncomingEvent) {
  if (connection.channel !== 'whatsapp' || event.direction !== 'received' || (event.imported && connection.provider !== 'whatchimp') || event.status) return false;
  const command = plainText(event.text);
  if (!stopRequest(command)) return false;
  const ref = agencyCollection(db, connection.agencyId, 'communicationConsents')
    .doc(stableId(connection.id, event.participantId, 'all'));
  const history = ref.collection('history').doc(stableId(connection.id, event.externalId, 'optout'));
  return db.runTransaction(async tx => {
    const [current, previous] = await Promise.all([tx.get(ref), tx.get(history)]);
    if (previous.exists) return false;
    const record = { status: 'revoked', purpose: 'all', source: 'whatsapp_inbound',
      connectionId: connection.id, participantId: event.participantId, externalMessageId: event.externalId,
      evidence: event.text.slice(0, 200), recordedAt: event.createdAt, processedAt: nowIso() };
    const claim = phoneClaim(db,connection.agencyId,event.participantId);
    const previousClaim = await tx.get(claim);
    const chat = await tx.get(agencyCollection(db,connection.agencyId,'conversations').doc(stableId(connection.id,event.participantId)));
    const prospect = chat.get('prospectItemId') && await tx.get(db.collection('whatsappProspecting').doc(connection.agencyId)
      .collection('items').doc(chat.get('prospectItemId')));
    if ((!previousClaim.get('revokedAt') || previousClaim.get('revokedAt') <= event.createdAt) &&
        (!current.get('recordedAt') || current.get('recordedAt') <= event.createdAt)) {
      if (prospect?.exists && prospect.get('conversationId')===chat.id) {
        tx.update(prospect.ref,{consent:false,closed:true,human:true,draft:'',intent:'retragere',
          lastReply:record.evidence,summary:/sterge|eliminati/.test(command)?'Cerere de ștergere. Necesită procesare.':'Contactarea a fost oprită.',
          updatedAt:nowIso()});
        if (/sterge|eliminati/.test(command)) {
          const task = agencyCollection(db,connection.agencyId,'tasks').doc(history.id);
          tx.set(task,{id:task.id,ownerListingId:prospect.id,agentId:prospect.get('uid'),status:'open',
            dueDate:nowIso().slice(0,10),description:'Verifică și procesează cererea de ștergere a datelor primită prin WhatsApp.',updatedAt:nowIso()});
        }
      }
      tx.set(claim,{revoked:true,revokedAt:event.createdAt,
        ...(/sterge|eliminati|contactati|sunati/.test(command) ? {blockCalls:true} : {}),
        ...(/sterge|eliminati/.test(command) ? {deletionRequestedAt:event.createdAt} : {})},{merge:true});
    }
    tx.create(history, record);
    if (!current.exists || !current.data()?.recordedAt || current.data()!.recordedAt <= event.createdAt) tx.set(ref, record);
    return true;
  });
}
