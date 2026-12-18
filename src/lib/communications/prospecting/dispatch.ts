import type { Firestore, DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { favoriteRef, listingRef, testListing, matchesTest } from './isolation';
import { activeDraft } from './drafts';
import { contractMarker,goodbye,signing,terms,termsQuestion,uploadMarker,requestRLV } from './collaboration';
import { followPlan } from './follow';
import { activeMember } from './routing';
import { prospectOwner } from '@/lib/crm/prospect';
import { createHash } from 'node:crypto';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { stableId } from '../crypto';
import type { Conversation } from '../model';
import { agencyCollection, CommunicationError } from '../server';
import { defaults, inSchedule, localTime, quota, type Settings } from './settings';

export const workspace = (db: Firestore, agencyId: string) => db.collection('whatsappProspecting').doc(agencyId);
export function phoneClaim(db: Firestore, agencyId: string, phone: string) {
  const local = normalizeRomanianPhone(phone) || phone;
  return agencyCollection(db, agencyId, 'aiOutreachPhoneClaims').doc(createHash('sha256').update(local).digest('hex'));
}
export function templateValues(s: Settings, listing: DocumentData) {
  return s.variables.map(key => String(listing[key] || '').trim());
}
// Portal feeds use Unix seconds. Historical imports and isolated fixtures may use milliseconds.
export function postedMillis(value:unknown){
  const n=Number(value);
  return Number.isFinite(n)&&n>0?(n<1e11?n*1000:n):0;
}
export function declinesAgencies(row:DocumentData){
  const text=[row.title,row.description].join(' ').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[\s,./-]+/g,' ');
  return /\b(?:(?:fara|exclus|exclud|nu (?:accept|doresc|colaborez|lucrez|discut|vreau))(?: (?:colaborare|sa colaborez|cu|prin|nicio))* (?:agenti(?:i(?:le)?)?|intermediari)\b|(?:rog )?agentiile sa nu|nu ma contactati (?:daca sunteti )?agenti)/.test(text);
}
export function eligibleListing(row: DocumentData | undefined, settings: Settings, now: number) {
  if (!row?.isCanonical || row.publicationStatus !== 'ready' || row.ownerType !== 'owner') return false;
  const price = row.searchPrice ?? row.priceValue;
  const zones = settings.zones.toLowerCase().split(',').map(z => z.trim()).filter(Boolean);
  return settings.sources.includes(row.source) && postedMillis(row.postedAt) >= now - settings.maxAgeHours * 3600000
    && (settings.transaction === 'all' || settings.transaction === row.transactionType)
    && (settings.property === 'all' || settings.property === row.propertyType)
    && (!settings.minPrice || price >= settings.minPrice) && (!settings.maxPrice || (price > 0 && price <= settings.maxPrice))
    && (!zones.length || zones.some(z => String(row.location).toLowerCase().includes(z)))
    && !declinesAgencies(row);
}

export async function previousContact(db: Firestore, tx: Transaction, agencyId: string, phone: string) {
  const local = normalizeRomanianPhone(phone);
  const agency = db.collection('agencies').doc(agencyId);
  const [chats, calls, owners] = await Promise.all([
    tx.get(agency.collection('conversations').where('externalParticipantId','in',[phone, '+'+phone, local])),
    tx.get(agency.collection('aiOutreachCalls').select('ownerPhone','status','outcome','result.doNotCall')),
    tx.get(agency.collection('ownerListingFavorites').select('ownerPhone','contactOutcomePhone','contactOutcome','contactOutcomeAt','calledAt')),
  ]);
  if (calls.docs.some(d => normalizeRomanianPhone(d.get('ownerPhone')) === local &&
    (d.get('result.doNotCall') || ['calling','completed'].includes(d.get('status')) || d.get('outcome') === 'do_not_call')))
    return 'Există un apel sau un refuz pentru acest număr.';
  if (owners.docs.some(d => normalizeRomanianPhone(d.get('contactOutcomePhone') ?? d.get('ownerPhone')) === local &&
    (d.get('calledAt') || d.get('contactOutcomeAt')))) return 'Există deja o contactare în Prospectare.';
  if (chats.docs.some(d => d.get('channel') === 'whatsapp' && (d.get('lastInboundAt') || d.get('lastOutboundAt'))))
    return 'Există deja o conversație WhatsApp. Verifică Inbox.';
  return '';
}

