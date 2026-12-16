import './owner-provider-fixture';
import {followPlan,promiseDate,stage,reminderCopy} from '../prospecting/follow';
import {scheduleNext} from '../prospecting/schedule';
import {drainOutbound} from '../outbound';
import {PDFDocument} from 'pdf-lib';
import {savePlan,processPlan,planLink,readPlanToken,planVerdict,mediaLocation,planMime,inspectPlan} from '../prospecting/rlv';
import {classifyPlan} from '../prospecting/rlv-local';
import {createCanvas} from '@napi-rs/canvas';
import { randomUUID } from 'node:crypto';
import { Firestore } from 'firebase-admin/firestore';
import { afterAll,afterEach,expect,it,vi,describe } from 'vitest';
import { POST } from '@/app/api/communications/prospecting/route';
import { settingsSchema } from '@/lib/communications/prospecting/settings';
import { activeDraft } from '@/lib/communications/prospecting/drafts';
import { conversationStep,invitation,proposal,asksCollaboration } from '@/lib/communications/prospecting/collaboration';
import { requiredHandoff, wantsStop } from '@/lib/communications/prospecting/guards';
import { whatChimpContent,syncWhatChimp } from '@/lib/communications/prospecting/sync';
import { reviewReply } from '@/lib/communications/prospecting/jarvis';
import { runAgency } from '@/lib/communications/prospecting/worker';
import { seal,stableId } from '@/lib/communications/crypto';
import {OwnerClient as OpenAIAdapter} from '../prospecting/owner-client';
import { ingestMessage } from '@/lib/communications/server';
import { pipeline } from '@/lib/communications/prospecting/report';
vi.mock('@/lib/firebase-app-hosting',()=>({requireAgencyUserFromBearerToken:vi.fn()}));
const storeFile=vi.hoisted(()=>({save:vi.fn(),download:vi.fn()}));
const scan=vi.hoisted(()=>vi.fn(async()=>{}));
vi.mock('../prospecting/plan-scanner',()=>({scanPlan:scan,planScannerReady:async()=>true}));
vi.mock('@/firebase/admin',()=>({adminStorage:{bucket:()=>({file:()=>storeFile})}}));
let auth:any;
vi.mock('@/lib/ai-assistant/access',()=>({assistantContext:async()=>auth,collectionFor:(c:any,n:string)=>c.adminDb.collection('agencies').doc(c.agencyId).collection(n)}));
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('WhatChimp autonomy',()=>{
if(process.env.FIRESTORE_EMULATOR_HOST && !/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw Error('Local emulator required');
const db=new Firestore({projectId:'demo-imo-audit-whatchimp'});
const reminderDb=new Firestore({projectId:'demo-imo-audit-reminder'});
const ctx={adminDb:db,agencyId:randomUUID(),uid:randomUUID(),role:'agent'};
auth=ctx;
afterAll(async()=>{await Promise.all([db.terminate(),reminderDb.terminate()])});
afterEach(()=>{vi.useRealTimers();auth=ctx;vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks()});
const now=(minutes=0)=>new Date(Date.now()-minutes*60000).toISOString();
async function setup(message:string,after=false,files:any[]=[],age=2,db:Firestore=ctx.adminDb){
  vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('No external HTTP allowed')}));
  const agencyId=randomUUID(),uid=randomUUID(),listingId=randomUUID(),connectionId=randomUUID();
  const actor={agencyId,uid,role:'agent'},root=db.collection('whatsappProspecting').doc(agencyId),agency=db.collection('agencies').doc(agencyId);
  const number='40723456789',id=stableId(connectionId,number),chat=agency.collection('conversations').doc(id);
  const item=root.collection('items').doc(listingId), favorite=agency.collection('ownerListingFavorites').doc(listingId);
  const settings=settingsSchema.parse({agentId:uid,paused:false,mode:'automatic',connectionId});
  const connection:any={provider:'whatchimp',agencyId,id:connectionId,externalId:'123',channel:'whatsapp',status:'connected',name:'Pilot',currency:'EUR',updatedAt:now(8000),capabilities:{send:{status:'active'},templates:{status:'active'}}};
  const jobId=randomUUID(),out=now(age+5);
  await Promise.all([
    db.collection('users').doc(uid).set({role:'agent',agencyId}),
    db.collection('whatChimpOperations').doc(agencyId).set({mode:'live',connectionId}),
    root.set({whatChimp:{mode:'live',id:'live',connectionId},settings,revision:'r',contractDraft:{id:randomUUID()}}),
    agency.collection('channelConnections').doc(connectionId).set(connection),
    favorite.set({collaborationStatus:after?'collaborates':null,ownerPhone:'0723456789',isFavoriteActive:true,reservedByAgentId:uid}),
    chat.set({id,agencyId,channel:'whatsapp',connectionId,externalParticipantId:number,ownerListingId:listingId,name:'Owner',createdAt:out,lastMessageAt:out,latestMessage:'invitation',lastOutboundAt:out,assigneeId:uid,collaboratorIds:[],contactId:null,propertyIds:[],readBy:{},status:'waiting',version:1,prospectItemId:listingId}),
    chat.collection('messages').doc('out').set({direction:'sent',text:after?proposal:invitation,status:'accepted',externalId:'out',createdAt:out}),
    item.set({uid,jobId,consent:true,phone:'0723456789',title:'Apartament',conversationId:id,acceptedAt:out,externalId:'out',nextCheck:0,nextSync:Date.now()+1000000,...(after?{decision:'collaborates',addressComplete:true,termsAcceptedAt:out,proposalFee:'',planRequestedAt:out,contractSentAt:out,contractStatus:'delivered',rlv:'requested'}:{})}),
    db.collection('communicationOutboundJobs').doc(jobId).set({uid,agencyId,conversationId:id,connectionId,acceptedAt:out,externalId:'out',status:'delivered'})
  ]);
  if(message || files.length) await ingestMessage(db,connection,{channel:'whatsapp',participantId:number,accountId:'123',externalId:randomUUID(),text:message,createdAt:now(age),direction:'received',attachments:files});
  vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
  await db.collection('communicationSecrets').doc(connectionId).set({agencyId,token:seal('test-only')});
  await db.collection('whatChimpRates').doc(randomUUID()).set({category:'service',prefix:'40',currency:'EUR',validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:0});
  const process=async()=>reviewReply(db,actor,item,(await item.get()).data()!,settings,'r');
  const get=async()=>(await item.get()).data()!;
  return {actor,root,agency,connection,chat,item,favorite,process,get,number};
}
it('changing the personal limit preserves the personal PDF',async()=>{
 const root=db.collection('whatsappProspecting').doc(ctx.agencyId);
 await db.collection('users').doc(ctx.uid).set({role:'agent',agencyId:ctx.agencyId});
 await root.set({settings:settingsSchema.parse({}),contractDraft:{id:'default'}});
 await root.collection('agents').doc(ctx.uid).set({contractDraft:{id:'personal'}});
 expect((await activeDraft(db,ctx))?.id).toBe('personal');
 const result=await POST(new Request('https://localhost/api/communications/prospecting',{method:'POST',body:JSON.stringify({action:'limit',limit:4})}));
 expect(result.status).toBe(200);
 expect((await activeDraft(db,ctx))?.id).toBe('personal');
});
it('sends one final courtesy for a refusal, keeps a stop silent and never reopens a refused number',async()=>{
  const isolated=new Firestore({projectId:'demo-imo-refusal'});
  try{
    const sender=await setup('Nu, mulțumesc!',false,[],2,isolated);
    const sent:string[]=[];
    const mock=()=>vi.stubGlobal('fetch',vi.fn(async(url:string,opts:RequestInit)=>{
      if(!url.endsWith('/whatsapp/send'))throw Error('unexpected network');
      sent.push(String((opts.body as URLSearchParams).get('message')));
      return Response.json({status:1,wa_message_id:randomUUID()});
    }));
    mock();await sender.process();await drainOutbound(isolated);await sender.process();await drainOutbound(isolated);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Vă mulțumesc');expect(sent[0]).not.toContain('?');
    expect(await sender.get()).toMatchObject({closed:true,decision:'does_not_collaborate'});
    expect((await sender.favorite.get()).get('collaborationStatus')).toBe('does_not_collaborate');
    const optout=await setup('Nu colaborez. STOP',false,[],2,isolated);
    mock();await optout.process();await drainOutbound(isolated);
    expect(sent).toHaveLength(1);expect(await optout.get()).toMatchObject({closed:true,intent:'retragere'});
  }finally{await isolated.terminate();}
});
it('acceptance with a file records review',async()=>{
 const a=conversationStep('Da',{previous:invitation,attachment:true});
 expect(a?.contract).toBeUndefined();
 expect(a?.rlv).toBe('review');
});
it('additional images preserve verified plans',()=>{
 const a=conversationStep('Aceasta este o poză cu baia',{previous:proposal,sent:true,attachment:true,decision:'collaborates',rlv:'complete'});
 expect(a?.rlv).toBeUndefined();
 expect(whatChimpContent({type:'image',image:{url:'https://example.invalid/s.jpg'}}).attachments).toEqual([{type:'image',name:'image'}]);
});
it('avoid repeated questions and answer fee with acceptance',()=>{
 const first=conversationStep('Poate',{previous:invitation})!;
 expect(conversationStep('Poate',{previous:first.reply})?.reply).not.toEqual(first.reply);
 expect(conversationStep('Da, colaborez. Cât este comisionul?',{previous:invitation,approvedFee:'1%'})?.reply).toContain('1%');
});
it('no reminders when switched off',async()=>{
 const {actor,item,agency,get}=await setup('',true,[],2880);
 await runAgency(db,actor.agencyId);
 expect((await get()).rlv).toBe('requested');
 expect((await get()).replyJob).toBeUndefined();
 expect((await agency.collection('tasks').get()).size).toBe(0);
});
it('remember the promised day without handoff',async()=>{
 const {process,get,agency}=await setup('Vă trimit releveul mai târziu',true);
 await process();
 expect(await get()).toMatchObject({intent:'revenire promisă',human:false,rlv:'requested'});
 expect((await get()).promisedFor).toBeGreaterThan(Date.now());
});
it('immediate opt-out and conditional objections',()=>{
 expect(wantsStop('Vă rog să nu mă contactați.')).toBe(true);
 expect(wantsStop('Nu mai vreau să primesc mesaje.')).toBe(true);
 expect(requiredHandoff('Nu doresc colaborare cu agenții exclusive.')).not.toBe('refuz');
});
it('hold expired response without retrying text',async()=>{
 const {agency,connection,process,get}=await setup('Da',false,[],1500);
 vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
 await db.collection('communicationSecrets').doc(connection.id).set({agencyId:agency.id,token:seal('test-only')});
 await process();
 expect(await get()).toMatchObject({decision:'collaborates',autoReady:true,replyState:'draft'});
 await process();
});
it('declining a plan preserves collaboration',async()=>{
 const {process,get,favorite}=await setup('Prefer să păstrez schița pentru mine.',true);
 vi.spyOn(OpenAIAdapter.prototype,'respond').mockResolvedValue({status:'completed',text:JSON.stringify({intent:'refuz',quote:'schița',summary:'Refuză schița',reply:''}),calls:[],usage:{inputTokens:1,outputTokens:1,cachedTokens:0,cacheWriteTokens:0},items:[],latencyMs:1} as any);
 await process();
 expect(await get()).toMatchObject({decision:'collaborates',closed:false,rlv:'refused'});
 expect((await favorite.get()).get('collaborationStatus')).toBe('collaborates');
});
it('resume re-evaluates unanswered message',async()=>{
 const {item,process,get,chat,actor}=await setup('Da');
 auth={...actor,adminDb:db};
 const messages=await chat.collection('messages').where('direction','==','received').get();
 await item.update({replyId:messages.docs[0].id,human:true,replyState:'review',draft:''});
 const r=await POST(new Request('https://localhost/api/communications/prospecting',{method:'POST',body:JSON.stringify({action:'resume',id:item.id})}));expect(r.status).toBe(200);
 await process();
 expect((await get()).decision).toBe('collaborates');
});
it('oldest first history processes page 2 and keeps monotonic cursor',async()=>{
 const {connection,actor,number,chat}=await setup('');
 vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
 await db.collection('communicationSecrets').doc(connection.id).set({agencyId:actor.agencyId,token:seal('test-only')});
 await chat.update({providerCursor:now(5)});
 const pages:number[]=[];
 vi.stubGlobal('fetch',vi.fn(async (_:string,o:RequestInit)=>{
  const offset=Number((o.body as URLSearchParams).get('offset'));pages.push(offset);
  return Response.json({status:1,message:Array.from({length:offset===1?50:1},(_,i)=>({sender:'subscriber',message_content:'Text',wa_message_id:randomUUID(),conversation_time:now(offset===1?80-i:1)}))});
 }));
 await syncWhatChimp(db,actor.agencyId,connection.id,number);
 expect(pages).toEqual([1,51]);
 expect((await chat.get()).get('providerCursor')>now(10)).toBe(true);
});
it('failed draft is excluded from successful sends',()=>{
 expect(pipeline([{acceptedAt:now(7),phone:'0723456789',contractSentAt:now(6),contractStatus:'failed',rlv:'complete'}]).draftsSent).toBe(0);
});
it('working with another agency is not acceptance',()=>{
 const previous='Colaborați deja cu o agenție?';
 expect(asksCollaboration(previous)).toBe(false);
 expect(conversationStep('Da',{previous})?.contract).toBeUndefined();
});

