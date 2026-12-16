import { prospectOwner } from '@/lib/crm/prospect';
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

function getOlxUrl(listing: OwnerListingSummary) {
  const candidates = [
    listing.source === 'olx' ? listing.link : '',
    listing.originSourceUrl || '',
    listing.sourceUrl || '',
  ];
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' && /(^|\.)olx\.ro$/i.test(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // Continue with the next source URL.
    }
  }
  return '';
}

function getPubli24Url(listing: OwnerListingSummary) {
  const candidates = [
    listing.source === 'publi24' ? listing.link : '',
    listing.originSourceUrl || '',
    listing.sourceUrl || '',
  ];
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' && /(^|\.)publi24\.ro$/i.test(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // Continue with the next source URL.
    }
  }
  return '';
}

export async function updateProspect(context: Actor & { adminDb: Firestore }, body: {
  listingId: string; action: 'add' | 'remove' | 'retry'; automatic?: boolean;
}) {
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
    if ((body.automatic || context.role !== 'admin') && owner && owner !== context.uid) throw Object.assign(new Error('Prospectul este atribuit altui agent.'), { status: 403 });
    if (fresh.exists !== favoriteSnapshot.exists || (fresh.updateTime && favoriteSnapshot.updateTime && !fresh.updateTime.isEqual(favoriteSnapshot.updateTime))) throw Object.assign(new Error('Prospectul s-a modificat. Reîncarcă înainte de salvare.'), { status: 409 });
    tx.set(favoriteRef, data, options);
  });
  const userData = userSnapshot.data() as { name?: string; email?: string } | undefined;
  const agentName = userData?.name || userData?.email || 'Agent';
  const timestamp = new Date().toISOString();
  const olxUrl = getOlxUrl(listing);
  const publi24Url = getPubli24Url(listing);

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
  const existingPhone = normalizeRomanianPhone(existing.ownerPhone) ||
    (!olxUrl && !publi24Url ? normalizeRomanianPhone(listing.ownerPhone) : '');
  const hasPhone = Boolean(existingPhone);
  const phoneExtractionStatus = hasPhone
    ? 'available'
    : olxUrl
      ? connection?.status === 'connected'
        ? 'queued'
        : 'awaiting_connection'
      : publi24Url
        ? 'queued'
        : 'not_required';
  const phoneExtractionMessage = hasPhone
    ? 'Numarul proprietarului este disponibil.'
    : olxUrl
      ? connection?.status === 'connected'
        ? 'Anuntul a fost adaugat in coada de preluare OLX.'
        : 'Conecteaza contul OLX pentru preluarea automata a numarului.'
      : publi24Url
        ? 'Anuntul a fost adaugat in coada de preluare Publi24.'
        : 'Pentru aceasta sursa se folosesc datele publice disponibile.';

  await writeFavorite(
    {
      ownerListingId: body.listingId,
      isFavoriteActive: true,
      wasRemovedFromFavorites: existing.wasRemovedFromFavorites ?? false,
      removedAt: null,
      removedBy: null,
      removedByName: null,
      reservedByAgentId: existing.reservedByAgentId ?? context.uid,
      reservedByAgentName: existing.reservedByAgentName ?? agentName,
      reservedAt: existing.reservedAt ?? timestamp,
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
      ownerPhone: hasPhone ? existingPhone : FieldValue.delete(),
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

  if (olxUrl && !hasPhone) {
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
  if (publi24Url && !hasPhone) {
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
