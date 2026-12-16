import { createHash } from 'node:crypto';
import { prospectOwner } from '@/lib/crm/prospect';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { AI_OUTREACH_TIMEZONE, withDefaultAiOutreachSettings } from '@/lib/ai-outreach/defaults';
import { createVapiOutboundCall, VapiDispatchError } from '@/lib/ai-outreach/vapi';
import type { AiOutreachCall, AiOutreachSettings, AiOwnerListingSnapshot } from '@/lib/ai-outreach/types';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';

const ACTIVE_CALL_STATUSES = new Set(['queued', 'scheduled', 'calling']);
const MAX_LISTING_ATTEMPTS_PER_DAY = 3;

type CallGuardInput = {
  adminDb: Firestore;
  agencyId: string;
  ownerListingId: string;
  settings: AiOutreachSettings;
  scheduledAt?: string | null;
  now?: Date;
  excludeCallId?: string;
};

type LaunchCallInput = {
  adminDb: Firestore;
  callRef: DocumentReference;
  call: AiOutreachCall;
  settings: AiOutreachSettings;
  agencyName?: string;
};

type BuildCallInput = {
  agencyId: string;
  uid: string;
  agentName: string;
  ownerListing: AiOwnerListingSnapshot;
  ownerPhone: string;
  settings: AiOutreachSettings;
  callId: string;
  attemptNumber: number;
  scheduledAt?: string | null;
  timestamp: string;
};

export class AiOutreachGuardError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AiOutreachGuardError';
    this.status = status;
  }
}

function parseTimeToMinutes(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function getLocalParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: AI_OUTREACH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  const hour = Number(byType.get('hour') || '0') % 24;
  const minute = Number(byType.get('minute') || '0');

  return {
    dateKey: `${byType.get('year')}-${byType.get('month')}-${byType.get('day')}`,
    monthKey: `${byType.get('year')}-${byType.get('month')}`,
    minuteOfDay: hour * 60 + minute,
  };
}

function isWithinCallWindow(date: Date, settings: AiOutreachSettings) {
  const start = parseTimeToMinutes(settings.callWindowStart);
  const end = parseTimeToMinutes(settings.callWindowEnd);
  if (start === null || end === null) {
    throw new AiOutreachGuardError('Intervalul orar pentru apeluri AI este invalid.', 400);
  }

  const current = getLocalParts(date).minuteOfDay;
  if (start === end) return true;
  if (start < end) return current >= start && current <= end;
  return current >= start || current <= end;
}

async function getAgencyCalls(adminDb: Firestore, agencyId: string, since: Date) {
  const snapshot = await adminDb
    .collection('agencies')
    .doc(agencyId)
    .collection('aiOutreachCalls')
    .where('createdAt', '>=', since.toISOString())
    .get();

  return snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Partial<AiOutreachCall>) }));
}

export function normalizeAiOutreachPhone(phone?: string) {
  return normalizeRomanianPhone(phone);
}

export async function getAiOutreachSettings(adminDb: Firestore, agencyId: string) {
  const settingsRef = adminDb.collection('agencies').doc(agencyId).collection('aiOutreach').doc('settings');
  const settingsSnapshot = await settingsRef.get();
  return withDefaultAiOutreachSettings(agencyId, settingsSnapshot.data());
}

export async function getAgencyName(adminDb: Firestore, agencyId: string) {
  const snapshot = await adminDb.collection('agencies').doc(agencyId).get();
  const data = snapshot.data() as { name?: string; agencyName?: string } | undefined;
  return data?.name || data?.agencyName || 'Agentie imobiliara';
}

export async function getAgentName(adminDb: Firestore, uid: string) {
  const snapshot = await adminDb.collection('users').doc(uid).get();
  const data = snapshot.data() as { name?: string; displayName?: string; email?: string } | undefined;
  return data?.name || data?.displayName || data?.email || 'Agent';
}

export async function getListingAttemptNumber(adminDb: Firestore, agencyId: string, ownerListingId: string) {
  const snapshot = await adminDb
    .collection('agencies')
    .doc(agencyId)
    .collection('aiOutreachCalls')
    .where('ownerListingId', '==', ownerListingId)
    .get();

  return snapshot.size + 1;
}

