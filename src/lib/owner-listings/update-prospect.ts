import {listingOrigin,phoneListingUrl,missingLinkMessage} from './prospect-origin';
import {randomUUID,createHash} from 'node:crypto';
import {isDemoAgencyId} from '@/lib/demo/guards';
import {activeMember} from '@/lib/communications/prospecting/routing';
import { prospectOwner, prospectPatch } from '@/lib/crm/prospect';
import { FieldValue } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import type { Actor } from '@/lib/communications/model';
import {
  cancelProspectingOlxPhoneQueueEntry,
  upsertProspectingOlxPhoneQueueEntry,
} from '@/lib/owner-listings/olx-phone-queue';
import {
  cancelProspectingPubli24PhoneQueueEntry,
  upsertPubli24ProspectingPhoneQueueEntry,
} from '@/lib/owner-listings/enrichment-queue';
import { getAgentOlxConnection } from '@/lib/owner-listings/olx-agent-connection';
import type { OwnerListingSummary } from '@/lib/owner-listings/types';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';

export async function updateProspect(context: Actor & { adminDb: Firestore }, body: {
  listingId: string; action: 'add' | 'remove' | 'retry' | 'whatsapp'; automatic?: boolean;
  directCall?:boolean;
  stage?:'prospecting'|'taken'|'collaborates'|'does_not_collaborate'; expectedUpdatedAt?:string|null;
}) {
  const manual = body.action==='whatsapp';
  if(!/^[^/]{1,200}$/.test(body.listingId)||/^wc-test-|^\.{1,2}$/.test(body.listingId)||manual&&(!body.stage||isDemoAgencyId(context.agencyId)))
    throw Object.assign(new Error('Anunț indisponibil pentru prospectare.'),{status:400});
  const root=context.adminDb.collection('whatsappProspecting').doc(context.agencyId);
  const item=root.collection('items').doc(body.listingId);
  const listingRef = context.adminDb.collection('ownerListings').doc(body.listingId);
  const favoriteRef = context.adminDb
    .collection('agencies')
    .doc(context.agencyId)
    .collection('ownerListingFavorites')
    .doc(body.listingId);
  const [listingSnapshot, favoriteSnapshot, userSnapshot] = await Promise.all([
    listingRef.get(),
    favoriteRef.get(),
    context.adminDb.collection('users').doc(context.uid).get(),
  ]);

  if (!listingSnapshot.exists) {
    throw Object.assign(new Error('Anuntul nu mai exista.'), { status: 404 });
  }

  const listing = listingSnapshot.data() as OwnerListingSummary;
  const existing = favoriteSnapshot.data() || {};
  if (body.automatic && (existing.isFavoriteActive === false || existing.wasRemovedFromFavorites)) throw new Error('Prospect exclus anterior.');
  const writeFavorite = async (data: Record<string, unknown>, options: { merge: true }) => context.adminDb.runTransaction(async tx => {
    const fresh = await tx.get(favoriteRef);
    const member = await tx.get(context.adminDb.collection('users').doc(context.uid));
    const owner = prospectOwner(fresh.data() || {}, Date.now());
    if (member.data()?.agencyId !== context.agencyId || member.data()?.role !== context.role || !['agent', 'admin'].includes(context.role || '')) throw Object.assign(new Error('Acces revocat.'), { status: 403 });
    if(body.automatic&&(fresh.get('collaborationStatus')||fresh.get('takenByAgentId')))throw Object.assign(new Error('Există deja o decizie pentru această proprietate.'),{status:409});
    if ((body.automatic || context.role !== 'admin') && owner && owner !== context.uid) throw Object.assign(new Error('Prospectul este atribuit altui agent.'), { status: 403 });
    if (fresh.exists !== favoriteSnapshot.exists || (fresh.updateTime && favoriteSnapshot.updateTime && !fresh.updateTime.isEqual(favoriteSnapshot.updateTime))) throw Object.assign(new Error('Prospectul s-a modificat. Reîncarcă înainte de salvare.'), { status: 409 });
    const enrollment = manual&&body.stage==='prospecting';
    if(manual || body.automatic || fresh.get('whatsappProspecting')){
      const prospect=await tx.get(item);
      const source=await tx.get(listingRef);
      if(!activeMember(member.data(),context.agencyId)||prospect.exists&&prospect.get('uid')!==context.uid&&context.role!=='admin')
        throw Object.assign(new Error('Anunțul aparține altui agent.'),{status:403});
      if(!source.exists || source.updateTime?.isEqual(listingSnapshot.updateTime!)!==true || manual&&body.expectedUpdatedAt!==undefined&&
        (fresh.get('updatedAt')||null)!==body.expectedUpdatedAt)
        throw Object.assign(new Error('Anunțul s-a modificat. Reîncarcă pagina.'),{status:409});
      if(manual&&(!source.get('isCanonical')||source.get('publicationStatus')!=='ready'||source.get('ownerType')!=='owner'))
        throw Object.assign(new Error('Anunțul nu mai este disponibil în Anunțuri proprietari.'),{status:409});
      if((enrollment||body.automatic)&&origin.needsOriginalLink&&!/^0[237]\d{8}$/.test(String(data.ownerPhone||''))){
        const uid=prospect.get('uid')||context.uid;
        const connection=await tx.get(context.adminDb.collection('ownerListingImoradarConnections').doc(createHash('sha256').update(context.agencyId+':'+uid).digest('hex')));
        if(connection.get('status')==='connected')tx.update(connection.ref,{next:Date.now(),wake:randomUUID(),cursor:null});
      }
      if(enrollment||body.automatic){
        data.whatsappProspecting=true;
        data.whatsappAgentId=prospect.get('uid')||context.uid;
      }
      if(body.action==='remove'&&prospect.exists) {
        data.whatsappProspecting=false;
        tx.update(item,{excluded:true,paused:true,human:true,removedFromQueue:true,nextCheck:Date.now()+86400000});
      }
      if(manual){
        const decision=body.stage==='taken'?fresh.get('collaborationStatus')||'pending':enrollment?'pending':body.stage!;
        const now=Date.now();
        const alreadyDecided=!!(fresh.get('collaborationStatus')||fresh.get('takenByAgentId'));
        const assigned=prospect.get('uid')||context.uid;
        const taken=body.stage==='taken';
        Object.assign(data,{ownerListingId:body.listingId,updatedBy:context.uid,updatedAt:timestamp,
          firestoreUpdatedAt:FieldValue.serverTimestamp(),collaborationStatus:decision==='pending'?null:decision,
          whatsappStatusChangedAt:timestamp,whatsappStatusChangedBy:context.uid,
          ...(taken?prospectPatch(existing,{state:'taken'},context.uid,agentName,timestamp):
            {takenByAgentId:null,takenByAgentName:null,takenAt:null}),
          ...(!fresh.exists&&!enrollment&&!taken?{isFavoriteActive:false,createdAt:timestamp,createdBy:context.uid}:{})});
        const direct=!!body.directCall&&!enrollment;
        const call=direct?{directCallAt:timestamp,directCallBy:context.uid,
          directCallAgent:agentName,contactChannel:'phone',removedFromQueue:false,paused:true,human:true}: {};
        if(direct){
          Object.assign(data,{calledByAgentId:context.uid,calledByAgentName:agentName,calledAt:timestamp});
        }
        if((enrollment||direct)&&!prospect.exists) {
          const phone=direct?normalizeRomanianPhone(existing.ownerPhone||listing.ownerPhone||''):typeof data.ownerPhone==='string'?data.ownerPhone:'';
          tx.create(item,{id:item.id,uid:assigned,assignment:direct?'Apel direct':'Selecție manuală',manual:true,addedAt:now,addedToProspects:!direct,
            propertyType:listing.propertyType||'',transactionType:listing.transactionType||'unknown',title:listing.title||'',
            source:listing.source||'',...origin,location:listing.location||'',image:source.get('imageUrl')||source.get('image')||'',
            link:listing.link||'',price:listing.price||'',postedAt:listing.postedAt||0,matches:0,reasons:{},score:0,
            requestId:randomUUID(),phone,state:direct?'called':phone?'selected':'phone',nextCheck:direct?now+86400000:now,decision,taken,
            human:alreadyDecided,paused:alreadyDecided,reason:direct?'':alreadyDecided?'Decizie anterioară. Verifică înainte de reluare.':phone?'':data.phoneExtractionMessage,...call});
          if(!direct)tx.set(root,{nextRun:now},{merge:true});
        } else if(prospect.exists) {
          // A manual correction supersedes the pending draft, never an opt-out or a previous delivery.
          const hold=!enrollment||alreadyDecided||!!prospect.get('jobId')||!!prospect.get('excluded')||!!prospect.get('closed');
          tx.update(item,{...call,...(direct&&!prospect.get('acceptedAt')?{state:'called',phone:prospect.get('phone')||normalizeRomanianPhone(existing.ownerPhone||listing.ownerPhone||'')}:{}),decision,decisionAt:timestamp,decisionQuote:'',decisionMessage:'',manualDecisionBy:context.uid,
            taken,documentVersion:(prospect.get('documentVersion')||0)+1,nextCheck:now,
            ...(enrollment?{removedFromQueue:false,addedToProspects:true,...(!prospect.get('acceptedAt')&&prospect.get('directCallAt')?{directCallAt:null,contactChannel:null,state:'selected',assignment:'Selecție manuală'}:{})}:{}),
            ...(hold?{human:true,paused:true,draft:'',replyState:'manual',followAt:0,reason:taken?'Preluat pentru publicare.':'Stare actualizată manual. Automatizarea este oprită.'}:{})});
        }
        tx.create(root.collection('stageEvents').doc(),{listingId:item.id,stage:body.stage,uid:context.uid,at:timestamp,directCall:direct});
      }
    }
    tx.set(favoriteRef, data, options);
  });
  const userData = userSnapshot.data() as { name?: string; email?: string } | undefined;
  const agentName = userData?.name || userData?.email || 'Agent';
  const timestamp = new Date().toISOString();
  const origin=listingOrigin(listing);
  const olxUrl = phoneListingUrl(listing,'olx');
  const publi24Url = phoneListingUrl(listing,'publi24');

  if(manual&&body.stage!=='prospecting'){
    await writeFavorite({},{merge:true});
    return {stage:body.stage};
  }
  if (body.action === 'remove') {
    await writeFavorite(
      {
        isFavoriteActive: false,
        wasRemovedFromFavorites: true,
        removedAt: timestamp,
        removedBy: context.uid,
        removedByName: agentName,
        ownerPhone: FieldValue.delete(),
        phoneResolvedAt: FieldValue.delete(),
        phoneResolvedBy: FieldValue.delete(),
        phoneExtractionStatus: 'cancelled',
        phoneExtractionMessage: 'Preluarea telefonului a fost oprita deoarece anuntul nu mai este in Prospectare.',
        phoneExtractionCompletedAt: FieldValue.delete(),
        phoneExtractionError: FieldValue.delete(),
        phoneExtractionLastAttemptAt: FieldValue.delete(),
        phoneExtractionNextAttemptAt: FieldValue.delete(),
        updatedAt: timestamp,
        updatedBy: context.uid,
        firestoreUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    if (olxUrl) {
      await cancelProspectingOlxPhoneQueueEntry({
        adminDb: context.adminDb,
        agencyId: context.agencyId,
        listingId: body.listingId,
      });
    }
    if (publi24Url) {
      await cancelProspectingPubli24PhoneQueueEntry({
        adminDb: context.adminDb,
        agencyId: context.agencyId,
        listingId: body.listingId,
      });
    }
    return {
      active: false,
      phoneExtractionStatus: 'cancelled',
    };
  }

  if (body.action === 'retry' && existing.isFavoriteActive === false) {
    throw Object.assign(new Error('Adauga mai intai anuntul in Prospectare.'), { status: 409 });
  }

  const connection = olxUrl
    ? await getAgentOlxConnection(context.adminDb, context.agencyId, context.uid)
    : null;
  const local=olxUrl?!!(await context.adminDb.collection('ownerListingImoradarConnections').doc(
    createHash('sha256').update(context.agencyId+':'+context.uid).digest('hex')).get()).get('localPhones'):false;
  const existingPhone = normalizeRomanianPhone(existing.ownerPhone) ||
    (!olxUrl && !publi24Url ? normalizeRomanianPhone(listing.ownerPhone) : '');
  const hasPhone = /^0[237]\d{8}$/.test(existingPhone);
  const cleared=existing.phoneManualOverride&&!hasPhone;
  const phoneExtractionStatus = cleared?'manual_empty':hasPhone
    ? 'available'
    : local?'queued':olxUrl
      ? connection?.status === 'connected'
        ? 'queued'
        : 'awaiting_connection'
      : publi24Url
        ? 'queued'
        : origin.needsOriginalLink ? 'missing_link' : 'not_required';
  const phoneExtractionMessage = cleared?'Completează telefonul în fișă.':hasPhone
    ? 'Numarul proprietarului este disponibil.'
    : local?'Deschide Proprietăți adăugate în Desktop pentru preluarea locală.':olxUrl
      ? connection?.status === 'connected'
        ? 'Anuntul a fost adaugat in coada de preluare OLX.'
        : 'Conecteaza contul OLX pentru preluarea automata a numarului.'
      : publi24Url
        ? 'Anuntul a fost adaugat in coada de preluare Publi24.'
        : origin.needsOriginalLink ? missingLinkMessage(origin.portalLabel) : 'Pentru aceasta sursa se folosesc datele publice disponibile.';

  await writeFavorite(
    {
      ownerListingId: body.listingId,
      isFavoriteActive: true,
      wasRemovedFromFavorites: existing.wasRemovedFromFavorites ?? false,
      removedAt: null,
      removedBy: null,
      removedByName: null,
      reservedByAgentId: manual&&!prospectOwner(existing,Date.now())?context.uid:existing.reservedByAgentId ?? context.uid,
      reservedByAgentName: manual&&!prospectOwner(existing,Date.now())?agentName:existing.reservedByAgentName ?? agentName,
      reservedAt: manual&&!prospectOwner(existing,Date.now())?timestamp:existing.reservedAt ?? timestamp,
      calledByAgentId: existing.calledByAgentId ?? null,
      calledByAgentName: existing.calledByAgentName ?? null,
      calledAt: existing.calledAt ?? null,
      takenByAgentId: existing.takenByAgentId ?? null,
      takenByAgentName: existing.takenByAgentName ?? null,
      takenAt: existing.takenAt ?? null,
      contactOutcome: existing.contactOutcome ?? null,
      contactOutcomeAt: existing.contactOutcomeAt ?? null,
      contactOutcomeByAgentId: existing.contactOutcomeByAgentId ?? null,
      contactOutcomeByAgentName: existing.contactOutcomeByAgentName ?? null,
      collaborationStatus: existing.collaborationStatus ?? null,
      commissionValue: existing.commissionValue ?? '',
      propertyAddress: existing.propertyAddress ?? '',
      notes: existing.notes ?? '',
      phoneExtractionStatus,
      phoneExtractionMessage,
      ownerPhone: hasPhone ? (existing.phoneManualOverride ? existing.ownerPhone : existingPhone) : FieldValue.delete(),
      phoneExtractionRequestedAt: timestamp,
      phoneExtractionRequestedBy: context.uid,
      phoneExtractionRequestedByName: agentName,
      phoneExtractionError: null,
      phoneExtractionCompletedAt: hasPhone
        ? existing.phoneExtractionCompletedAt || timestamp
        : null,
      createdAt: existing.createdAt || timestamp,
      createdBy: existing.createdBy || context.uid,
      updatedAt: timestamp,
      updatedBy: context.uid,
      firestoreUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  if (olxUrl && !hasPhone && !local && !cleared) {
    await upsertProspectingOlxPhoneQueueEntry({
      adminDb: context.adminDb,
      agencyId: context.agencyId,
      requestedByUid: context.uid,
      requestedByName: agentName,
      listingId: body.listingId,
      link: olxUrl,
      title: listing.title,
      forceRetry: body.action === 'retry',
    });
  }
  if (publi24Url && !hasPhone && !cleared) {
    await upsertPubli24ProspectingPhoneQueueEntry({
      adminDb: context.adminDb,
      agencyId: context.agencyId,
      requestedByUid: context.uid,
      requestedByName: agentName,
      listingId: body.listingId,
      link: publi24Url,
      title: listing.title,
      forceRetry: body.action === 'retry',
    });
  }

  return {
    active: true,
    phoneExtractionStatus,
    phoneExtractionMessage,
  };
}