it('supervisor veto prevents any reply',async()=>{
 const {process,get,actor,connection}=await setup('Oferiți și servicii de prezentare video pentru case?');
 vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
 await db.collection('communicationSecrets').doc(connection.id).set({agencyId:actor.agencyId,token:seal('test-only')});
 await db.collection('whatChimpRates').doc(randomUUID()).set({category:'service',prefix:'40',currency:'EUR',validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:0});
 const results=[JSON.stringify({intent:'interes',quote:'servicii',summary:'Cere informații',reply:'Promovăm prin anunțuri.'}),'AGENT'];
 const model=vi.spyOn(OpenAIAdapter.prototype,'respond').mockImplementation(async()=>({status:'completed',text:results.shift(),calls:[],usage:{inputTokens:1,outputTokens:1,cachedTokens:0,cacheWriteTokens:0},items:[],latencyMs:1} as any));
 await process();
 expect(model).toHaveBeenCalledTimes(2);
 expect(await get()).toMatchObject({human:true,replyState:'review',autoReady:false});
 expect((await get()).replyJob).toBeUndefined();
});
it('manual complete requires evidence',async()=>{
 const root=db.collection('whatsappProspecting').doc(ctx.agencyId);
 const id=randomUUID();
 await db.collection('users').doc(ctx.uid).set({role:'agent',agencyId:ctx.agencyId});
 await root.collection('items').doc(id).set({uid:ctx.uid,decision:'collaborates',addressComplete:true,termsAcceptedAt:now(4),contractSentAt:now(5),rlv:'requested'});
 await db.collection('agencies').doc(ctx.agencyId).collection('ownerListingFavorites').doc(id).set({isFavoriteActive:true});
 const result=await POST(new Request('https://localhost/api/communications/prospecting',{method:'POST',body:JSON.stringify({action:'rlv',id,rlv:'complete'})}));
 expect(result.status).toBe(400);
 expect((await root.collection('items').doc(id).get()).get('rlv')).toBe('requested');
});
it('receipt outage does not block decision',async()=>{
 const {actor,connection,item,get}=await setup('Da');
 vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','emulator-key');
 await db.collection('communicationSecrets').doc(connection.id).set({agencyId:actor.agencyId,token:seal('test-only')});
 await db.collection('communicationOutboundJobs').doc((await get()).jobId).update({status:'accepted'});
 await item.update({nextCheck:0});
 const http=vi.fn(async()=>Response.json({status:0}));
 vi.stubGlobal('fetch',http);
 await runAgency(db,actor.agencyId);
 expect((await get()).decision).toBe('collaborates');
 expect((await get()).reason).toContain('WhatChimp');
});
it('delivery failure cancels outstanding request',async()=>{
 const {actor,item,get}=await setup('',true,[],90);
 const contractJob=randomUUID();
 await item.update({contractJob,contractStatus:'accepted',nextCheck:0});
 await db.collection('communicationOutboundJobs').doc(contractJob).set({agencyId:actor.agencyId,conversationId:(await get()).conversationId,status:'failed'});
 await runAgency(db,actor.agencyId);
 expect(await get()).toMatchObject({contractJob,contractStatus:'failed',rlv:null});
 expect((await get()).replyJob).toBeUndefined();
});