export async function assertCanCreateAiOutreachCall(input: CallGuardInput) {
  const { adminDb, agencyId, ownerListingId, settings, scheduledAt = null, excludeCallId } = input;
  const now = input.now || new Date();

  if (!settings.enabled) {
    throw new AiOutreachGuardError('Apelurile AI nu sunt activate pentru aceasta agentie.', 403);
  }

  const scheduledDate = scheduledAt ? new Date(scheduledAt) : null;
  if (scheduledAt && (!scheduledDate || Number.isNaN(scheduledDate.getTime()))) {
    throw new AiOutreachGuardError('Data programarii apelului AI este invalida.', 400);
  }

  const callDate = scheduledDate || now;
  if (scheduledDate && scheduledDate.getTime() < now.getTime() - 60_000) {
    throw new AiOutreachGuardError('Programarea apelului AI nu poate fi in trecut.', 400);
  }

  if (!isWithinCallWindow(callDate, settings)) {
    throw new AiOutreachGuardError('Apelul este in afara intervalului orar permis pentru aceasta agentie.', 409);
  }

  const statusRef = adminDb.collection('agencies').doc(agencyId).collection('aiOutreachOwnerListingStatuses').doc(ownerListingId);
  const statusSnapshot = await statusRef.get();
  const status = statusSnapshot.data() as { aiDoNotCall?: boolean } | undefined;
  if (status?.aiDoNotCall) {
    throw new AiOutreachGuardError('Proprietarul este marcat Do Not Call pentru aceasta agentie.', 409);
  }

  // The Bucharest day can last 25 hours when daylight saving ends.
  const dayAgo = new Date(now.getTime() - 25 * 60 * 60 * 1000);
  const recentCalls = (await getAgencyCalls(adminDb, agencyId, dayAgo)).filter((call) => call.id !== excludeCallId);
  const currentDateKey = getLocalParts(now).dateKey;
  const currentMonthKey = getLocalParts(now).monthKey;
  const dailyCalls = recentCalls.filter((call) => call.createdAt && getLocalParts(new Date(call.createdAt)).dateKey === currentDateKey);
  const listingCalls = dailyCalls.filter((call) => call.ownerListingId === ownerListingId);
  const activeListingCall = recentCalls.find((call) => call.ownerListingId === ownerListingId && ACTIVE_CALL_STATUSES.has(String(call.status)));

  if (activeListingCall) {
    throw new AiOutreachGuardError('Exista deja un apel AI activ sau programat pentru acest anunt.', 409);
  }

  if (listingCalls.length >= MAX_LISTING_ATTEMPTS_PER_DAY) {
    throw new AiOutreachGuardError('Limita de reincercari AI pentru acest anunt a fost atinsa astazi.', 429);
  }

  if (dailyCalls.length >= settings.maxDailyCalls) {
    throw new AiOutreachGuardError('Limita zilnica de apeluri AI pentru agentie a fost atinsa.', 429);
  }

  if (typeof settings.monthlyBudgetCap === 'number' && settings.monthlyBudgetCap > 0) {
    const monthAgo = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000);
    const monthCalls = await getAgencyCalls(adminDb, agencyId, monthAgo);
    const monthlyCost = monthCalls
      .filter((call) => call.createdAt && getLocalParts(new Date(call.createdAt)).monthKey === currentMonthKey)
      .reduce((total, call) => total + (typeof call.cost === 'number' ? call.cost : 0), 0);

    if (monthlyCost >= settings.monthlyBudgetCap) {
      throw new AiOutreachGuardError('Bugetul lunar pentru apeluri AI a fost atins.', 429);
    }
  }
}

