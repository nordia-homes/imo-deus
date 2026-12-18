import {describe,it,expect,vi} from 'vitest';
import {Firestore} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {savePhone,mobileNumber,masked} from '@/lib/owner-listings/manual-phone';
import {pendingPhones,phoneKey,authenticatePhone} from '@/lib/owner-listings/phone-api';
import {workspace,phoneClaim,declinesAgencies} from '../prospecting/dispatch';
vi.mock('@/firebase/admin',async()=>{const {Firestore}=await import('firebase-admin/firestore');return {adminDb:new Firestore({projectId:'demo-phones'})};});
vi.mock('@/lib/owner-listings/sources/publi24',()=>({scrapePubli24ListingDetail:vi.fn(async()=>({source:'publi24',contactPhone:'0722 000 111',contactPhoneStatus:'available'}))}));
vi.mock('@/lib/firebase-app-hosting',()=>({requireAgencyUserFromBearerToken:vi.fn()}));

it('normalizes complete Romanian mobiles and rejects partial, fixed, foreign and mixed input',()=>{
  for(const p of ['0722 000 111','+40 722 000 111','0040-722-000-111'])expect(mobileNumber(p)).toBe('+40722000111');
  for(const p of ['0211234567','0722 000 11','07xx xxx xxx','abc0722000111','+33722000111',''])expect(()=>mobileNumber(p)).toThrow();
  expect(masked('+40722000111')).not.toContain('722000111');
  for(const d of ['Fără agenții','NU colaborez cu agenții','Nu doresc colaborare cu agenții','Rog agențiile să nu mă sune'])expect(declinesAgencies({description:d})).toBe(true);
});
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('manual phones, locked WhatChimp',()=>{
  const db=new Firestore({projectId:'demo-phones'});
  async function seed(){
    const a={uid:randomUUID(),agencyId:randomUUID()},root=workspace(db,a.agencyId),agency=db.collection('agencies').doc(a.agencyId);
    const items=[1,2,3].map(()=>root.collection('items').doc()),batch=db.batch();
    batch.set(root,{settings:{paused:true}});
    batch.set(db.collection('users').doc(a.uid),{agencyId:a.agencyId,role:'agent',displayName:'Agent demo'});
    const fav=(id:string)=>agency.collection('ownerListingFavorites').doc(id);
    items.forEach((ref,i)=>{
      const link='https://www.olx.ro/d/oferta/test-ID'+i+'.html';
      batch.set(ref,{uid:a.uid,source:'olx',link,title:'Oferta '+i,state:'phone',addedToProspects:true,addedAt:Date.now()+i});
      batch.set(db.collection('ownerListings').doc(ref.id),{link,source:'olx',ownerType:'owner',isCanonical:true,publicationStatus:'ready'});
      batch.set(fav(ref.id),{isFavoriteActive:true,whatsappAgentId:a.uid});
    });
    await batch.commit();
    return {a,root,agency,items,fav};
  }
  it('handles three offers, phone history, idempotency, confirmation and STOP without sends',async()=>{
    const {a,items:[one,two,three],fav,root}=await seed();
    const p={phone:'0722000111',source:'manual_olx'};
    expect((await pendingPhones(db,a,'')).items).toHaveLength(3);
    expect(await savePhone(db,a,one.id,p)).toMatchObject({state:'selected',saved:true});
    expect((await fav(one.id).get()).get('ownerPhone')).toBe('+40722000111');
    expect(await savePhone(db,a,one.id,p)).toMatchObject({unchanged:true});
    const history=await one.collection('phoneHistory').get();
    expect(history.size).toBe(1);
    expect(history.docs[0].data()).toMatchObject({uid:a.uid,operator:'Agent demo',before:'',after:'+40722000111',source:'Manual · verificare OLX',from:'phone',to:'selected',at:expect.any(String),link:expect.stringMatching(/olx/)});
    await expect(savePhone(db,a,two.id,{phone:'07220'})).rejects.toThrow();
    expect(await savePhone(db,a,two.id,p)).toMatchObject({confirm:'duplicate',id:one.id});
    expect((await two.get()).get('phone')).toBeUndefined();
    expect(await savePhone(db,a,two.id,{...p,duplicateId:one.id})).toMatchObject({saved:true});
    await phoneClaim(db,a.agencyId,'0733000111').set({revoked:true});
    await expect(savePhone(db,a,three.id,{phone:'0733000111'})).rejects.toThrow(/refuzat/);
    await db.collection('ownerListings').doc(three.id).update({description:'Nu colaborez cu agenții'});
    await expect(savePhone(db,a,three.id,{phone:'0744000111'})).rejects.toThrow(/Nu se contactează/);
    expect((await root.get()).get('settings.paused')).toBe(true);
    expect((await db.collection('communicationOutboundJobs').where('agencyId','==',a.agencyId).get()).empty).toBe(true);
  });
  it('cancels unsent invitations, releases a reservation, clears leases, rejects stale writes and never edits in-flight sends',async()=>{
    const {a,items:[one],agency}=await seed();
    await savePhone(db,a,one.id,{phone:'0722000111'});
    const job=db.collection('communicationOutboundJobs').doc(),chat=agency.collection('conversations').doc(),budget=agency.collection('communicationBudgets').doc();
    await job.set({status:'sending',agencyId:a.agencyId,workflow:{listingId:one.id},conversationId:chat.id,estimate:{amount:45},budgetId:budget.id});
    await chat.set({ownerListingId:one.id,assigneeId:a.uid});await budget.set({reservedMicros:70});
    await one.update({jobId:job.id,conversationId:chat.id});await one.collection('private').doc('localPhone').set({ticket:'stale'});
    const change={phone:'0733000111',replace:true,expected:'0722000111'};
    expect(await savePhone(db,a,one.id,{phone:change.phone})).toMatchObject({confirm:'replace'});
    await expect(savePhone(db,a,one.id,change)).rejects.toThrow(/Expedierea/);
    await job.update({status:'deferred'});
    expect(await savePhone(db,a,one.id,change)).toMatchObject({cancelled:true});
    expect((await job.get()).get('status')).toBe('cancelled');
    expect((await budget.get()).get('reservedMicros')).toBe(25);
    expect((await one.collection('private').doc('localPhone').get()).exists).toBe(false);
    await expect(savePhone(db,a,one.id,{...change,phone:null})).rejects.toThrow(/modificat/);
    expect(await savePhone(db,a,one.id,{phone:null,replace:true,expected:change.phone})).toMatchObject({state:'phone'});
  });
  it('uses the server queue for a Desktop Imoradar link to Publi24 and saves the direct contact',async()=>{
    const {a,items:[one],fav}=await seed();
    const {attachOriginal}=await import('@/lib/owner-listings/imoradar-connection');
    const {drainNextOwnerListingEnrichmentQueueItem}=await import('@/lib/owner-listings/enrichment-queue');
    const {scrapePubli24ListingDetail}=await import('@/lib/owner-listings/sources/publi24');
    const link='https://www.imoradar24.ro/oferta/casa-12345',url='https://www.publi24.ro/anunturi/apartament/anunt/demo/abc.html';
    const listing={link,source:'imoradar24',originSourceLabel:'Publi24'};
    await db.collection('ownerListings').doc(one.id).update(listing);
    await one.update(listing);await fav(one.id).update({phoneExtractionRequestedBy:a.uid});
    await attachOriginal(db,a,one.id,url,'local');
    const result=await drainNextOwnerListingEnrichmentQueueItem();
    expect(result).toMatchObject({listingId:one.id,status:'processed'});
    expect(scrapePubli24ListingDetail).toHaveBeenCalledWith(url,{requirePhone:true});
    expect((await fav(one.id).get()).data()).toMatchObject({ownerPhone:'0722000111',phoneExtractionStatus:'available',phoneResolvedBy:'publi24-direct'});
  });
  it('includes pre-contact human review items without releasing the hold or modifying an active chat',async()=>{
    const {a,items:[one,two]}=await seed();
    await one.update({human:true,paused:false});
    await two.update({human:true,conversationId:'managed-by-agent'});
    const pending=await pendingPhones(db,a,'');
    expect(pending.items.map(d=>d.id)).toContain(one.id);
    expect(pending.items.map(d=>d.id)).not.toContain(two.id);
    expect(await savePhone(db,a,one.id,{phone:'0722000111'})).toMatchObject({saved:true,held:true});
    expect((await one.get()).data()).toMatchObject({human:true,paused:true,phone:'+40722000111'});
    await expect(savePhone(db,a,two.id,{phone:'0733000111'})).rejects.toThrow();
  });
  it('limits API access to the key owner and checks revocation inside the write',async()=>{
    const {a,items:[one]}=await seed();
    const issued=await phoneKey(db,a,'generate');
    const req=new Request('https://example.test',{headers:{authorization:'Bearer '+('key' in issued?issued.key:'')}});
    const actor=await authenticatePhone(db,req);
    expect((await pendingPhones(db,actor,'')).items[0]).not.toHaveProperty('phone');
    await phoneKey(db,a,'revoke');
    await expect(authenticatePhone(db,req)).rejects.toThrow();
    await expect(savePhone(db,actor,one.id,{phone:'0722000111'})).rejects.toThrow();
  });
});
