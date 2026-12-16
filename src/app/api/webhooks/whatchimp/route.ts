import { adminDb } from '@/firebase/admin';
import { readBoundedText } from '@/lib/romimo/transport';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import {signedEvent} from '@/lib/communications/prospecting/platform-management';
import { stableId, secretMatches, unseal } from '@/lib/communications/crypto';

// The callback is a wake-up signal. Only API-authenticated history can create
// messages, trigger responses, or change contact permissions.
export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const connectionId = params.get('connection') || '';
  const key = params.get('key') || '';
  if (!/^[a-f0-9]{64}$/.test(connectionId)) return new Response(null,{status:403});
  const secrets = await adminDb.collection('communicationSecrets').doc(connectionId).get();
  const signed=Boolean(secrets.get('signingSecret'));
  if (!signed && (!key||!secretMatches(stableId(key),secrets.get('webhookHash') || ''))) return new Response(null,{status:403});
  let data;
  try {
    const raw = await readBoundedText(request.body,128000);
    if(signed&&!signedEvent(raw,request.headers,unseal(secrets.get('signingSecret'))))return new Response(null,{status:403});
    data = request.headers.get('content-type')?.includes('form-urlencoded') ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
  } catch { return new Response(null,{status:400}); }
  const value = data?.data || data || {};
  if(signed){
    if(data?.id!==request.headers.get('webhook-id'))return new Response(null,{status:403});
    if(data.test===true)return new Response(null,{status:204});
    if(data.test!==false||data.channel?.type!=='whatsapp'||!data.channel.id||
      stableId(secrets.get('agencyId'),'whatsapp',data.channel.id)!==connectionId)return new Response(null,{status:403});
    if(!['message.incoming','message.outgoing','message.delivered','message.read','message.failed'].includes(data.type)||!data.contact?.phone)
      return new Response(null,{status:204});
  }
  const direction=signed?(data.type==='message.incoming'?'incoming':'outgoing'):params.get('direction');
  const local = (signed?[data.contact.phone]:[value.subscriber?.phone_number,value.subscriber?.wa_id,value.wa_id,
    direction==='outgoing'?value.to:value.from,value.phone_number,value.subscriber_id,value.from,value.to])
    .filter(x=>typeof x==='string'||typeof x==='number').map(x=>normalizeRomanianPhone(String(x))).find(x=>/^0[237]\d{8}$/.test(x))||'';
  if (!/^0[237]\d{8}$/.test(local)) return new Response(null,{status:signed?204:422});
  const phone = '40'+local.slice(1);
  const agencyId=secrets.get('agencyId');
  const root=await adminDb.collection('whatsappProspecting').doc(agencyId).get();
  const gate=root.get('whatChimp');
  if(signed&&(gate?.connectionId!==connectionId||gate.mode==='locked'||gate.mode==='test'&&gate.phone!==phone))return new Response(null,{status:204});
  if (gate?.mode==='test' && gate.connectionId===connectionId && gate.phone===phone)
    await adminDb.collection('agencies').doc(agencyId).collection('channelConnections').doc(connectionId)
      .update({testWebhook:stableId(connectionId,phone),
        ...(direction==='incoming'||direction==='outgoing'?{['testWebhook_'+direction]:stableId(gate.id,connectionId,phone)}:{})});
  await adminDb.collection('whatChimpSync').doc(stableId(connectionId,phone)).set({
    agencyId:secrets.get('agencyId'),connectionId,phone,due:Date.now(),attempts:0,
  });
  return new Response(null,{status:202});
}
