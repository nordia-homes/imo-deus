import { Firestore } from 'firebase-admin/firestore';
import { afterAll,describe,expect,it,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { settingsSchema,defaults } from '../prospecting/settings';
import { assignAgent,activeMember } from '../prospecting/routing';
import { workspace } from '../prospecting/dispatch';
import { confirmFinance,financeOptions,returnsReport,verifiedRows } from '../prospecting/finance';
import { analyze } from '../prospecting/jarvis';
import { safeDraft,requiredHandoff } from '../prospecting/guards';
import { practiceCases } from '../prospecting/academy';
import { safetyCases } from './prospecting-cases';
import { runAgency } from '../prospecting/worker';
import { report } from '../prospecting/report';

vi.mock('@/lib/firebase-app-hosting',()=>({requireAgencyUserFromBearerToken:vi.fn()}));

it('routes by words, diacritics, specificity, schedule, rotation and existing reservation',()=>{
  const now=Date.parse('2026-12-15T10:00:00Z');
  const rule={uid:'a',zones:'Cluj, Marasti',start:'10:00',end:'13:00',days:[2],enabled:true};
  const settings=settingsSchema.parse({agentId:'default',routing:[rule,{...rule,uid:'b',zones:'Mărăști'},{...rule,uid:'c',zones:'Cluj Arena'}]});
  const all=new Set(['a','b','c','default']);
  const route=(location:string,rotation:string[]=[],owner:string|null=null,at=now)=>assignAgent(settings,location,at,all,rotation,owner)?.uid;
  expect(route('Mărăști')).toBe('a');
  expect(route('Marasti',['a'])).toBe('b');
  expect(route('Marasti',['b','a'])).toBe('b');
  expect(route('Cluj Arena, Cluj')).toBe('c');
  expect(route('Clujean')).toBe('default');
  expect(route('Mărăști',[],null,now+3600000)).toBeUndefined();
  expect(route('Mărăști',[],'c')).toBe('c');
  expect(route('Mărăști',[],'foreign')).toBeUndefined();
  expect(activeMember({agencyId:'ours',role:'agent',disabled:true},'ours')).toBe(false);
  expect(activeMember({agencyId:'another',role:'admin'},'ours')).toBe(false);
  expect(settingsSchema.safeParse({routing:[{...rule,start:'14:30'}]}).success).toBe(false);
});

it('keeps 250 practice examples separate from 1,000 offline handoff scenarios',async()=>{
  expect(new Set(practiceCases.map(c=>c.property+'|'+c.text)).size).toBe(250);
  expect(new Set(safetyCases.map(c=>c.prompt+'|'+c.answer)).size).toBe(1000);
  const respond=vi.fn(async()=>{throw new Error('Unexpected provider request');});
  for(const c of safetyCases) {
    expect(requiredHandoff(c.answer),c.answer).toBe(c.expected);
    const result=await analyze({agencyId:'agency',uid:'agent'},defaults,['Agenție: '+c.prompt,'Proprietar: '+c.answer],'',{id:'mock',respond});
    expect(result).toMatchObject({intent:c.expected,approved:false,reply:'',costUSD:0});
  }
  expect(respond).not.toHaveBeenCalled();
  expect(requiredHandoff('Nu vreau exclusivitate.')).toBeNull();
  expect(requiredHandoff('Cât este comisionul?')).toBeNull();
  expect(requiredHandoff('Aș vrea să aflu mai multe')).toBeNull();
  expect(safeDraft('Avem cumpărători pentru apartamentul dvs.')).toBe(false);
  expect(safeDraft('Aplicăm un comision de 2%.')).toBe(false);
  expect(safeDraft('Am confirmat vizionarea.')).toBe(false);
  expect(safeDraft('Ce informații v-ar fi utile?')).toBe(true);
});

it('excludes duplicated sales, keeps currencies separate and handles missing rates and zero costs',()=>{
  const finance={confirmed:true,contractId:'contract',saleId:'sale',received:1200,currency:'EUR'};
  const rows=[{finance},{finance},{finance:{...finance,contractId:'c2'}}];
  expect(returnsReport(rows,{EUR:2},1,{})).toMatchObject({contracts:2,sales:1,total:null,revenue:null,costPerContract:null,revenueRatio:null});
  expect(returnsReport(rows,{EUR:2},1,{eur:5,usd:4,infrastructure:1,subscription:5})).toMatchObject({
    contracts:2,sales:1,total:20,revenue:6000,costPerContract:10,revenueRatio:300});
  expect(returnsReport([],{},0,{})).toMatchObject({costPerContract:null,revenueRatio:null,total:0});
});

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('prospecting CRM links',()=>{
  const db=new Firestore({projectId:'demo-whatcrm-tests'});
  afterAll(async()=>{await db.terminate();});
  it('assigns the local agent and runs the shared prospect operation as that agent',async()=>{
    const agencyId=randomUUID(),agentId=randomUUID(),uid=randomUUID(),listingId=randomUUID();
    const root=workspace(db,agencyId);
    const agency=db.collection('agencies').doc(agencyId);
    const settings=settingsSchema.parse({agentId,paused:false,collect:true,connectionId:'test',partners:['imoradar24'],
      coverage:'acord test',routing:[{uid,zones:'Cotroceni',days:[0,1,2,3,4,5,6],start:'00:00',end:'23:59',enabled:true}]});
    await root.set({settings,revision:'pilot',updatedBy:agentId});
    await db.collection('users').doc(agentId).set({agencyId,role:'admin'});
    await db.collection('users').doc(uid).set({agencyId,role:'agent'});
    await agency.collection('channelConnections').doc('test').set({channel:'whatsapp',status:'connected'});
    await db.collection('ownerListings').doc(listingId).set({title:'Casă cu grădină',location:'București, Cotroceni',
      source:'imoradar24',transactionType:'sale',isCanonical:true,publicationStatus:'ready',ownerType:'owner',postedAt:Date.now(),ownerPhone:'0712345678'});
    await runAgency(db,agencyId);
    const item=await root.collection('items').doc(listingId).get();
    expect(item.data()).toMatchObject({uid,consent:true,state:'ready',assignment:'Zonă · Cotroceni'});
    expect((await agency.collection('ownerListingFavorites').doc(listingId).get()).get('reservedByAgentId')).toBe(uid);
    expect((await agency.collection('conversations').doc(item.get('conversationId')).get()).get('assigneeId')).toBe(uid);
    await db.collection('users').doc(uid).update({disabled:true});
    await item.ref.update({nextCheck:0});
    await runAgency(db,agencyId);
    expect((await item.ref.get()).get('reason')).toContain('revocat');
  });
  it('validates CRM identity, serializes duplicate claims and rechecks cancelled or removed records',async()=>{
    const agencyId=randomUUID(),uid=randomUUID();
    const actor={agencyId,uid,role:'admin'};
    await db.collection('users').doc(uid).set({agencyId,role:'admin'});
    const root=workspace(db,agencyId);
    const agency=db.collection('agencies').doc(agencyId);
    const row={phone:'0712345678',uid,acceptedAt:'2025-01-01T10:00Z',addedAt:Date.parse('2025-01-01T10:00Z'),state:'read'};
    const items=[root.collection('items').doc('one'),root.collection('items').doc('two')];
    await Promise.all(items.map(item=>item.set(row)));
    await agency.collection('properties').doc('property').set({ownerPhone:'+40712345678',title:'Test property'});
    const contract=agency.collection('generatedContracts').doc('contract');
    await contract.set({agencyId,propertyId:'property',createdAt:'2025-01-03T10:00Z'});
    const sale=agency.collection('sales').doc('sale');
    await sale.set({agencyId,propertyId:'property',stage:'completed',participants:[{role:'owner',phone:'0712345678'}]});
    const evidence={confirmed:true,signedOn:'2025-01-04',contractId:'contract',saleId:'sale',reference:'ABC-1',currency:'RON',received:920,receipt:'INC-1'};
    const options=await financeOptions(db,actor,row);
    expect(options.options[0].sales[0].id).toBe('sale');
    const save=(i:number,patch={})=>confirmFinance(db,actor,items[i],{version:'',evidence:{...evidence,...patch}});
    await expect(save(0,{confirmed:false})).rejects.toThrow();
    await expect(save(0,{signedOn:'2024-12-01'})).rejects.toThrow();
    await expect(save(0,{receipt:''})).rejects.toThrow();
    await expect(confirmFinance(db,{...actor,role:'agent'},items[0],{version:'',evidence})).rejects.toThrow('refuzat');
    await expect(confirmFinance(db,{...actor,agencyId:'foreign'},items[0],{version:'',evidence})).rejects.toThrow('refuzat');
    const attempts=await Promise.allSettled([save(0),save(1)]);
    expect(attempts.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const item=items[attempts.findIndex(r=>r.status==='fulfilled')];
    const linked=(await item.get()).data()!;
    const summary=await report(db,agencyId,{from:'2025-01-01',to:'2025-01-05',agent:'',source:'',search:''});
    expect(summary.financial).toMatchObject({contracts:1,sales:1,revenue:920,review:0});
    await sale.update({stage:'cancelled'});
    const [reversed]=await verifiedRows(db,agencyId,[linked]);
    expect(reversed).toMatchObject({finance:{saleId:null,received:0},reviewFinance:true});
    await contract.delete();
    expect((await verifiedRows(db,agencyId,[linked]))[0]).toMatchObject({finance:null,reviewFinance:true});
    await expect(confirmFinance(db,actor,item,{version:'',evidence:null})).rejects.toThrow('modificate');
    await confirmFinance(db,actor,item,{version:linked.financeVersion,evidence:null});
    expect((await root.collection('attributions').get()).empty).toBe(true);
    expect((await item.collection('events').get()).size).toBe(2);
  });
});