it('scans, deduplicates, classifies a private multi-room PDF and retains evidence in CRM',async()=>{
 const {actor,item,root,number,chat,favorite,get}=await setup('',true);
 await root.update({'settings.vision':true,'settings.uploads':true});
 await db.collection('ownerListings').doc(item.id).set({propertyType:'apartment',title:'Apartament'});
 const binding={...actor,listingId:item.id,conversationId:chat.id,phone:number,expires:Date.now()+60000};
 const pdf=await PDFDocument.create();
 const page=pdf.addPage([600,600]);
 page.drawText('RELEVEU APARTAMENT   Camera 20.00 mp  Bucatarie 10.00 mp',{x:40,y:545,size:13});
 page.drawText('Baie 5.00 mp  Hol 4.00 mp   Suprafata utila 39.00 mp',{x:40,y:510,size:13});
 for(let i=0;i<5;i++){
   page.drawLine({start:{x:50+i*100,y:60},end:{x:50+i*100,y:460},thickness:2});
   page.drawLine({start:{x:50,y:60+i*100},end:{x:450,y:60+i*100},thickness:2});
 }
 const bytes=Buffer.from(await pdf.save());
 scan.mockRejectedValueOnce(new Error('Scanner unavailable'));
 await expect(savePlan(db,binding,bytes)).rejects.toThrow('Scanner unavailable');
 expect(storeFile.save).not.toHaveBeenCalled();
 await savePlan(db,binding,bytes);
 expect((await savePlan(db,binding,bytes)).duplicate).toBe(true);
 expect(storeFile.save).toHaveBeenCalledTimes(1);
 expect((await get()).planQueue).toHaveLength(1);
 storeFile.download.mockResolvedValueOnce([bytes]);
 await processPlan(db,actor,item,await get(),true);
 const row=await get();
 expect(row).toMatchObject({rlv:'complete',pendingDocument:false,decision:'collaborates',rlvVerifiedBy:'Jarvis'});
 expect((await favorite.get()).get('whatsappPlanIds')).toEqual(row.planIds);
 expect(stage(row)).toBe('ready');
 await item.update({closed:true});
 await expect(savePlan(db,binding,bytes)).rejects.toThrow('Încărcarea nu mai este disponibilă');
},60000);
it('sends one eligible reminder even at both new-owner limits without reserving another slot',async()=>{
 // drainOutbound processes every agency, including jobs from previous scenarios.
 const db=reminderDb;
 // Anchor the fixture before computing nextSync, otherwise a morning run
 // jumps past that deadline and invokes the history endpoint unexpectedly.
 vi.setSystemTime(new Date(new Date().toISOString().slice(0,10)+'T12:00:00Z'));
 const {actor,root,number,connection,agency,item,get}=await setup('',true,[],2900,db);
 const settings=settingsSchema.parse({agentId:actor.uid,mode:'automatic',paused:false,send:true,connectionId:connection.id,
   template:'invitation',reminders:2,planReminder:'plan',start:'00:00',end:'23:59'});
 await root.update({settings});
 await agency.collection('communicationConsents').doc(stableId(connection.id,number,'marketing')).set({status:'granted'});
 await db.collection('whatChimpRates').doc(randomUUID()).set({category:'marketing',prefix:'40',currency:'EUR',validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:0});
 const sent:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async (url:string,options:RequestInit)=>{
   if(url.endsWith('/template/list'))return Response.json({status:1,message:[{template_name:'plan',locale:'ro',status:'Approved',category:'marketing',body_content:reminderCopy.plan}]});
   if(!url.endsWith('/send'))throw new Error('Unexpected network');
   sent.push(String((options.body as URLSearchParams).get('template_name')));
   return Response.json({status:1,wa_message_id:randomUUID()});
 }));

 try{

   const slots=Array.from({length:10},(_,i)=>({uid:actor.uid,jobId:String(i),at:Date.now()-i*360000}));
   await root.update({slots,date:new Date().toISOString().slice(0,10),count:settings.daily});
   await runAgency(db,actor.agencyId);
   await scheduleNext(db,actor,item,settings,'r');
   const job=(await get()).followJob;
   expect(job).toBeTruthy();
   await drainOutbound(db);
   expect((await db.collection('communicationOutboundJobs').doc(job).get()).get('status')).toBe('accepted');
   expect(sent).toEqual(['plan']);
   expect((await root.get()).data()).toMatchObject({slots,count:settings.daily});
   expect((await get()).followCount).toBe(1);
 }finally{vi.useRealTimers();}
},60000);
});
it('validates reminder gates, time zone and stages',()=>{
 const s=settingsSchema.parse({mode:'automatic',paused:false,send:true,connectionId:'test',template:'hello',reminders:2});
 const row={state:'read',addressComplete:true,termsAcceptedAt:'2026-03-26T15:15:00Z',planRequestedAt:'2026-03-26T15:16:00Z',acceptedAt:'2026-03-26T14:00:00Z',consent:true,contractStatus:'delivered',contractSentAt:'2026-03-26T15:00:00Z',decision:'collaborates',rlv:'requested'};
 expect(followPlan(row,s)?.kind).toBe('plan');
 for(const patch of [{human:true},{rlv:'refused'},{rlv:'review'},{rlv:'complete'},{rlv:'unavailable'},{followCount:2},{contractStatus:'failed'},{consent:false},{closed:true}])
   expect(followPlan({...row,...patch},s)).toBeNull();
 expect(promiseDate('Mâine la ora 11',Date.parse('2026-03-28T15:00:00Z'))).toBe(Date.parse('2026-03-29T08:00:00Z'));
 expect(stage({...row,rlv:'complete'})).toBe('ready');
 expect(stage({...row,contractStatus:'unknown'})).toBe('attention');
});
it('stores plan evidence conservatively and combines levels',()=>{
 const result=classifyPlan('Releveu parter hol baie bucătărie camera 10.00 mp 12.30 mp 11.00 mp',12,false,96);
 const a={...result,kind:'plan',missing:'none',levels:['parter']} as const;
 const property={propertyType:'house',title:'Casă P+1'};
 const first=planVerdict({...a,levels:['parter']},property);
 expect(first).toMatchObject({status:'partial',missing:'planul pentru etaj 1'});
 expect(planVerdict({...a,levels:['etaj 1']},property,first.levels).status).toBe('complete');
 expect(planVerdict({...a,levels:['parter'],confidence:0.6},property).status).toBe('review');
 expect(planMime(Buffer.from('%PDF-1.6\n%%EOF'))).toBe('application/pdf');
 expect(()=>planMime(Buffer.from('not a file'))).toThrow();
 expect(mediaLocation({document:{url:'https://example.invalid/s.pdf'}})).toBeNull();
});
it('binds upload to agency, listing, contact and expiry without exposing the token to the server URL',()=>{
 vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','test-only');
 const job={agencyId:'agency',uid:'agent',conversationId:'chat',workflow:{listingId:'listing'}};
 try{
   const url=new URL(planLink(job,'40711111111'));
   expect(url.search).toBe('');
   const token=decodeURIComponent(url.hash.slice(1));
   expect(readPlanToken(token)).toMatchObject({agencyId:'agency',listingId:'listing',phone:'40711111111'});
   expect(()=>readPlanToken('x'+token)).toThrow();
 }finally{vi.unstubAllEnvs();}
});
it('runs the Romanian OCR worker locally on a synthetic image',async()=>{
 const canvas=createCanvas(850,450);const c=canvas.getContext('2d');
 c.fillStyle='white';c.fillRect(0,0,850,450);c.fillStyle='black';c.font='30px Arial';
 c.fillText('RELEVEU APARTAMENT',30,50);c.fillText('Hol 12.00 mp Baie 6.00 mp Camera 20.00 mp',30,110);
 const a=await inspectPlan(canvas.toBuffer('image/png'),'image/png');
 expect(a.assessment.kind).not.toBe('plan');
},45000);
