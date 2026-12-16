import { Firestore } from 'firebase-admin/firestore';
import { describe, it, expect, vi, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { stableId } from '../crypto';
import { reserveDispatch, workspace, isIntroduction } from '../prospecting/dispatch';
import { settingsSchema, defaults, quota, localTime } from '../prospecting/settings';
import { parseTemplates, sendWhatChimp } from '../prospecting/whatchimp';
import { pipeline } from '../prospecting/report';
import { stopRequest } from '../optout';
import type { Conversation, Connection } from '../model';
vi.mock('@/lib/firebase-app-hosting',()=>({requireAgencyUserFromBearerToken:vi.fn()}));

it('reports unique owners, separates currencies and leaves empty rates undefined',()=>{
  expect(pipeline([]).rate).toBeNull();
  const row={phone:'0712345678',acceptedAt:'2026-12-01',state:'read',lastReply:'Da',currency:'EUR',settledMicros:120000};
  expect(pipeline([row,{...row,settledMicros:0},{...row,phone:'0722222222',currency:'RON',lastReply:''}]))
    .toMatchObject({contacted:2,replies:1,rate:50,costs:{EUR:0.12,RON:0.12}});
});
it('enforces a rolling hour across wall-clock boundaries and after lowering personal limits',()=>{
  const now=Date.parse('2026-12-15T10:01Z');
  const slots=[1,2,3].map(i=>({at:now-i*600000,uid:'u',jobId:String(i)}));
  expect(quota(slots,10,'u',2,now).next).toBe(now+2400000);
  expect(quota(slots,10,'u',2,now+2400000).available).toBe(1);
  expect(settingsSchema.safeParse({hourly:11}).success).toBe(false);
  expect(localTime(now).time).toBe('12:01');
});
it('identifies opt-outs and does not treat an owner reply as an introduction',()=>{
  expect(stopRequest('Vă rog frumos să nu îmi mai scrieți.')).toBe(true);
  expect(stopRequest('Ștergeți numărul meu din baza voastră')).toBe(true);
  expect(stopRequest('Nu vreau exclusivitate')).toBe(false);
  const c={channel:'whatsapp',ownerListingId:'owner'} as Conversation;
  expect(isIntroduction(c,{},'marketing')).toBe(true);
  expect(isIntroduction({...c,lastInboundAt:new Date().toISOString()},{},'marketing')).toBe(false);
});
it('normalizes WhatChimp responses and sends variables via form POST',async()=>{
  const templates=parseTemplates({template_name:'hello',locale:'ro',body_content:'Salut {{1}}',status:'Approved'});
  expect(templates[0]).toMatchObject({status:'APPROVED',language:'ro',category:'MARKETING'});
  const fetcher=vi.fn(async (_url:string,_options:RequestInit)=>Response.json({status:'1',wa_message_id:'wamid.test'}));
  vi.stubGlobal('fetch',fetcher);
  try {
    expect(await sendWhatChimp({externalId:'123'} as Connection,'private-key','40700000000',
      {template:{name:'hello',language:'ro',parameters:['Ana']}})).toBe('wamid.test');
    const [url, options]=fetcher.mock.calls[0];
    expect(url).not.toContain('private-key');
    expect(options.method).toBe('POST');
    expect((options.body as URLSearchParams).get('variable1')).toBe('Ana');
  } finally {vi.unstubAllGlobals();}
});

it('requires a grounded quote and independent approval before automatic replies',async()=>{
  const {analyze}=await import('../prospecting/jarvis');
  const actor={agencyId:'agency',uid:'agent'};
  const answer={intent:'interes',summary:'Cere informații',quote:'Detalii',reply:'Ce doriți să aflați?'};
  const results=[JSON.stringify(answer),'AGENT',JSON.stringify({...answer,quote:'accept colaborarea'})];
  const respond=vi.fn(async()=>({status:'completed',calls:[],text:results.shift()!,latencyMs:5,items:[],
    usage:{inputTokens:10,outputTokens:20,cachedTokens:0,cacheWriteTokens:0,estimated:false}}));
  const provider={id:'test',respond};
  const result=await analyze(actor,defaults,['Detalii'],'',provider);
  expect(result.approved).toBe(false);
  expect(respond).toHaveBeenCalledTimes(2);
  await expect(analyze(actor,defaults,['Detalii'],'',provider)).rejects.toThrow('Citat neverificat');
});
it('rejects unsupported partner declarations, out-of-hours selection for sending and excluded owners',async()=>{
  const {eligibleListing}=await import('../prospecting/dispatch');
  const {inSchedule}=await import('../prospecting/settings');
  const now=Date.parse('2026-12-15T20:01Z');
  expect(settingsSchema.safeParse({partners:['olx']}).success).toBe(false);
  expect(inSchedule(defaults,now)).toBe(false);
  const row={isCanonical:true,transactionType:'sale',publicationStatus:'ready',ownerType:'owner',source:'olx',postedAt:now};
  expect(eligibleListing({...row,title:'Garsonieră, fără agenții'},defaults,now)).toBe(false);
  expect(eligibleListing({...row,title:'Garsonieră'},defaults,now)).toBe(true);
});

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('concurrent introductory messages',()=>{
  const db=new Firestore({projectId:'demo-whatchimp-quota'});
  afterAll(async()=>{await db.terminate();});
  it('selects a partner listing, respects a pause, sends once and ingests a verified opt-out',async()=>{
    if(!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw new Error('Emulator required');
    const { collectOne,processItem }=await import('../prospecting/selection');
    const { drainOutbound }=await import('../outbound');
    const { syncWhatChimp }=await import('../prospecting/sync');
    const { connectWhatChimp }=await import('../prospecting/whatchimp');
    const agencyId=randomUUID(), uid=randomUUID(), listingId=randomUUID();
    const actor={agencyId,uid,role:'admin'};
    const root=workspace(db,agencyId);
    const agency=db.collection('agencies').doc(agencyId);
    const now=Date.now();
    const calls:string[]=[];
    const fake=vi.fn(async (url:string,options:RequestInit)=>{
      const operation=url.split('whatsapp/')[1];
      calls.push(operation);
      const params=options.body as URLSearchParams;
      if(operation==='template/list')return Response.json({status:1,message:[{template_name:'hello',locale:'ro',body_content:'Despre {{1}}. Sunteți de acord să colaborăm?',status:'Approved',category:'marketing'}]});
      if(operation==='send'){
        expect(params.get('variable1')).toBe('Apartament luminos');
        expect(params.get('phone_number')).toBe('40712345678');
        return Response.json({status:1,wa_message_id:'wamid.invitation'});
      }
      if(operation==='get/conversation')return Response.json({status:1,message:[{sender:'subscriber',message_content:'Nu mă mai contactați!',conversation_time:new Date().toISOString(),wa_message_id:'wamid.stop'}]});
      throw new Error('Unexpected request');
    });
    vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
    vi.stubGlobal('fetch',fake);
    try {
      await db.collection('users').doc(uid).set({role:'admin',agencyId,name:'Agent'});
      const {id}=await connectWhatChimp(db,actor,{name:'Pilot',token:'fake-token',phoneId:'1234',botId:'567',currency:'EUR'});
      const s=settingsSchema.parse({agentId:uid,paused:false,collect:true,send:true,start:'00:00',end:'23:59',
        partners:['imoradar24'],coverage:'contract test',connectionId:id,template:'hello',variables:['title']});
      await db.collection('whatChimpOperations').doc(agencyId).set({mode:'live',connectionId:id});
      await root.set({whatChimp:{mode:'live',id:'live',connectionId:id},settings:s,revision:'v1',nextRun:now,updatedBy:uid});
      await db.collection('ownerListings').doc(listingId).set({isCanonical:true,publicationStatus:'ready',ownerType:'owner',
        postedAt:now,ownerPhone:'0712345678',source:'imoradar24',title:'Apartament luminos',propertyType:'apartment',transactionType:'sale'});
      await db.collection('whatChimpRates').doc(randomUUID()).set({category:'marketing',prefix:'40',currency:'EUR',
        validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:120});
      await agency.collection('communicationBudgets').doc((await import('../prospecting/account')).monthId()).set({limitMicros:200});
      await Promise.all([collectOne(db,actor,s,'v1'),collectOne(db,actor,s,'v1')]);
      const item=root.collection('items').doc(listingId);
      expect((await root.get()).get('selectedAt')).toHaveLength(1);
      await processItem(db,actor,item,s,'v1');
      expect((await item.get()).data()).toMatchObject({state:'queued',consent:true,phone:'0712345678'});
      const consent=agency.collection('communicationConsents').doc(stableId(id,'40712345678','marketing'));
      expect((await consent.get()).data()).toMatchObject({status:'granted',source:'partner',recordedBy:'Agentul 1'});
      const job=db.collection('communicationOutboundJobs').doc((await item.get()).get('jobId'));
      await root.update({'settings.paused':true});
      await drainOutbound(db);
      expect((await job.get()).get('status')).toBe('deferred');
      expect(calls).not.toContain('send');
      await root.update({'settings.paused':false});
      await job.update({resumeAt:0});
      await drainOutbound(db);
      expect((await job.get()).data()).toMatchObject({status:'accepted',externalId:'wamid.invitation'});
      await drainOutbound(db);
      expect(calls.filter(v=>v==='send')).toHaveLength(1);
      await syncWhatChimp(db,agencyId,id,'40712345678');
      await syncWhatChimp(db,agencyId,id,'40712345678');
      const stop=agency.collection('communicationConsents').doc(stableId(id,'40712345678','all'));
      expect((await stop.get()).get('status')).toBe('revoked');
      expect((await item.get()).data()).toMatchObject({closed:true,consent:false,intent:'retragere'});
      expect((await stop.collection('history').get()).size).toBe(1);
    } finally {vi.unstubAllGlobals();vi.unstubAllEnvs();}
  },60000);

  it('reserves one last slot, lets a reply through and keeps one claim across senders',async()=>{
    if(!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw new Error('Emulator required');
    const agencyId=randomUUID();
    const root=workspace(db,agencyId);
    await root.set({settings:defaults,slots:Array.from({length:9},(_,i)=>({uid:'other',jobId:String(i),at:Date.now()-120000}))});
    const agency=db.collection('agencies').doc(agencyId);
    async function reserve(uid:string, number:string,reply=false) {
      const job=db.collection('communicationOutboundJobs').doc(randomUUID());
      const c={id:randomUUID(),agencyId,connectionId:uid,externalParticipantId:number,channel:'whatsapp',
        ownerListingId:uid,lastInboundAt:reply ? new Date().toISOString():null} as Conversation;
      const chat=agency.collection('conversations').doc(c.id);
      await chat.set(c);
      await chat.collection('messages').doc(job.id).set({status:'queued'});
      await agency.collection('communicationConsents').doc(stableId(uid,number,'marketing')).set({status:'granted'});
      await job.set({status:'sending'});
      return reserveDispatch(db,job,{agencyId,uid,input:{}},c,reply?'service':'marketing');
    }
    const result=await Promise.all([reserve('a','40711111111'),reserve('b','40722222222')]);
    expect(result.filter(Boolean)).toHaveLength(1);
    expect(await reserve('a','40711111111',true)).toBe(true);
    expect((await root.get()).get('slots')).toHaveLength(10);
    await expect(reserve('c',result[0]?'40711111111':'40722222222')).rejects.toThrow('deja contactat');
  });
});
