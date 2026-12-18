import {localPhone} from '@/lib/owner-listings/local-phone';
import {report} from '../prospecting/report';
import {localTime} from '../prospecting/settings';
import {listingOrigin,phoneListingUrl,originalPortal} from '@/lib/owner-listings/prospect-origin';
import {FieldValue} from 'firebase-admin/firestore';
import {afterEach,afterAll,describe,expect,it,vi} from 'vitest';
import {Firestore} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {updateProspect} from '@/lib/owner-listings/update-prospect';
import {listingStage} from '@/components/owner-listings/types';
import {GET} from '@/app/api/communications/prospecting/route';
import {GET as inbox} from '@/app/api/communications/[...path]/route';
import {NextRequest} from 'next/server';
import {checkTemplateFile} from '../prospecting/platform-management';
import {normalizePlatformTemplate} from '../prospecting/platform';
import {draftSchema,designError,providerParts} from '../prospecting/template-design';
import {bodyParameterCount,renderTemplateBody} from '../templates';
import {runAgency} from '../prospecting/worker';
import {processItem,candidates} from '../prospecting/selection';
import {settingsSchema} from '../prospecting/settings';
import {attachOriginal,desktopKey,imoradarAccount,resolveNextImoradar} from '@/lib/owner-listings/imoradar-connection';
import {createHash} from 'node:crypto';
const browser=vi.hoisted(()=>({request:vi.fn(),close:vi.fn(async()=>{}),release:vi.fn(async()=>{})}));
vi.mock('@/lib/owner-listings/browserbase',()=>({
  createBrowserbaseContext:async()=>({id:'ctx'}),createBrowserbaseSession:async()=>({id:'session'}),
  getBrowserbaseSessionLiveUrls:async()=>({debuggerFullscreenUrl:'https://www.browserbase.com/devtools/example'}),
  connectToBrowserbaseSession:async()=>({context:{request:{get:browser.request}},browser:{close:browser.close}}),
  openBrowserbasePage:async()=>{},releaseBrowserbaseSession:browser.release,deleteBrowserbaseContext:async()=>{},
  withBrowserbaseSession:async(_:unknown,fn:any)=>fn({page:{context:()=>({request:{get:browser.request}}),route:async()=>{},unrouteAll:async()=>{}}})
}));
let actor:any;
vi.mock('@/lib/ai-assistant/access',()=>({assistantContext:async()=>actor,collectionFor:(a:any,n:string)=>a.adminDb.collection('agencies').doc(a.agencyId).collection(n)}));
vi.mock('@/firebase/admin',()=>({adminStorage:{}}));
vi.mock('../prospecting/plan-scanner',()=>({planScannerReady:async()=>false,scannerConfigured:()=>false}));
vi.mock('@/lib/owner-listings/olx-agent-connection',()=>({getAgentOlxConnection:async()=>({status:'connected'})}));
const queued=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/owner-listings/olx-phone-queue',()=>({upsertProspectingOlxPhoneQueueEntry:queued,cancelProspectingOlxPhoneQueueEntry:vi.fn()}));
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();});
it('returns 401 for an anonymous Inbox request without reading a conversation',async()=>{
  const result=await inbox(new NextRequest('https://sample.invalid/api/communications/conversations'),{params:Promise.resolve({path:['conversations']})});
  expect(result.status).toBe(401);
  expect(await result.json()).toEqual({message:'Autentificare necesară.'});
});
it('round trips media, footer, named values and interactive buttons',()=>{
  const d=draftSchema.parse({name:'apartament',body:'Proprietatea din {{zona}} vă aparține?',examples:{zona:'Centru'},
    footer:'Nordia Homes',header:{type:'image',example:'med_123',filename:'f.png'},
    buttons:[{type:'quick_reply',text:'Da'},{type:'url',text:'Site',url:'https://example.com'},{type:'call',text:'Sună',phone:'+40700000000'}]});
  expect(designError(d)).toBe('');
  expect(providerParts(d)).toMatchObject({header:{type:'image',example:'med_123'},values:{zona:{example:'Centru',from:'send'}},buttons:d.buttons});
  const sample={...d,channel_ids:['ch_mock'],id:'tpl_demo',channel:'whatsapp',format:'standard',status:'approved',sendable:true,
    header:{type:'image',example:{id:'med_123',filename:'f.png'}},needs:[{kind:'image',default:'template_sample',required:false},{where:'body',kind:'text',field:'template.values.zona',position:1}]};
  const t=normalizePlatformTemplate(sample,'ch_mock');
  expect(t.design?.header?.filename).toBe('f.png');expect(t.design?.buttons).toHaveLength(3);
  expect(bodyParameterCount(t)).toBe(1);expect(renderTemplateBody(t,['Centru'])).toContain('din Centru');
  expect(bodyParameterCount(normalizePlatformTemplate({...sample,sendable:false},'ch_mock'))).toBeNull();
  expect(bodyParameterCount(normalizePlatformTemplate(sample,'ch_other'))).toBeNull();
  expect(bodyParameterCount(normalizePlatformTemplate({...sample,needs:[{kind:'image',required:true}]},'ch_mock'))).toBeNull();
  expect(designError({...d,buttons:[{type:'url',text:'Site',url:'javascript:alert(1)'}]})).toBeTruthy();
  expect(designError({...d,examples:{}})).toBeTruthy();
  const promo=draftSchema.parse({name:'oferta',body:'O ofertă specială',buttons:[{type:'copy_code'}],examples:{offer_code:'EXEMPLU'}});
  expect(providerParts(promo)).toMatchObject({values:{offer_code:{from:'send',example:'EXEMPLU'}}});
  expect(designError({...d,body:'Pentru {{zona}}?'})).toBeTruthy();
  expect(()=>draftSchema.parse({...d,buttons:Array(11).fill(d.buttons[0])})).toThrow();
});
it('distinguishes the original portal from the feed and never queues a homepage or a different portal',()=>{
  const listing={source:'imoradar24',sourceLabel:'Imoradar24',originSourceLabel:'OLX',originSourceUrl:'https://www.olx.ro/'};
  expect(listingOrigin(listing)).toMatchObject({portalLabel:'OLX',needsOriginalLink:true});
  expect(phoneListingUrl(listing,'olx')).toBe('');
  expect(phoneListingUrl({...listing,originSourceUrl:'https://olx.ro.invalid/d/oferta/id'},'olx')).toBe('');
  expect(phoneListingUrl({...listing,originSourceUrl:'https://publi24.ro/anunturi/id.html'},'publi24')).toBe('');
  expect(originalPortal({source:'imoradar24',originSourceUrl:'https://www.storia.ro/ro/oferta/123'})).toBe('Storia');
  expect(originalPortal({source:'imoradar24'})).toBe('Imoradar24');
  expect(originalPortal({source:'publi24'})).toBe('Publi24');
});
it('checks attachment types and rejects disguised files',()=>{
  expect(checkTemplateFile(Buffer.from('%PDF-1.6 %%EOF'),'application/pdf')).toBe('document');
  expect(checkTemplateFile(Buffer.from('89504e470d0a1a0a','hex'),'image/png')).toBe('image');
  expect(()=>checkTemplateFile(Buffer.from('test'),'application/pdf')).toThrow();
  expect(()=>checkTemplateFile(Buffer.from('test'),'image/jpeg')).toThrow();
});
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('owner cards and Agent 2',()=>{
  if(process.env.FIRESTORE_EMULATOR_HOST&&!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('Local emulator required');
  const db=new Firestore({projectId:'demo-imo-owner-cards'});
  afterAll(()=>db.terminate());
  async function setup(olx=false){
    vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('No external network in owner tests');}));
    actor={uid:randomUUID(),agencyId:randomUUID(),adminDb:db,role:'admin'};
    await db.collection('users').doc(actor.uid).set({role:actor.role,agencyId:actor.agencyId,name:'Agent Test'});
    const root=db.collection('whatsappProspecting').doc(actor.agencyId);
    const settings=settingsSchema.parse({agentId:actor.uid,paused:true,connectionId:'test',sources:['olx'],partners:['olx'],coverage:'contract de test pentru proprietari',send:false});
    await root.set({settings,revision:'one',updatedBy:actor.uid,whatChimp:{mode:'locked',connectionId:'test'}});
    const agency=db.collection('agencies').doc(actor.agencyId);
    await agency.collection('channelConnections').doc('test').set({provider:'whatchimp',agencyId:actor.agencyId,status:'connected',channel:'whatsapp',externalId:'ch_mock',id:'test'});
    const id=randomUUID(),item=root.collection('items').doc(id),favorite=agency.collection('ownerListingFavorites').doc(id);
    await db.collection('ownerListings').doc(id).set({title:'Apartament de test',isCanonical:true,publicationStatus:'ready',ownerType:'owner',transactionType:'sale',propertyType:'apartment',postedAt:Math.floor(Date.now()/1000),price:'120000',source:'olx',link:olx?'https://www.olx.ro/d/oferta/id':'',ownerPhone:olx?'':'0722000111'});
    const change=(stage:'prospecting'|'taken'|'collaborates'|'does_not_collaborate',a=actor)=>updateProspect(a,{listingId:id,action:'whatsapp',stage});
    return {root,settings,agency,item,favorite,id,change};
  }
  it('keeps the portal on new rows, restores it on old rows and explains missing numbers while paused',async()=>{
    const {change,item,id}=await setup();
    await db.collection('ownerListings').doc(id).update({source:'imoradar24',sourceLabel:'Imoradar24',originSourceLabel:'Publi24',link:'https://www.imoradar24.ro/oferta/exemplu',ownerPhone:''});
    await change('prospecting');
    expect((await item.get()).data()).toMatchObject({source:'imoradar24',portalLabel:'Publi24',needsOriginalLink:true});
    await item.update({portalLabel:FieldValue.delete(),needsOriginalLink:FieldValue.delete()});
    const favorite=db.collection('agencies').doc(actor.agencyId).collection('ownerListingFavorites').doc(id);
    await favorite.update({phoneExtractionStatus:'not_required'});
    const read=async()=> (await (await GET(new Request('https://example.com/api/communications/prospecting'))).json()).items[0];
    expect(await read()).toMatchObject({portalLabel:'Publi24',phoneStatus:'missing_link',phoneInfo:expect.stringContaining('Publi24')});
    await item.update({jobId:'demo',acceptedAt:new Date().toISOString()});
    expect(await read()).toMatchObject({portalLabel:'Publi24',source:'imoradar24'});
    const date=localTime(Date.now()).date;
    const summarize=(source:string)=>report(db,actor.agencyId,{source,from:date,to:date,agent:'',search:''});
    expect((await summarize('publi24')).selected).toBe(1);
    expect((await summarize('imoradar24')).selected).toBe(0);
    expect(queued).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  },30000);
  it('uses the specific OLX link behind an aggregator and preserves the original import channel',async()=>{
    const {change,item,id}=await setup();
    const url='https://www.olx.ro/d/oferta/test-ID123.html';
    await db.collection('ownerListings').doc(id).update({source:'imoradar24',originSourceLabel:'OLX',originSourceUrl:url,link:'https://www.imoradar24.ro/oferta/exemplu',ownerPhone:''});
    await change('prospecting');
    expect(queued).toHaveBeenCalledWith(expect.objectContaining({link:url,listingId:id}));
    expect((await item.get()).data()).toMatchObject({source:'imoradar24',portalLabel:'OLX',needsOriginalLink:false});
    expect(fetch).not.toHaveBeenCalled();
  },30000);
  it.each(['collaborates','does_not_collaborate','taken'] as const)('records a direct call with %s and no WhatsApp invitation',async stage=>{
    const {id,root,item,favorite,settings}=await setup();
    const record=()=>updateProspect(actor,{listingId:id,action:'whatsapp',stage,directCall:true});
    await record();await record();
    const result=(await item.get()).data()!;
    expect(result).toMatchObject({directCallAt:expect.any(String),directCallBy:actor.uid,contactChannel:'phone',paused:true,human:true,taken:stage==='taken'});
    expect(result.acceptedAt).toBeUndefined();expect(result.jobId).toBeUndefined();
    expect((await favorite.get()).get('calledByAgentId')).toBe(actor.uid);
    expect((await root.collection('items').get()).size).toBe(1);
    await root.update({'settings.paused':false});
    await processItem(db,actor,item,{...settings,paused:false},'one');
    expect((await db.collection('communicationOutboundJobs').get()).empty).toBe(true);
    expect(queued).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
  },30000);
  it('moves an added property into calls without overwriting a real delivery or resuming Jarvis',async()=>{
    const {id,change,item,root}=await setup();await change('prospecting');
    const before=(await item.get()).get('requestId');
    await updateProspect(actor,{listingId:id,action:'whatsapp',stage:'collaborates',directCall:true});
    expect((await item.get()).data()).toMatchObject({requestId:before,state:'called',paused:true,directCallAt:expect.any(String)});
    expect((await root.collection('items').get()).size).toBe(1);
    const date=localTime(Date.now()).date;
    expect(await report(db,actor.agencyId,{source:'',from:date,to:date,agent:'',search:''})).toMatchObject({directCalls:1,contacted:0});
    const stamp=new Date().toISOString();await item.update({acceptedAt:stamp});
    await updateProspect(actor,{listingId:id,action:'whatsapp',stage:'taken',directCall:true});
    expect((await item.get()).get('acceptedAt')).toBe(stamp);
  });
  it('confirms a private profile and queues only its own original listing, even with delivery locked',async()=>{
    const {change,item,id,favorite,root}=await setup();
    await db.collection('ownerListings').doc(id).update({source:'imoradar24',originSourceLabel:'OLX',link:'https://www.imoradar24.ro/oferta/garsoniera-213',ownerPhone:''});
    await change('prospecting');
    const reply=(props:unknown)=>({ok:()=>true,text:async()=>'<div data-page="'+JSON.stringify({props}).replaceAll('"','&quot;')+'"></div>'});
    expect(await imoradarAccount(db,actor,'start')).toMatchObject({status:'connecting'});
    browser.request.mockResolvedValueOnce(reply({auth:{authenticated:false}}));
    await expect(imoradarAccount(db,actor,'confirm')).rejects.toThrow('Autentificarea');
    browser.request.mockResolvedValueOnce(reply({auth:{authenticated:true}}));
    expect(await imoradarAccount(db,actor,'confirm')).toMatchObject({status:'connected'});
    const conn=db.collection('ownerListingImoradarConnections').doc(createHash('sha256').update(actor.agencyId+':'+actor.uid).digest('hex'));
    await conn.update({next:Date.now()-1});
    const other={...actor,uid:randomUUID()};
    await db.collection('users').doc(other.uid).set({role:'agent',agencyId:actor.agencyId});
    expect(await imoradarAccount(db,other,'status')).toMatchObject({status:'disconnected'});
    browser.request.mockResolvedValueOnce(reply({auth:{authenticated:true},listingMeta:{id:213},sections:[{type:'listing-sources',data:{items:[{inlineAction:{href:'https://www.imoradar24.ro/link-extern/213?source=olx.ro'}}]}}]}));
    browser.request.mockResolvedValueOnce({headers:()=>({location:'https://www.olx.ro/d/oferta/id-123.html?utm_source=x'})});
    await resolveNextImoradar(db);
    expect(queued).toHaveBeenCalledWith(expect.objectContaining({requestedByUid:actor.uid,link:'https://www.olx.ro/d/oferta/id-123.html'}));
    expect((await item.get()).get('originalLink')).toBe('https://www.olx.ro/d/oferta/id-123.html');
    expect((await favorite.get()).get('phoneExtractionStatus')).toBe('queued');
    await resolveNextImoradar(db);expect(queued).toHaveBeenCalledTimes(1);
    expect((await root.get()).get('settings.paused')).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    await imoradarAccount(db,actor,'disconnect');expect((await conn.get()).exists).toBe(false);
  },30000);
  it.each([['OLX','https://www.olx.ro/d/oferta/test-ID12a.html'],['Publi24','https://www.publi24.ro/anunturi/imobiliare/anunt/test/1234.html'],['Anuntul.ro','https://www.anuntul.ro/anunt-apartament-test-1234']])('uses the correct phone queue for %s without sending messages',async(label,url)=>{
    const {change,item,favorite,root,id}=await setup();
    await desktopKey(db,actor,true);
    await db.collection('ownerListings').doc(id).update({source:'imoradar24',originSourceLabel:label,link:'https://www.imoradar24.ro/oferta/garsoniera-213',ownerPhone:''});
    await change('prospecting');
    await localPhone(db,actor,id,{operation:'review',reason:'conflict'});
    expect((await favorite.get()).get('phoneExtractionStatus')).toBe('source_review');
    await attachOriginal(db,actor,id,url,'local');
    expect(queued).not.toHaveBeenCalled();
    if(label==='Publi24'){
      const jobs=await db.collection('ownerListingEnrichmentQueue').where('listingId','==',id).get();
      expect(jobs.size).toBe(1);
      expect(jobs.docs[0].data()).toMatchObject({link:url,status:'pending',taskType:'phone',source:'publi24',requestedByUid:actor.uid});
      await expect(localPhone(db,actor,id,{operation:'claim'})).rejects.toThrow();
      expect((await root.get()).get('settings.paused')).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
      return;
    }
    const [a,b]=await Promise.all([1,2].map(()=>localPhone(db,actor,id,{operation:'claim'})));
    const task=[a,b].find(v=>'ticket' in v);
    expect([a,b].filter(v=>'ticket' in v)).toHaveLength(1);
    expect(task).toMatchObject({url});
    const result={operation:'finish',ticket:task&&'ticket' in task?task.ticket:'',status:'available',phone:'0722000111'};
    await expect(localPhone(db,{...actor,uid:randomUUID()},id,result)).rejects.toThrow();
    await expect(localPhone(db,actor,id,{...result,phone:'12345'})).rejects.toThrow();
    await localPhone(db,actor,id,result);
    await expect(localPhone(db,actor,id,result)).rejects.toThrow();
    expect((await favorite.get()).data()).toMatchObject({ownerPhone:'0722000111',phoneExtractionStatus:'available'});
    expect((await item.get()).data()).toMatchObject({phone:'0722000111',state:'selected'});
    expect((await root.get()).get('settings.paused')).toBe(true);
    expect((await root.collection('jobs').get()).empty).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  },30000);
  it('refuses late local results after a manual call, and excludes login challenges from contact data',async()=>{
    const {id,change,item,favorite}=await setup(true);
    await change('prospecting');
    const t:any=await localPhone(db,actor,id,{operation:'claim'});
    await localPhone(db,actor,id,{operation:'finish',ticket:t.ticket,status:'challenge'});
    expect((await favorite.get()).get('phoneExtractionStatus')).toBe('local_challenge');
    expect((await favorite.get()).get('ownerPhone')).toBeFalsy();
    const lease=item.collection('private').doc('localPhone');
    await lease.update({at:0});
    const second:any=await localPhone(db,actor,id,{operation:'claim',retry:true});
    await updateProspect(actor,{listingId:id,action:'whatsapp',stage:'does_not_collaborate',directCall:true});
    await expect(localPhone(db,actor,id,{operation:'finish',ticket:second.ticket,status:'available',phone:'0722000111'})).rejects.toThrow();
    expect((await favorite.get()).get('ownerPhone')).toBeFalsy();
  },30000);
  it('isolates local profiles and accepts a matching original URL only once',async()=>{
    const {change,item,id}=await setup();
    await db.collection('ownerListings').doc(id).update({source:'imoradar24',originSourceLabel:'OLX',link:'https://www.imoradar24.ro/oferta/garsoniera-213',ownerPhone:''});
    await change('prospecting');
    const other={...actor,uid:randomUUID()};
    await db.collection('users').doc(other.uid).set({role:'agent',agencyId:actor.agencyId});
    expect((await desktopKey(db,actor)).key).not.toEqual((await desktopKey(db,other)).key);
    const url='https://www.olx.ro/d/oferta/id-123.html';
    await expect(attachOriginal(db,other,id,url,'desktop')).rejects.toThrow();
    await expect(attachOriginal(db,actor,id,'https://www.publi24.ro/anunturi/id.html','manual')).rejects.toThrow();
    await attachOriginal(db,actor,id,url+'?tracking=test','desktop');
    await expect(attachOriginal(db,actor,id,url,'manual')).rejects.toThrow();
    expect((await item.get()).get('originalLink')).toBe(url);
    expect(queued).toHaveBeenCalledTimes(1);expect(fetch).not.toHaveBeenCalled();
  });
  it('creates exactly one item, protects assignment, retains decisions and blocks sends',async()=>{
    const {root,change,item,favorite}=await setup();
    await change('prospecting');const req=(await item.get()).get('requestId');
    await change('prospecting');expect((await root.collection('items').get()).size).toBe(1);
    expect((await item.get()).data()).toMatchObject({requestId:req,phone:'0722000111',manual:true,addedToProspects:true});
    const other={...actor,role:'agent',uid:randomUUID()};await db.collection('users').doc(other.uid).set({role:'agent',agencyId:actor.agencyId});
    await expect(change('taken',other)).rejects.toThrow();
    for(const stage of ['prospecting','collaborates','taken','does_not_collaborate','prospecting'] as const){
      await change(stage);expect(listingStage((await favorite.get()).data() as any)).toBe(stage);
    }
    expect((await item.get()).data()).toMatchObject({decision:'pending',paused:true,human:true});
    await runAgency(db,actor.agencyId);
    expect((await db.collection('communicationOutboundJobs').get()).empty).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  },30000);
  it('queues OLX, displays the resolved phone even while locked and prepares the correct conversation without dispatch',async()=>{
    const {change,item,favorite,root,settings,id}=await setup(true);
    const potential=await candidates(db,actor.agencyId,settings,Date.now());
    expect(potential.some(c=>c.id===id)).toBe(true);
    await change('prospecting');expect(queued).toHaveBeenCalledWith(expect.objectContaining({listingId:id,agencyId:actor.agencyId}));
    expect((await item.get()).get('state')).toBe('phone');
    await favorite.update({ownerPhone:'0722000111',phoneExtractionStatus:'available'});
    const response=await GET(new Request('https://example.com/api/communications/prospecting'));
    const data=await response.json();expect(data.items?.[0],JSON.stringify(data)).toMatchObject({id,phone:'0722000111',state:'selected'});
    await root.update({'settings.paused':false});
    await processItem(db,actor,item,{...settings,paused:false},'one');
    expect((await item.get()).data()).toMatchObject({state:'ready',consent:true,phone:'0722000111',conversationId:expect.any(String)});
    expect((await db.collection('communicationOutboundJobs').get()).empty).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  },30000);
});
