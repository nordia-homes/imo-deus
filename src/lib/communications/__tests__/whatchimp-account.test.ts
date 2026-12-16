import {afterEach,afterAll,describe,expect,it,vi} from 'vitest';
import {Firestore} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {botChoices,discoverBots} from '../prospecting/discovery';
import {campaignTemplates,asksCollaboration,conversationStep} from '../prospecting/collaboration';
import {validReminder} from '../prospecting/follow';
import {effectiveLimit,monthId,saveAccount,wcBudget} from '../prospecting/account';
import {settingsSchema} from '../prospecting/settings';
import {scanPlan} from '../prospecting/plan-scanner';
import {temporaryLink,readTemporaryPath} from '../prospecting/document-access';
import {connectWhatChimp} from '../prospecting/whatchimp';
import {pilotAction} from '../prospecting/pilot';
import {budgetReservation} from '../model';

vi.mock('@/firebase/admin',()=>({adminStorage:{}}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();});
const sample={status:'1',message:{whatsapp_bots_details:[{id:123,phone_number_id:'12345678901234567',display_phone_number:'+40 700000000',currency:'EUR',token:'not-for-ui'},{id:123,phone_number_id:'12345678901234567',display_phone_number:'+40 700000000',currency:'EUR'},{whatsapp_bot_id:'79',phone_number_id:1234567890123456789}]}};
it('keeps identifiers paired and redacts secret data, never rounding unsafe numeric IDs',()=>{
  expect(botChoices(sample)).toEqual([{botId:'123',phoneId:'12345678901234567',display:'+40 700000000',currency:'EUR'},{botId:'79',phoneId:'',display:'',currency:''}]);
  expect(botChoices({status:'0',...sample.message})).toEqual([]);
});
it('does not echo an API error containing a token',async()=>{
  vi.stubGlobal('fetch',async()=>{throw Error('fake-private-token')});
  await expect(discoverBots('fake-private-token')).rejects.toThrow('identifica numerele');
});
it('uses five named Romanian messages without owner variables, with a single collaboration question',()=>{
  const texts=campaignTemplates();
  expect(new Set(texts.map(t=>t.name)).size).toBe(5);
  for(const t of texts){expect(t.body).not.toContain('{{');expect(t.name).toMatch(/^[a-z0-9_]+$/);}
  for(const t of texts.slice(0,3))expect(asksCollaboration(t.body)).toBe(true);
  expect(validReminder('plan',texts[3].body)).toBe(true);
  expect(validReminder('reopen',texts[4].body)).toBe(true);
  expect(settingsSchema.safeParse({variables:['name']}).success).toBe(false);
  const c={previous:texts[1].body,approvedFee:'2%',uploads:true};
  const acceptance=conversationStep('Da',c);
  expect(acceptance).toMatchObject({decision:'collaborates',contract:true});
  for(const phrase of ['[DRAFT_PDF]','2%','exclusivitate','anexa','prima vizionare','[RLV_UPLOAD]'])expect(acceptance?.reply).toContain(phrase);
  expect(conversationStep('Nu',c)?.decision).toBe('does_not_collaborate');
  expect(conversationStep('Negociem comisionul?',c)?.transfer).toBe(true);
  expect(conversationStep('STOP',c)?.closed).toBe(true);
});
it('caps reserved plus settled WhatsApp expenses and rolls over at Bucharest midnight',()=>{
  const cap=effectiveLimit({whatChimpProfile:{limitMicros:450000000}},undefined,'EUR');
  expect(cap).toBe(150000000);
  expect(()=>budgetReservation(cap,149900000,90000,10001)).toThrow();
  expect(budgetReservation(cap,149900000,90000,10000)).toBe(100000);
  expect(effectiveLimit(undefined,{limitMicros:200},'USD')).toBe(0);
  vi.setSystemTime(new Date('2026-12-31T21:59:59Z'));expect(monthId()).toBe('wc-2026-12-EUR');
  vi.setSystemTime(new Date('2026-12-31T22:00:00Z'));expect(monthId()).toBe('wc-2027-01-EUR');
});
it('only accepts a complete authenticated private ClamAV verdict',async()=>{
  vi.stubEnv('SALES_DOCUMENT_SCAN_URL','https://scanner.example/scan');vi.stubEnv('SALES_DOCUMENT_SCAN_TOKEN','test-only');
  const bytes=Buffer.from('%PDF-1.6\n%%EOF');
  const f=vi.fn(async(_url:string,options:RequestInit)=>{
    expect(options.redirect).toBe('error');expect(options.body).toBeInstanceOf(FormData);
    return Response.json({safe:true,infected:false,provider:'clamav-private'});
  });
  vi.stubGlobal('fetch',f);
  await scanPlan(bytes,'application/pdf');
  for(const v of [{safe:true},{safe:false,infected:true},{safe:true,infected:true,provider:'clamav-private'}]){
    f.mockResolvedValueOnce(Response.json(v));await expect(scanPlan(bytes,'application/pdf')).rejects.toThrow();
  }
  await expect(scanPlan(Buffer.from('%PDF-1.6 /JavaScript'), 'application/pdf')).rejects.toThrow();
  expect(f).toHaveBeenCalledTimes(4);
});
it('limits encrypted temporary links to the issued private file and expiry',()=>{
  vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','synthetic-only');
  const path='privateCommunications/agency/rlv/'+'a'.repeat(64);
  const url=new URL(temporaryLink(path,10000));const token=decodeURIComponent(url.hash.slice(1));
  expect(url.search).toBe('');expect(readTemporaryPath(token)).toEqual(path);
  expect(()=>temporaryLink('privateCommunications/agency/other',1000)).toThrow();
  vi.setSystemTime(new Date(Date.now()+11000));expect(()=>readTemporaryPath(token)).toThrow();
});
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('agent account',()=>{
  if(process.env.FIRESTORE_EMULATOR_HOST&&!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('Local emulator required');
  const db=new Firestore({projectId:'demo-imo-wc-settings'});
  afterAll(()=>db.terminate());
  it('lets the configuring agent save an isolated profile, rejects swaps, foreign edits and activation',async()=>{
    vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-only');
    const actor={agencyId:randomUUID(),uid:randomUUID(),role:'agent'},other={...actor,uid:randomUUID()};
    for(const a of [actor,other])await db.collection('users').doc(a.uid).set(a);
    const root=db.collection('whatsappProspecting').doc(actor.agencyId);
    const profile={...settingsSchema.parse({approvedFee:'2%',vision:true,uploads:true}),monthly:150,currency:'EUR'};
    await saveAccount(db,actor,{profile,version:''});
    const http=vi.fn(async(url:string)=>{
      if(url.endsWith('/myInfo'))return Response.json(sample);
      if(url.endsWith('/template/list'))return Response.json({status:1,message:[]});
      throw Error('Unexpected network');
    });
    vi.stubGlobal('fetch',http);
    const data={token:'synthetic-key',currency:'EUR',phoneId:'12345678901234567',botId:'123',name:'Nordia Homes',discovered:true};
    await expect(connectWhatChimp(db,actor,{...data,botId:'987'})).rejects.toThrow();
    await connectWhatChimp(db,actor,data);
    const v=(await root.get()).get('version');
    await expect(saveAccount(db,other,{profile,version:v})).rejects.toThrow();
    await expect(saveAccount(db,actor,{profile:{...profile,monthly:151},version:v})).rejects.toThrow();
    await expect(pilotAction(db,actor,{action:'allowLive',version:v,confirmation:'PRODUCȚIE'})).rejects.toThrow();
    const ref=wcBudget(db,actor.agencyId);await ref.update({spentMicros:8000000,reservedMicros:2000000});
    await expect(saveAccount(db,actor,{profile:{...profile,monthly:9},version:v})).rejects.toThrow();
    await saveAccount(db,actor,{profile:{...profile,monthly:100},version:v});
    expect((await ref.get()).data()).toMatchObject({spentMicros:8000000,reservedMicros:2000000,limitMicros:100000000});
    expect((await root.get()).get('whatChimp.mode')).toBe('locked');
    expect((await db.collection('whatChimpOperations').get()).empty).toBe(true);
    expect(http.mock.calls.some(([url])=>url.endsWith('/send'))).toBe(false);
  });
});