export function isIntroduction(c: Conversation, input: DocumentData, category: string) {
  return c.channel === 'whatsapp' && Boolean(input.prospectingListingId || c.ownerListingId)
    && !input.viewingConfirmation && !input.matchingSelection && !c.lastInboundAt && (category === 'marketing' || !c.lastOutboundAt);
}

// Claim the phone and both limits at the final dispatch boundary. Only the server
// can mark a job as a workflow action, never an Inbox request payload.
export async function reserveDispatch(db: Firestore, ref: DocumentReference, job: DocumentData, c: Conversation, category: string) {
  if (c.channel !== 'whatsapp') return true;
  const root = workspace(db, job.agencyId);
  const claim = phoneClaim(db, job.agencyId, c.externalParticipantId);
  const chat = agencyCollection(db, job.agencyId, 'conversations').doc(c.id);
  const initial = !job.workflow?.follow && !job.workflow?.notice && isIntroduction(c, job.input, category);
  return db.runTransaction(async tx => {
    const [history, current, running] = await Promise.all([tx.get(claim), tx.get(chat), tx.get(ref)]);
    if (running.get('status') !== 'sending') return false;
    if ((await tx.get(db.collection('whatChimpSync').doc(stableId(c.connectionId,c.externalParticipantId)))).exists) {
      tx.update(ref,{status:'deferred',resumeAt:Date.now()+60000});
      return false;
    }
    const closing=job.workflow?.goodbye===true&&job.workflow.replyId&&job.workflow.replyId===history.get('closingMessage')&&job.input.text===goodbye;
    if (history.get('revoked') || (history.get('refused') && !closing && (initial || job.workflow)))
      throw new CommunicationError('Proprietarul a refuzat contactarea.',409);
    if (!initial && !job.workflow) return true;
    const [config, personal] = await Promise.all([tx.get(root), tx.get(root.collection('agents').doc(job.uid))]);
    const settings: Settings = config.get('settings') || defaults;
    const now = Date.now();
    const defer = (until: number) => {
      tx.update(ref, {status:'deferred', resumeAt:until});
      tx.update(chat.collection('messages').doc(ref.id), {status:'queued'});
      return false;
    };
    if (job.workflow) {
      const row = await tx.get(root.collection('items').doc(job.workflow.listingId));
      const profile=await tx.get(db.collection('users').doc(job.uid));
      const assigned=await tx.get(favoriteRef(db,job.agencyId,row.id));
      const owner=prospectOwner(assigned.data() || {},now);
      if(!activeMember(profile.data(),job.agencyId) || (owner && owner!==job.uid) || current.get('assigneeId')!==job.uid)
        throw new CommunicationError('Responsabil schimbat sau inactiv.',409);
      if (testListing(row.id) || config.get('whatChimp.mode')==='test') {
        if (!matchesTest(config.get('whatChimp'),row.id,job.uid,c.externalParticipantId,c.connectionId) ||
            !row.get('test') || config.get('whatChimp.id')!==job.gateId)
          throw new CommunicationError('Sesiunea de test nu mai este activă.',409);
      }
      if (!row.exists || row.get('closed') || row.get('excluded') || row.get('human') && !job.workflow.approved ||
          row.get('uid') !== job.uid || row.get('conversationId') !== c.id || settings.connectionId !== c.connectionId ||
          config.get('revision') !== job.workflow.revision)
        throw new CommunicationError('Configurația sau prospectul s-a schimbat.',409);
      if (settings.paused || row.get('paused') || row.get('syncBlocked')) return defer(now + 60000);
      if(job.workflow.goodbye&&(!closing||!row.get('farewellPending')||row.get('replyJob')!==ref.id||row.get('decision')!=='does_not_collaborate'||assigned.get('aiDoNotCall')))
        throw new CommunicationError('Mesajul de încheiere nu mai este valabil.',409);
      if(job.workflow.requestPlan&&(!row.get('planRequestPending')||!job.input.text?.includes(requestRLV)||row.get('rlv')||row.get('pendingDocument')))
        throw new CommunicationError('Solicitarea releveului nu mai este actuală.',409);
      if((job.workflow.requestPlan||job.workflow.notice||job.workflow.follow==='plan'||job.input.text?.includes(uploadMarker))&&
          (!row.get('addressComplete')||!row.get('termsAcceptedAt')||!row.get('contractSentAt')||row.get('proposalFee')!==settings.approvedFee||row.get('decision')!=='collaborates'))
        throw new CommunicationError('Lipsește confirmarea condițiilor de colaborare.',409);
      if(job.input.text?.includes(uploadMarker) && (!settings.uploads || row.get('decision')!=='collaborates'))
        throw new CommunicationError('Încărcarea nu mai este autorizată.',409);
      if(job.workflow.follow || job.workflow.notice){
        const wf=job.workflow;
        if(!assigned.get('isFavoriteActive') || assigned.get('aiDoNotCall') || current.get('humanTakeover') ||
            current.get('version')!==wf.version || settings.mode!=='automatic' || row.get('followRequest')!==job.input.requestId ||
            row.get('followJob')!==ref.id || (row.get('documentVersion')||0)!==wf.documentVersion ||
            (current.get('needsReply') && wf.follow!=='reopen') || row.get('pendingDocument'))
          throw new CommunicationError('Revenire anulată după actualizarea conversației.',409);
        if(!job.input.template&&(!row.get('reviewedFollow')||row.get('reviewedFollow')!==stableId(job.input.requestId,job.input.text||'')))
          throw new CommunicationError('Revenirea nu mai are verificarea Terra.',409);
        if(wf.notice){
          if(row.get('documentNotice')!==wf.notice || row.get('decision')!=='collaborates')
            throw new CommunicationError('Document actualizat.',409);
          return true;
        }
        const plan=followPlan(row.data()!,settings,wf.follow==='reopen');
        if(!plan || plan.kind!==wf.follow || plan.due>now || (job.input.template && job.input.template.name!==plan.template))
          throw new CommunicationError('Termenul sau scopul revenirii s-a schimbat.',409);
        if(!inSchedule(settings,now))return defer(now+60000);
      }else if (!job.workflow.replyId && settings.mode!=='off' && !await activeDraft(db,{agencyId:job.agencyId,uid:job.uid},tx))
        return defer(now + 60000);
      if (!job.workflow.replyId && current.get('humanTakeover')) throw new CommunicationError('Conversație preluată.',409);
      if (!job.workflow.follow && job.workflow.replyId) {
        if(!job.workflow.approved&&!job.workflow.goodbye&&
          (row.get('ownerAI.verdict')!=='OK'||row.get('reviewedReply')!==stableId(job.workflow.replyId,job.input.text||'')))
          throw new CommunicationError('Răspunsul nu mai are verificarea Terra.',409);
        if(job.workflow.contractId) {
          const document=await activeDraft(db,{agencyId:job.agencyId,uid:job.uid},tx);
          if(document?.id!==job.workflow.contractId || row.get('decision')!=='collaborates' || assigned.get('collaborationStatus')!=='collaborates' ||
            (job.workflow.renew ? (row.get('renewedAt') || row.get('contractDraftId')!==document?.id || !row.get('renewPending')) :
              (row.get('contractSentAt') || !row.get('addressComplete') || row.get('proposalFee')!==settings.approvedFee || !job.input.text.endsWith(termsQuestion) || !job.input.text.includes(terms) || !job.input.text.includes(signing))) ||
            row.get('contractJob')!==ref.id || !job.input.text.includes(contractMarker))
            throw new CommunicationError('Acordul sau draftul contractului s-a modificat.',409);
        }
        if (current.get('humanTakeover') && !job.workflow.approved || settings.mode === 'off' || (!job.workflow.approved && settings.mode !== 'automatic') ||
            current.get('version') !== job.workflow.version || row.get('replyId') !== job.workflow.replyId)
          throw new CommunicationError('Răspuns depășit sau conversație preluată.',409);
        return true;
      }
      if (!job.workflow.follow) {
        const listing = await tx.get(listingRef(db,job.agencyId,row.id));
        const favorite = assigned;
        if (!favorite.get('isFavoriteActive') || favorite.get('aiDoNotCall') ||
            normalizeRomanianPhone(favorite.get('ownerPhone'))!==normalizeRomanianPhone(c.externalParticipantId) ||
            listing.get('source')!==row.get('source') || (listing.get('price') || '')!==row.get('price') ||
            listing.get('transactionType')!=='sale' || !settings.send || !initial || (row.get('test') ? !listing.get('test') : !eligibleListing(listing.data(), settings, now)) ||
            now - row.get('addedAt') > settings.queueHours * 3600000 ||
            JSON.stringify(templateValues(settings, listing.data()!)) !== JSON.stringify(job.input.template?.parameters))
          throw new CommunicationError('Reverifică anunțul, șablonul sau starea prospectării.',409);
        if (!inSchedule(settings, now)) return defer(now + 60000);
      }
    }
    // Both invitations and reminders require current consent. Only a first
    // invitation reserves a place in the agency and agent contact limits.
    const consent = agencyCollection(db,job.agencyId,'communicationConsents');
    const [global, marketing] = await Promise.all(['all','marketing'].map(scope =>
      tx.get(consent.doc(stableId(c.connectionId,c.externalParticipantId,scope)))));
    if (global.get('status') === 'revoked' || marketing.get('status') !== 'granted')
      throw new CommunicationError('Acordul de contactare s-a schimbat.',409);
    if ((marketing.get('source')==='whatchimp-test' || testListing(c.ownerListingId)) &&
        (marketing.get('testId')!==config.get('whatChimp.id') || !matchesTest(config.get('whatChimp'),c.ownerListingId||'',job.uid,c.externalParticipantId,c.connectionId)))
      throw new CommunicationError('Acordul este valabil doar pentru test.',409);
    if (marketing.get('source') === 'partner' && (!settings.partners.includes(marketing.get('portal')) ||
        settings.coverage !== marketing.get('evidence') || marketing.get('ownerListingId') !== (job.input.prospectingListingId || c.ownerListingId)))
      throw new CommunicationError('Parteneriatul trebuie reverificat.',409);
    if (!initial) return true;
    if (current.get('lastInboundAt') || current.get('lastOutboundAt') || history.get('whatsappJobId'))
      throw new CommunicationError('Acest proprietar a fost deja contactat.',409);
    const reason = await previousContact(db,tx,job.agencyId,c.externalParticipantId);
    if (reason) throw new CommunicationError(reason,409);
    if (testListing(c.ownerListingId)) {
      tx.set(claim,{whatsappJobId:ref.id,conversationId:c.id,at:now,test:true},{merge:true});
      return true;
    }
    const rate = quota(config.get('slots') || [],settings.hourly,job.uid,personal.get('limit') || settings.hourly,now);
    if (!rate.available) return defer(rate.next);
    const previous = rate.active.at(-1);
    if (previous && job.workflow) {
      const after = previous.at + Math.ceil(3600000 / settings.hourly);
      if (after > now) return defer(after);
    }
    const date = localTime(now).date;
    const count = config.get('date') === date ? config.get('count') || 0 : 0;
    if (config.get('settings') && count >= settings.daily) return defer(now + 60000);
    tx.set(root,{date,count:count+1,slots:[...rate.active,{at:now,uid:job.uid,jobId:ref.id}]},{merge:true});
    tx.set(claim,{whatsappJobId:ref.id,conversationId:c.id,at:now},{merge:true});
    return true;
  });
}