export function buildAiOutreachCall(input: BuildCallInput): AiOutreachCall {
  const { agencyId, uid, agentName, ownerListing, ownerPhone, settings, callId, attemptNumber, scheduledAt, timestamp } = input;

  return {
    id: callId,
    agencyId,
    agentId: uid,
    agentName,
    ownerListingId: ownerListing.id,
    ownerListingTitle: ownerListing.title,
    ownerListingLocation: ownerListing.location || '',
    ownerListingPrice: ownerListing.price || '',
    ownerPhone,
    callerNumber: null,
    phoneNumberId: null,
    vapiCallId: null,
    status: scheduledAt ? 'scheduled' : 'queued',
    outcome: 'queued',
    attemptNumber,
    templateId: settings.defaultTemplateId,
    scheduledAt: scheduledAt || null,
    startedAt: null,
    endedAt: null,
    durationSeconds: null,
    cost: null,
    summary: '',
    transcript: '',
    recordingUrl: null,
    endedReason: null,
    providerErrorCode: null,
    providerErrorMessage: null,
    result: {
      desiredCommission: settings.desiredCommissionValue,
      minimumCommission: settings.minimumCommissionValue,
    },
    createdBy: uid,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function updateAiOutreachOwnerListingStatus(
  adminDb: Firestore,
  agencyId: string,
  ownerListingId: string,
  data: Record<string, unknown>,
) {
  const timestamp = typeof data.aiOutreachUpdatedAt === 'string' ? data.aiOutreachUpdatedAt : new Date().toISOString();
  await adminDb.collection('agencies').doc(agencyId).collection('aiOutreachOwnerListingStatuses').doc(ownerListingId).set(
    {
      agencyId,
      ownerListingId,
      updatedAt: timestamp,
      ...data,
    },
    { merge: true },
  );
}

export async function launchAiOutreachCall(input: LaunchCallInput) {
  const { adminDb, callRef, call, settings, agencyName } = input;
  let dispatchSettings = settings;
  let deferredWarning: string | undefined;

  const claimDispatch = () => adminDb.runTransaction(async tx => {
    deferredWarning = undefined;
    // Acquire the shared phone lock before per-call locks. Otherwise two calls
    // can each lock their own row and deadlock while reading the shared history.
    const agency = adminDb.collection('agencies').doc(call.agencyId);
    const phoneRef = agency.collection('aiOutreachPhoneClaims').doc(createHash('sha256').update(normalizeAiOutreachPhone(call.ownerPhone)).digest('hex'));
    const priorContact = await tx.get(phoneRef);
    const current = await tx.get(callRef);
    const ownerRef = adminDb.collection('agencies').doc(call.agencyId).collection('aiOutreachOwnerListingStatuses').doc(call.ownerListingId);
    const owner = await tx.get(ownerRef);
    const actorId = call.createdBy || call.agentId;
    const actor = actorId ? await tx.get(adminDb.collection('users').doc(actorId)) : null;
    if (!current.exists || !['queued', 'scheduled'].includes(current.data()?.status) || current.data()?.providerDispatchStartedAt || current.data()?.vapiCallId) return false;
    if (!actor || actor.data()?.agencyId !== call.agencyId || !['agent', 'admin'].includes(actor.data()?.role)) throw new Error('Agentul nu mai are acces la agenție.');
    // Settings participate in the dispatch claim: a concurrent disable forces
    // the transaction to retry instead of launching with an earlier snapshot.
    const settingsRef = adminDb.collection('agencies').doc(call.agencyId).collection('aiOutreach').doc('settings');
    const currentSettings = await tx.get(settingsRef);
    const currentProspect = await tx.get(adminDb.collection('agencies').doc(call.agencyId).collection('ownerListingFavorites').doc(call.ownerListingId));
    const assignedOwner = prospectOwner(currentProspect.data() || {}, Date.now());
    dispatchSettings = withDefaultAiOutreachSettings(call.agencyId, currentSettings.data());
    const cancelBeforeDispatch = (code: string, message: string) => {
      const updatedAt = new Date().toISOString();
      tx.update(callRef, { status: 'canceled', outcome: 'uncalled', providerErrorCode: code, providerErrorMessage: message, updatedAt });
      if (!owner.data()?.latestAiCallId || owner.data()?.latestAiCallId === call.id) tx.set(ownerRef, { latestAiCallId: call.id, aiOutreachStatus: 'canceled', aiOutreachOutcome: 'uncalled', aiOutreachUpdatedAt: updatedAt, updatedAt }, { merge: true });
      return false;
    };
    if (actor.data()?.role !== 'admin' && assignedOwner && assignedOwner !== actorId) return cancelBeforeDispatch('prospect_reassigned', 'Prospectul este atribuit altui agent. Apelul nu a fost lansat.');
    if (priorContact.get('refused') || priorContact.get('blockCalls') || priorContact.get('whatsappJobId'))
      return cancelBeforeDispatch('owner_phone_duplicate', 'Verifică istoricul de contactare WhatsApp al proprietarului.');
    if (owner.data()?.aiDoNotCall === true) return cancelBeforeDispatch('owner_do_not_call', 'Proprietarul a refuzat contactarea. Apelul nu a fost lansat.');
    if (dispatchSettings.enabled !== true) {
      return cancelBeforeDispatch('outreach_disabled', 'Apelurile AI sunt dezactivate pentru această agenție. Apelul nu a fost lansat.');
    }
    const dispatchTime = new Date();
    const scheduledAt = current.data()?.scheduledAt;
    if (current.data()?.status === 'scheduled' && (typeof scheduledAt !== 'string' || !Number.isFinite(Date.parse(scheduledAt)))) {
      return cancelBeforeDispatch('outreach_invalid_schedule', 'Programarea apelului nu are o dată validă. Apelul nu a fost lansat.');
    }
    if (typeof scheduledAt === 'string' && Date.parse(scheduledAt) > dispatchTime.getTime()) {
      deferredWarning = 'Ora programării nu a sosit. Apelul rămâne programat și nu a fost lansat.';
      return false;
    }
    if (!isWithinCallWindow(dispatchTime, dispatchSettings)) return cancelBeforeDispatch('outreach_outside_window', 'Apelul nu a fost lansat: ora curentă din București este în afara intervalului permis.');
    const phone = normalizeAiOutreachPhone(current.data()?.ownerPhone);
    if (!/^0[237]\d{8}$/.test(phone)) throw new AiOutreachGuardError('Numărul proprietarului nu este valid pentru apel.', 400);
    if (phone !== normalizeAiOutreachPhone(call.ownerPhone)) throw new AiOutreachGuardError('Telefonul apelului s-a schimbat; recitește programarea.', 409);
    // Legacy calls predate phone claims and may store +40, 0040 or spaced phones.
    // Read agency history rather than relying on a raw-string equality query.
    const history = await tx.get(agency.collection('aiOutreachCalls'));
    const related = history.docs.filter(doc => doc.id !== call.id && normalizeAiOutreachPhone(doc.data().ownerPhone) === phone);
    const refused = related.find(doc => doc.data().result?.doNotCall === true || doc.data().outcome === 'do_not_call');
    const duplicate = related.find(doc => doc.data().status === 'calling' || (doc.data().status === 'completed' && doc.data().ownerListingId !== call.ownerListingId));
    const prospects = await tx.get(agency.collection('ownerListingFavorites'));
    const recordedContact = prospects.docs.find(doc => {
      const row = doc.data();
      // A planned task or a name match is not evidence of a completed contact.
      // New results freeze the phone at recording time; legacy rows have only
      // the prospect phone. Explicit null means identity was unavailable.
      const contactedPhone = Object.hasOwn(row, 'contactOutcomePhone') ? row.contactOutcomePhone : row.ownerPhone;
      return doc.id !== call.ownerListingId && normalizeAiOutreachPhone(contactedPhone) === phone
        && ['negative', 'follow_up'].includes(row.contactOutcome)
        && typeof row.contactOutcomeAt === 'string' && Number.isFinite(Date.parse(row.contactOutcomeAt));
    });
    if (refused || duplicate || recordedContact) {
      const reason = refused ? 'Proprietarul a refuzat contactarea la acest număr.' : recordedContact ? 'La acest număr există deja un rezultat de contact înregistrat pentru alt anunț.' : 'Numărul are deja un apel în curs sau un apel efectuat pentru alt anunț.';
      const updatedAt = new Date().toISOString();
      tx.update(callRef, { status: 'canceled', outcome: 'uncalled', providerErrorCode: refused ? 'owner_phone_do_not_call' : 'owner_phone_duplicate', providerErrorMessage: reason, updatedAt });
      if (!owner.data()?.latestAiCallId || owner.data()?.latestAiCallId === call.id) tx.set(ownerRef, { latestAiCallId: call.id, aiOutreachStatus: 'canceled', aiOutreachOutcome: 'uncalled', aiOutreachUpdatedAt: updatedAt, updatedAt }, { merge: true });
      return false;
    }
    const now = new Date().toISOString();
    tx.set(phoneRef, { callId: call.id, ownerListingId: call.ownerListingId, updatedAt: now }, {merge:true});
    tx.update(callRef, { status: 'calling', outcome: 'calling', providerDispatchStartedAt: now, updatedAt: now });
    tx.set(ownerRef, { agencyId: call.agencyId, ownerListingId: call.ownerListingId, latestAiCallId: call.id, aiOutreachStatus: 'calling', aiOutreachOutcome: 'calling', aiOutreachUpdatedAt: now, updatedAt: now }, { merge: true });
    return true;
  });
  let claimed = false;
  for (let attempt = 0; ; attempt += 1) {
    try { claimed = await claimDispatch(); break; }
    catch (error) {
      // Some Firestore backends close a contended transaction with code 3,
      // which the SDK does not retry. Retry only this aborted claim, never
      // the external provider request that follows a successful commit.
      if (attempt >= 2 || !(error instanceof Error) || (error as Error & { code?: number }).code !== 3 || !/transaction is invalid or closed/i.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
  if (!claimed) {
    const current = await callRef.get();
    return { call: { ...call, ...current.data() } as AiOutreachCall, warning: deferredWarning || current.data()?.providerErrorMessage || 'Apelul este deja lansat, anulat sau preluat de altă execuție. Nu a fost retrimis.' };
  }
  const persistProviderResult = async (patch: Record<string, unknown>) => adminDb.runTransaction(async tx => {
    const ownerRef = adminDb.collection('agencies').doc(call.agencyId).collection('aiOutreachOwnerListingStatuses').doc(call.ownerListingId);
    const [current, owner] = await Promise.all([tx.get(callRef), tx.get(ownerRef)]);
    // An end-of-call webhook can beat the HTTP create response. Its terminal
    // status is authoritative and must not be overwritten with "calling".
    if (current.data()?.status !== 'calling') return { ...call, ...current.data() } as AiOutreachCall;
    tx.set(callRef, patch, { merge: true });
    if (!owner.data()?.latestAiCallId || owner.data()?.latestAiCallId === call.id) tx.set(ownerRef, { latestAiCallId: call.id, aiOutreachStatus: patch.status, aiOutreachOutcome: patch.outcome, aiOutreachUpdatedAt: patch.updatedAt, updatedAt: patch.updatedAt }, { merge: true });
    return { ...call, ...current.data(), ...patch } as AiOutreachCall;
  });

  try {
    const vapiResult = await createVapiOutboundCall({ call, settings: dispatchSettings, agencyName });

    if (vapiResult.mode === 'not_configured') {
      const failedUpdate = {
        status: 'failed' as const,
        outcome: 'failed' as const,
        providerErrorCode: 'vapi_not_configured',
        providerErrorMessage: vapiResult.message,
        endedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return { call: await persistProviderResult(failedUpdate), warning: vapiResult.message };
    }

    const liveUpdate = {
      status: 'calling' as const,
      outcome: 'calling' as const,
      vapiCallId: vapiResult.vapiCallId,
      callerNumber: vapiResult.callerNumber || null,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return { call: await persistProviderResult({ ...liveUpdate, providerRawCreateResponse: vapiResult.raw }) };
  } catch (providerError) {
    const rejected = providerError instanceof VapiDispatchError && providerError.definitivelyRejected;
    const failedUpdate = {
      status: rejected ? 'failed' as const : 'calling' as const,
      outcome: rejected ? 'failed' as const : 'needs_human_review' as const,
      providerErrorCode: rejected ? 'vapi_create_failed' : 'vapi_create_unknown',
      providerErrorMessage: providerError instanceof Error ? providerError.message : 'Vapi call create failed.',
      endedAt: rejected ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
    return { call: await persistProviderResult(failedUpdate), message: failedUpdate.providerErrorMessage };
  }
}
