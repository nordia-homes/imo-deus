import './owner-provider-fixture';
import {readFile} from 'node:fs/promises';
import {inspectPlan,planVerdict} from '../prospecting/rlv';
import {randomUUID} from 'node:crypto';
import {Firestore} from 'firebase-admin/firestore';
import {afterEach,afterAll,describe,expect,it,vi} from 'vitest';
import {POST} from '@/app/api/communications/prospecting/route';
import {GET as draftPdf} from '@/app/api/communications/whatchimp-demo/draft/route';
import {GET as planPdf} from '@/app/api/communications/whatchimp-demo/rlv/route';
import {stableId} from '../crypto';
import {queueMessage,drainOutbound} from '../outbound';
import {runAgency} from '../prospecting/worker';
import {checkDestination} from '../prospecting/isolation';
import {activeDraft} from '../prospecting/drafts';
import {ingestMessage,listMessages} from '../server';
import {ownerProperty} from '../owner-inbox';
import {reviewReply} from '../prospecting/jarvis';
import {report} from '../prospecting/report';

let auth:any;
vi.mock('@/lib/ai-assistant/access',()=>({assistantContext:async()=>auth,collectionFor:(c:any,n:string)=>c.adminDb.collection('agencies').doc(c.agencyId).collection(n)}));
vi.mock('@/firebase/admin',()=>({adminStorage:{bucket:()=>{throw Error('Pilot must not access the agency PDF')}}}));
vi.mock('../prospecting/plan-scanner',()=>({planScannerReady:async()=>false}));

it.each([['draft',draftPdf],['rlv',planPdf]] as const)('serves the exact synthetic %s PDF without access to agency storage',async (name,serve)=>{
  const response=await serve();
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('application/pdf');
  expect(Buffer.from(await response.arrayBuffer())).toEqual(await readFile('public/whatchimp-test-'+name+'.pdf'));
});

