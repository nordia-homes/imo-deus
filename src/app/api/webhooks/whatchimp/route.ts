import { adminDb } from '@/firebase/admin';
import { readBoundedText } from '@/lib/romimo/transport';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { stableId, secretMatches } from '@/lib/communications/crypto';

// The callback is a wake-up signal. Only API-authenticated history can create
// messages, trigger responses, or change contact permissions.
export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const connectionId = params.get('connection') || '';
  const key = params.get('key') || '';
  if (!/^[a-f0-9]{64}$/.test(connectionId) || !key) return new Response(null,{status:403});
  const secrets = await adminDb.collection('communicationSecrets').doc(connectionId).get();
  if (!secretMatches(stableId(key),secrets.get('webhookHash') || '')) return new Response(null,{status:403});
  let data;
  try {
    const raw = await readBoundedText(request.body,128000);
    data = request.headers.get('content-type')?.includes('form-urlencoded') ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
  } catch { return new Response(null,{status:400}); }
  const value = data?.data || data || {};
  const local = normalizeRomanianPhone(value.phone_number || value.subscriber?.phone_number || value.subscriber_id ||
    value.wa_id || value.from || value.to);
  if (!/^0[237]\d{8}$/.test(local)) return new Response(null,{status:422});
  const phone = '40'+local.slice(1);
  const agencyId=secrets.get('agencyId');
  const root=await adminDb.collection('whatsappProspecting').doc(agencyId).get();
  const gate=root.get('whatChimp');
  if (gate?.mode==='test' && gate.connectionId===connectionId && gate.phone===phone)
    await adminDb.collection('agencies').doc(agencyId).collection('channelConnections').doc(connectionId)
      .update({testWebhook:stableId(connectionId,phone)});
  await adminDb.collection('whatChimpSync').doc(stableId(connectionId,phone)).set({
    agencyId:secrets.get('agencyId'),connectionId,phone,due:Date.now(),attempts:0,
  });
  return new Response(null,{status:202});
}
