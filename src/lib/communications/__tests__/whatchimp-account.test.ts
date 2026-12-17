import {afterEach,afterAll,describe,expect,it,vi} from 'vitest';
import {Firestore} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {botChoices,discoverBots} from '../prospecting/discovery';
import {question,asksCollaboration,conversationStep} from '../prospecting/collaboration';

import {effectiveLimit,monthId,saveAccount,wcBudget} from '../prospecting/account';
import {settingsSchema} from '../prospecting/settings';
import {scanPlan} from '../prospecting/plan-scanner';
import {temporaryLink,readTemporaryPath} from '../prospecting/document-access';
import {createHmac} from 'node:crypto';
import {checkSavedAccount,provisionHook,signedEvent,submitTemplate,templateDraft} from '../prospecting/platform-management';
import {platformMessages,sendPlatform} from '../prospecting/platform';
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
it('requires a clear collaboration question and no owner variables',()=>{
  const text='Bună ziua! '+question;
  expect(asksCollaboration(text)).toBe(true);
  expect(settingsSchema.safeParse({variables:['name']}).success).toBe(false);
  const c={previous:text,approvedFee:'2%',uploads:true};
  const acceptance=conversationStep('Da',c);
  expect(acceptance).toMatchObject({decision:'collaborates'});
  expect(acceptance?.reply).toContain('adresa completă');
  expect(acceptance?.reply).not.toContain('[DRAFT_PDF]');
  const proposal=conversationStep('Strada Teiului 4, Iași',{...c,decision:'collaborates'});
  for(const phrase of ['[DRAFT_PDF]','2%','exclusivitate','anexa','prima vizionare'])expect(proposal?.reply).toContain(phrase);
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
it('checks signed callbacks against the original body, time and either rotation signature',()=>{
  const ts=String(Math.floor(Date.now()/1000)),id='evt_example',raw='{"test":true}';
  const secret='whsec_'+Buffer.from('unit-key').toString('base64');
  const mac=createHmac('sha256','unit-key').update(id+'.'+ts+'.'+raw).digest('base64');
  const h=new Headers({'webhook-id':id,'webhook-timestamp':ts,'webhook-signature':'v1,wrong v1,'+mac});
  expect(signedEvent(raw,h,secret)).toBe(true);
  expect(signedEvent(raw+' ',h,secret)).toBe(false);
  h.set('webhook-timestamp','1');expect(signedEvent(raw,h,secret)).toBe(false);
});
it('uses the modern channel API, paginates history, keeps media IDs, and sends only to the mock',async()=>{
  const f=vi.fn(async(url:string,opts:RequestInit)=>{
    expect(url).not.toContain('wc_live_');expect(new Headers(opts.headers).get('authorization')).toBe('Bearer wc_live_mock');
    if(opts.method==='POST'){
      expect(JSON.parse(String(opts.body))).toEqual({from:'ch_abc',to:'+40700000000',template:{name:'demo',language:'ro'}});
      expect(new Headers(opts.headers).get('idempotency-key')).toBeTruthy();
      return Response.json({channel:{id:'ch_abc'},id:'msg_sent',status:'accepted'});
    }
    const last=url.includes('cursor=next');
    return Response.json({data:last?[]:[{id:'msg_1',channel:{id:'ch_abc'},created_at:new Date().toISOString(),direction:'incoming',type:'document',media:{id:'med_1',filename:'plan.pdf'}}],has_more:!last,next_cursor:last?null:'next'});
  });
  vi.stubGlobal('fetch',f);
  const items=await platformMessages('wc_live_mock','ch_abc','40700000000',new Date().toISOString());
  expect(items[0]).toMatchObject({sender:'subscriber',message_content:{document:{mediaId:'med_1'}}});
  expect(await sendPlatform('wc_live_mock','ch_abc','40700000000',{template:{name:'demo',language:'ro',parameters:[]}},'job1')).toBe('msg_sent');
  expect(f).toHaveBeenCalledTimes(3);
});
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('agent account',()=>{
  if(process.env.FIRESTORE_EMULATOR_HOST&&!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('Local emulator required');
  const db=new Firestore({projectId:'demo-imo-wc-settings'});
  afterAll(()=>db.terminate());
  it('connects without templates, provisions one signed endpoint and checks owner and edit revision',async()=>{
    vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','synthetic');vi.stubEnv('APP_BASE_URL','https://imodeus.ro');
    const actor={agencyId:randomUUID(),uid:randomUUID(),role:'agent'},other={...actor,uid:randomUUID()};
    for(const a of [actor,other])await db.collection('users').doc(a.uid).set(a);
    const root=db.collection('whatsappProspecting').doc(actor.agencyId);
    await root.set({settings:{paused:true,agentId:actor.uid}});
    let hook:any,created=0;
    const template={name:'colaborare',id:'tpl_example',channel_ids:['ch_mock'],channel:'whatsapp',category:'marketing',format:'standard',language:'ro',body:question,status:'approved',sendable:true,updated_at:new Date().toISOString()};
    const f=vi.fn(async(url:string,o:RequestInit)=>{
      const path=new URL(url).pathname.replace('/v1','');
      if(path==='/me')return Response.json({workspace:{id:'ws_a'},can:['chats:read','send:write','templates:read','webhooks:write']});
      if(path==='/channels')return Response.json({data:[{id:'ch_mock',phone:'+40700000000',type:'whatsapp',status:'connected'}],has_more:false});
      if(path==='/webhook_endpoints'){created++;hook={...JSON.parse(String(o.body)),id:'we_mock',secret:'whsec_fake',status:'on'};return Response.json(hook);}
      if(path==='/webhook_endpoints/we_mock')return Response.json(hook);
      if(path==='/templates'&&o.method==='GET')return Response.json({data:[],has_more:false});
      if(path==='/templates/preview')return Response.json({valid:true,problems:[],warnings:[]});
      if(path.startsWith('/templates'))return Response.json({...template,status:o.method==='GET'?'approved':'pending'});
      throw Error('Unexpected');
    });
    vi.stubGlobal('fetch',f);
    const connected=await connectWhatChimp(db,actor,{name:'Nordia Homes',token:'wc_live_mock',phoneId:'ch_mock',botId:'ch_mock',currency:'EUR'});
    expect(connected).toMatchObject({modern:true,templates:0,webhook:''});
    await provisionHook(db,actor,connected.id);await provisionHook(db,actor,connected.id);expect(created).toBe(1);
    expect(hook.url).not.toContain('key=');
    const rotated=await connectWhatChimp(db,actor,{name:'Nordia Homes',token:'wc_live_rotated',phoneId:'ch_mock',botId:'ch_mock',currency:'EUR',replaceKey:true});
    expect(rotated.id).toBe(connected.id);
    const status=await checkSavedAccount(db,actor,connected.id);
    expect(status).toMatchObject({hook:true,phone:'+40700000000'});expect(status.savedAt).toBeTruthy();
    expect(JSON.stringify(status)).not.toContain('wc_live');
    expect(new Headers(f.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe('Bearer wc_live_rotated');
    expect(created).toBe(1);
    await expect(checkSavedAccount(db,other,connected.id)).rejects.toThrow();
    const draft={name:template.name,body:question,connectionId:connected.id};
    const saved=await templateDraft(db,actor,{...draft,action:'saveTemplateDraft'});
    expect(await templateDraft(db,other,{action:'listTemplates'})).toEqual({drafts:[]});
    await expect(templateDraft(db,actor,{...saved,action:'deleteTemplateDraft',savedAt:'stale'})).rejects.toThrow();
    await expect(submitTemplate(db,other,draft)).rejects.toThrow();
    const rich={...draft,footer:'Nordia Homes',header:{type:'document',example:'med_file',filename:'prezentare.pdf'},buttons:[{type:'quick_reply',text:'Da'}]};
    await expect(submitTemplate(db,actor,rich)).rejects.toThrow('Reîncarcă fișierul');
    await db.collection('agencies').doc(actor.agencyId).collection('channelConnections').doc(connected.id).collection('templateMedia').doc('med_file').set({channel:'ch_mock',type:'document'});
    const stored=await templateDraft(db,actor,{...rich,action:'saveTemplateDraft'});
    expect(stored).toMatchObject({header:rich.header,buttons:rich.buttons,footer:rich.footer});
    expect(await submitTemplate(db,actor,{...rich,action:'previewTemplate'})).toMatchObject({valid:true});
    const previewCall=f.mock.calls.at(-1)!;
    expect(previewCall[0]).toContain('/templates/preview');
    expect(JSON.parse(String(previewCall[1]?.body))).toMatchObject({header:{type:'document',example:'med_file'},buttons:rich.buttons});
    expect(await submitTemplate(db,actor,draft)).toEqual({status:'PENDING'});
    await expect(submitTemplate(db,actor,{...draft,providerId:template.id})).rejects.toThrow();
    expect(await submitTemplate(db,actor,{...draft,providerId:template.id,updatedAt:template.updated_at})).toEqual({status:'PENDING'});
    expect((await root.get()).get('whatChimp.mode')).toBe('locked');
    expect(f.mock.calls.some(([url])=>url.endsWith('/messages'))).toBe(false);
  });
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