it('reads the public synthetic RLV using the same local parser as uploads',async()=>{
  const bytes=await readFile('public/whatchimp-test-rlv.pdf');
  const {assessment}=await inspectPlan(bytes,'application/pdf');
  expect(planVerdict(assessment,{propertyType:'apartment',title:'Apartament TEST'}).status).toBe('complete');
},30000);

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('isolated WhatChimp pilot',()=>{
  if(process.env.FIRESTORE_EMULATOR_HOST && !/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('Local emulator required');
  const db=new Firestore({projectId:'demo-imo-whatchimp-pilot'});
  afterAll(async()=>{await db.terminate();});
  afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();});
  async function setup() {
    const agencyId=randomUUID(),uid=randomUUID(),phone='40712345678';
    auth={agencyId,uid,adminDb:db,role:'admin'};
    const root=db.collection('whatsappProspecting').doc(agencyId);
    const agency=db.collection('agencies').doc(agencyId);
    vi.stubEnv('APP_BASE_URL','https://pilot.example');
    vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','fake-only');
    vi.stubEnv('OPENAI_API_KEY','fake-only');
    const sent:URLSearchParams[]=[];
    vi.stubGlobal('fetch',vi.fn(async(url:string,opts:RequestInit)=>{
      if(url.endsWith('/template/list'))return Response.json({status:1,message:[{template_name:'hello',locale:'ro',status:'Approved',category:'marketing',
        body_content:'Anunțul {{1}}. Sunteți de acord să colaborăm?'}]});
      if(!url.endsWith('/whatsapp/send'))throw Error('Unexpected HTTP');
      sent.push(opts.body as URLSearchParams);
      return Response.json({status:1,wa_message_id:randomUUID()});
    }));
    async function post(action:string,data:Record<string,unknown>={},status=200) {
      const response=await POST(new Request('https://pilot.example/api/communications/prospecting',{method:'POST',
        headers:{'content-type':'application/json'},body:JSON.stringify({action,...data})}));
      const result=await response.json();
      expect(response.status,JSON.stringify(result)).toBe(status);
      return result;
    }
    await db.collection('users').doc(uid).set({role:'admin',agencyId});
    await root.set({settings:{paused:true,collect:true,approvedFee:'5%'},contractDraft:{id:'real'}});
    const {id}=await post('connect',{name:'Pilot',token:'fake-token',phoneId:String(Date.now()),botId:'567',currency:'EUR'});
    const version=(await root.get()).get('version');
    expect((await root.get()).get('whatChimp.mode')).toEqual('locked');
    await db.collection('communicationWorkerProgress').doc('prospecting').set({at:Date.now()});
    for(const category of ['marketing','service'])await db.collection('whatChimpRates').doc(category).set({category,prefix:'40',
      currency:'EUR',validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:category==='marketing'?100:0});
    const budget=agency.collection('communicationBudgets').doc((await import('../prospecting/account')).monthId());
    const settings={mode:'automatic',connectionId:id,template:'hello',language:'ro',variables:['title'],collect:true,reminders:2};
    const request={phone,settings};
    expect((await post('checkTest',request)).ready).toBe(false);
    await budget.set({limitMicros:300});
    const check=await post('checkTest',request);
    expect(check.ready).toBe(true);
    expect(check.preview).toContain('TEST ImoDeus');
    const prepare={...request,preview:check.preview,repeat:'0712345678',confirmed:true,version};
    return {agency,root,post,prepare,id,uid,phone,sent,agencyId};
  }

  it('requires an administrator, explicit consent, matching numbers and separate start, rejects unverified documents',async()=>{
    const {post,prepare,root,sent}=await setup();
    auth.role='agent';
    await post('prepareTest',prepare,403);
    auth.role='admin';
    await post('prepareTest',{...prepare,repeat:'0723456789'},400);
    await post('prepareTest',{...prepare,confirmed:false},400);
    await post('prepareTest',{...prepare,phone:'0712345678,0723456789'},400);
    await post('prepareTest',{...prepare,settings:{...prepare.settings,uploads:true}},409);
    await post('prepareTest',{...prepare,preview:'alt mesaj'},409);
    const {version}=await post('prepareTest',prepare);
    await post('pause',{paused:false,version},409);
    await post('save',{version,settings:prepare.settings},409);
    await post('allowLive',{version,confirmation:'PRODUCȚIE'},409);
    await runAgency(db,auth.agencyId);await drainOutbound(db);
    expect((await root.get()).get('settings')).toMatchObject({paused:true,collect:false,send:true,reminders:0,approvedFee:'2%'});
    expect(sent).toHaveLength(0);
  },60000);

  it('runs the invitation and contract only on the synthetic prospect, isolates CRM, blocks stale jobs and fails closed on exit',async()=>{
    const {agency,root,post,prepare,id,uid,phone,sent,agencyId}=await setup();
    const other='40711111222';
    const regular={agencyId,channel:'whatsapp',connectionId:id,id:stableId(id,other),externalParticipantId:other,assigneeId:uid,
      name:'Other',lastInboundAt:new Date().toISOString(),collaboratorIds:[],propertyIds:[],version:1};
    await agency.collection('conversations').doc(regular.id).set(regular);
    const message={text:'hello',requestId:randomUUID()};
    await expect(queueMessage(db,auth,regular.id,message)).rejects.toThrow('blocată');
    const {version}=await post('prepareTest',prepare);
    const gate=(await root.get()).get('whatChimp');
    const item=root.collection('items').doc(gate.listingId);
    const permission=db.collection('whatChimpOperations').doc(agencyId);
    await post('pause',{version,paused:false,testId:gate.id},403);
    await permission.set({mode:'test',connectionId:id,testId:'other-session'});
    await post('pause',{version,paused:false,testId:gate.id},403);
    await permission.update({testId:gate.id});
    const start=await post('pause',{version,paused:false,testId:gate.id});
    await expect(queueMessage(db,auth,regular.id,message)).rejects.toThrow('blocată');
    await runAgency(db,agencyId);
    const row=(await item.get()).data()!;
    expect(row,row.reason).toMatchObject({test:true,state:'queued',consent:true});
    expect((await agency.collection('ownerListingFavorites').get()).empty).toBe(true);
    expect((await db.collection('ownerListings').doc(item.id).get()).exists).toBe(false);
    const chat=agency.collection('conversations').doc(row.conversationId);
    const c=(await chat.get()).data()! as any;
    const inbox=await listMessages(db,auth,chat.id);
    expect(inbox.ownerProperty).toMatchObject({id:item.id,title:expect.stringContaining('TEST')});
    expect(inbox.ownerProperty).not.toHaveProperty('phone');
    expect(await ownerProperty(db,{...auth,agencyId:randomUUID()},c)).toBeNull();
    expect(await ownerProperty(db,auth,{...c,id:randomUUID()})).toBeNull();
    await expect(checkDestination(db,{...c,externalParticipantId:other},uid)).rejects.toThrow('blocată');
    await expect(checkDestination(db,c,uid,undefined,'old-session')).rejects.toThrow('blocată');
    await expect(checkDestination(db,c,'other')).rejects.toThrow('blocată');
    await permission.delete();
    expect((await listMessages(db,auth,chat.id)).deliveryLocked).toBe(true);
    await expect(checkDestination(db,c,uid,undefined,gate.id)).rejects.toThrow('blocată');
    await permission.set({mode:'test',connectionId:id,testId:gate.id});
    await drainOutbound(db);await drainOutbound(db);
    expect(sent.map(p=>p.get('phone_number'))).toEqual([phone]);
    expect(sent[0].get('variable1')).toContain('TEST');
    const connection=(await agency.collection('channelConnections').doc(id).get()).data()!;
    const sentAt=new Date(Date.now()-120000).toISOString();
    await item.update({acceptedAt:sentAt});
    await chat.update({lastOutboundAt:sentAt,lastMessageAt:sentAt});
    await chat.collection('messages').doc(row.jobId).update({createdAt:sentAt});
    await ingestMessage(db,connection as any,{channel:'whatsapp',accountId:connection.externalId,externalId:randomUUID(),
      direction:'received',participantId:phone,text:'Da',createdAt:new Date(Date.now()-60000).toISOString(),attachments:[]});
    const config=(await root.get()).data()!;
    await reviewReply(db,auth,item,(await item.get()).data()!,config.settings,config.revision);
    await drainOutbound(db);
    expect(sent[1]?.get('message')).toContain('adresa completă');
    const respond=async(text:string)=>{
      const job=(await item.get()).get('replyJob');
      const prior=await chat.collection('messages').get();
      for(const d of prior.docs)await d.ref.update({createdAt:new Date(Date.parse(d.get('createdAt'))-240000).toISOString()});
      await chat.collection('messages').doc(job).update({createdAt:sentAt});
      await chat.update({lastInboundAt:new Date(Date.now()-180000).toISOString(),lastOutboundAt:sentAt,lastMessageAt:sentAt});
      await ingestMessage(db,connection as any,{channel:'whatsapp',accountId:connection.externalId,externalId:randomUUID(),
        direction:'received',participantId:phone,text,createdAt:new Date(Date.now()-60000).toISOString(),attachments:[]});
      await reviewReply(db,auth,item,(await item.get()).data()!,config.settings,config.revision);
      await drainOutbound(db);
    };
    await respond('București, Strada Exemplu 5, bl. A, sc. 1, ap. 2');
    expect(sent[2]?.get('message')).toContain('https://pilot.example/api/communications/whatchimp-demo/draft');
    expect(sent[2]?.get('message')).toContain('2%');
    expect(sent[2]?.get('message')).not.toContain('releveul');
    await respond('Da');
    expect(sent[3]?.get('message')).toContain('releveul');
    expect((await root.get()).get('slots')).toBeUndefined();
    expect((await agency.collection('ownerListingFavorites').get()).empty).toBe(true);
    const today=new Date().toISOString().slice(0,10);
    const stats=await report(db,agencyId,{from:today,to:today,costs:{subscription:0,infrastructure:0,eur:5,usd:4},source:'',agent:'',search:''});
    expect(stats.selected).toBe(0);
    const queued=await queueMessage(db,auth,chat.id,{text:'test suspendat',requestId:randomUUID()});
    await post('pause',{version:start.version,paused:true});
    await drainOutbound(db);
    const job=db.collection('communicationOutboundJobs').doc(queued.messageId!);
    expect((await job.get()).get('status')).toBe('deferred');
    const close=await post('closeTest',{version:(await root.get()).get('version')});
    expect((await root.get()).get('settings')).toMatchObject({paused:true,send:false,collect:false,approvedFee:'5%'});
    expect((await activeDraft(db,auth))?.id).toBe('real');
    await post('allowLive',{version:close.version,confirmation:'PRODUCȚIE'},403);
    await permission.set({mode:'live',connectionId:id});
    await post('allowLive',{version:close.version,confirmation:'PRODUCȚIE'});
    await job.update({resumeAt:0});await drainOutbound(db);
    expect((await job.get()).get('status')).toBe('failed');
    expect(sent).toHaveLength(4);
    expect((await agency.collection('communicationConsents').doc(stableId(id,phone,'marketing')).get()).get('status')).toBe('expired');
  },60000);
});
