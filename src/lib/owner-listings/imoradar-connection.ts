import {createHash,randomUUID} from 'node:crypto';
import type {DocumentData,Firestore,DocumentReference} from 'firebase-admin/firestore';
import type {Page} from 'playwright';
import {createBrowserbaseContext,createBrowserbaseSession,releaseBrowserbaseSession,getBrowserbaseSessionLiveUrls,
  openBrowserbasePage,deleteBrowserbaseContext,connectToBrowserbaseSession,withBrowserbaseSession} from './browserbase';
import {activeMember} from '@/lib/communications/prospecting/routing';
import {CommunicationError} from '@/lib/communications/server';
import {imoradarOffer,imoradarProps,originalAction} from './prospect-gallery';
import {phoneListingUrl,originalPortal} from './prospect-origin';
import {upsertProspectingOlxPhoneQueueEntry} from './olx-phone-queue';
import {upsertPubli24ProspectingPhoneQueueEntry} from './enrichment-queue';

type Agent={uid:string;agencyId:string};
const profiles='ownerListingImoradarConnections';
const profileRef=(db:Firestore,a:Agent)=>db.collection(profiles).doc(createHash('sha256').update(a.agencyId+':'+a.uid).digest('hex'));
const site='https://www.imoradar24.ro';
async function member(db:Firestore,a:Agent){
  if(!activeMember((await db.collection('users').doc(a.uid).get()).data(),a.agencyId))throw new CommunicationError('Acces revocat.',403);
}
async function lease<T>(db:Firestore,ref:DocumentReference,fn:(profile:DocumentData)=>Promise<T>){
  const key=randomUUID();
  const profile=await db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data()||{};
    if(row.until>Date.now())throw new CommunicationError('Profilul procesează o cerere. Încearcă din nou în câteva momente.',409);
    tx.set(ref,{lock:key,until:Date.now()+240000},{merge:true});return row;
  });
  try{return await fn(profile);}
  finally{await db.runTransaction(async tx=>{if((await tx.get(ref)).get('lock')===key)tx.update(ref,{until:0,lock:null});});}
}
export async function imoradarAccount(db:Firestore,a:Agent,operation:string){
  const ref=profileRef(db,a);
  await member(db,a);
  if(operation==='status'){
    const snap=await ref.get();
    return {status:snap.get('status')||'disconnected',last:snap.get('last')||null,message:snap.get('message')||''};
  }
  return lease(db,ref,async profile=>{
    const {agencyId,uid}=a;
    if(operation==='disconnect'){
      if(profile.session)await releaseBrowserbaseSession(profile.session);
      if(profile.context)await deleteBrowserbaseContext(profile.context);
      if(profile.desktopKey)await ref.set({desktopKey:profile.desktopKey,agencyId,uid,status:'disconnected'});
      else await ref.delete();
      return {status:'disconnected'};
    }
    if(operation==='start'){
      if(profile.session)await releaseBrowserbaseSession(profile.session).catch(()=>{});
      const context=profile.context||(await createBrowserbaseContext()).id;
      await ref.set({uid,agencyId,context,status:'connecting',session:null,next:null,message:''},{merge:true});
      const session=await createBrowserbaseSession({contextId:context,agencyId,uid,purpose:'imoradar-login'});
      try{
        await openBrowserbasePage(session.id,site+'/cont/autentificare');
        const live=await getBrowserbaseSessionLiveUrls(session.id);
        const view=new URL(live.pages?.find(p=>p.url.startsWith(site+'/'))?.debuggerFullscreenUrl||live.debuggerFullscreenUrl);
        if(view.protocol!=='https:'||!/(^|\.)browserbase\.com$/.test(view.hostname))throw Error('invalid view');
        view.searchParams.set('navbar','false');
        await ref.update({session:session.id});
        return {status:'connecting',liveViewUrl:view.href};
      }catch(e){await releaseBrowserbaseSession(session.id).catch(()=>{});throw e;}
    }
    if(operation==='confirm'){
      if(!profile.session||profile.status!=='connecting')throw new CommunicationError('Redeschide conectarea Imoradar24.',409);
      const connected=await connectToBrowserbaseSession(profile.session);
      try{
        const res=await connected.context.request.get(site+'/',{timeout:14000,maxRedirects:0});
        const props=imoradarProps(await res.text());
        if(!res.ok()||props?.auth?.authenticated!==true)throw new CommunicationError('Autentificarea nu este confirmată. Intră în contul Imoradar24 și apasă din nou pe confirmare.',409);
      }finally{await connected.browser.close().catch(()=>{});}
      await releaseBrowserbaseSession(profile.session);
      await ref.update({session:null,status:'connected',next:Date.now()+15000,retryAt:Date.now(),cursor:null,last:null,message:'Se verifică proprietățile adăugate.'});
      return {status:'connected'};
    }
    if(operation==='retry'&&profile.status==='connected'){
      await ref.update({next:Date.now(),cursor:null,message:'Reverificare programată.',retryAt:Date.now()});return {status:'connected'};
    }
    throw new CommunicationError('Conectează mai întâi contul Imoradar24.',409);
  });
}

export function checkedDestination(destination:string,provider:string){
  if(!['olx','publi24','anuntul'].includes(provider))return '';
  try{
    const url=new URL(destination);
    if(![provider+'.ro','www.'+provider+'.ro'].includes(url.hostname))return '';
    url.search='';url.hash='';
    return phoneListingUrl({source:provider,link:url.href},provider as 'olx'|'publi24'|'anuntul');
  }catch{return '';}
}
async function locate(page:Page,offer:string,provider:string):Promise<{url?:string;error?:string;expired?:boolean}>{
  const response=await page.context().request.get(offer,{maxRedirects:0,timeout:10000});
  if(!response.ok())return {error:'Anunțul nu este disponibil în Imoradar24.'};
  const props=imoradarProps(await response.text());
  if(!props)return {error:'Pagina portalului nu a putut fi verificată.'};
  if(props.auth?.authenticated!==true)return {expired:true,error:'Reconectează Imoradar24.'};
  const action=originalAction(props,offer,provider);
  if(action&&new URL(action).origin!==site)return {url:checkedDestination(action,provider),...(!checkedDestination(action,provider)?{error:'Adresa anunțului este incompletă.'}:{})};
  if(!action)return {error:'Portalul nu oferă un link care să corespundă anunțului și sursei. Verifică oferta originală.'};
  // Observe the destination of the portal's own button. Never open external URLs in the signed-in profile.
  let found='';
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===site||(!request.isNavigationRequest()&&url.origin==='https://assets.imoradar24.ro'))return route.continue();
    if(request.isNavigationRequest()&&request.frame()===page.mainFrame())found=checkedDestination(url.href,provider);
    return route.abort();
  });
  try{
    const result=await page.context().request.get(action,{timeout:10000,maxRedirects:0});
    const redirect=result.headers().location;
    if(redirect)found=checkedDestination(redirect,provider);
    if(!redirect&&result.ok()){
      await page.goto(action,{waitUntil:'domcontentloaded',timeout:12000}).catch(()=>{});
      for(let i=0;i<12&&!found;i++)await page.waitForTimeout(250);
      found=found||checkedDestination(page.url(),provider);
    }
    return found?{url:found}:{error:'Nu am putut confirma destinația anunțului. Verifică accesul în Imoradar24.'};
  }finally{await page.unrouteAll({behavior:'wait'});}
}

export function eligible(row:DocumentData|undefined,uid:string,direct=false){
  return row&&row.uid===uid&&!row.test&&(row.source==='imoradar24'||direct&&['olx','publi24','anuntul'].includes(row.source))&&row.addedToProspects&&
    !row.removedFromQueue&&!row.directCallAt&&!row.paused&&!row.human&&!row.taken&&!row.closed&&!row.excluded&&!row.jobId&&
    !row.acceptedAt&&!row.phone&&(!row.decision||row.decision==='pending');
}
export function contactAllowed(f:DocumentData|undefined,uid:string){
  return !!f?.isFavoriteActive&&f.phoneExtractionRequestedBy===uid&&!f.ownerPhone&&!f.phoneManualOverride&&!f.collaborationStatus&&
    !f.takenByAgentId&&!f.aiDoNotCall&&(!f.whatsappAgentId||f.whatsappAgentId===uid);
}
export async function resolveNextImoradar(db:Firestore){
  const due=await db.collection(profiles).where('next','<=',Date.now()).orderBy('next').limit(1).get();
  const ref=due.docs[0]?.ref;
  if(!ref)return;
  await lease(db,ref,async profile=>{
    if(profile.status!=='connected'||!profile.context||!profile.next||profile.next>Date.now())return;
    const {agencyId,uid}=profile;
    try{
      await member(db,{agencyId,uid});
      const items=db.collection('whatsappProspecting').doc(agencyId).collection('items');
      const favorites=db.collection('agencies').doc(agencyId).collection('ownerListingFavorites');
      let query=items.where('uid','==',uid).orderBy('addedAt','desc');
      if(profile.cursor){const after=await items.doc(profile.cursor).get();if(after.exists)query=query.startAfter(after);}
      const rows=await query.limit(50).get();
      const batch:{doc:FirebaseFirestore.QueryDocumentSnapshot;listing:FirebaseFirestore.DocumentSnapshot;contact:FirebaseFirestore.DocumentSnapshot;offer:string;provider:string}[]=[];
      let cursor:string|null=null;
      for(const doc of rows.docs){
        const row=doc.data();
        if(!eligible(row,uid)||row.originalLink&&row.originCheckedAt||row.originCheckedAt&&row.originCheckedAt>=(profile.retryAt||0))continue;
        const [listing,contact]=await Promise.all([db.collection('ownerListings').doc(doc.id).get(),favorites.doc(doc.id).get()]);
        const data=listing.data(),offer=imoradarOffer(data?.link);
        if(!data||!offer||row.link!==data.link||!data.isCanonical||data.publicationStatus!=='ready'||data.ownerType!=='owner'||!contactAllowed(contact.data(),uid))continue;
        const provider=originalPortal(data).toLowerCase();
        if(!['olx','publi24'].includes(provider)||phoneListingUrl(data,provider as 'olx'|'publi24'))continue;
        batch.push({doc,listing,contact,offer,provider});
        if(batch.length===3){cursor=doc.id;break;}
      }
      if(!cursor&&rows.size===50)cursor=rows.docs[49].id;
      let expired=false,linked=0;
      if(batch.length)await withBrowserbaseSession({contextId:profile.context,agencyId,uid,purpose:'imoradar-link'},async({page})=>{
        for(const {doc,listing,contact,offer,provider} of batch){
          const result=await locate(page,offer,provider);
          if(result.expired){expired=true;break;}
          const url=result.url||'';
          const ok=await db.runTransaction(async tx=>{
            const [item,f,original,user]=await Promise.all([tx.get(doc.ref),tx.get(contact.ref),tx.get(listing.ref),tx.get(db.collection('users').doc(uid))]);
            if(!eligible(item.data(),uid)||!contactAllowed(f.data(),uid)||!activeMember(user.data(),agencyId)||
               !original.exists||original.get('link')!==item.get('link')||original.get('publicationStatus')!=='ready'||
               original.get('ownerType')!=='owner'||!original.get('isCanonical')||originalPortal(original.data()!).toLowerCase()!==provider)return false;
            const note=result.error||'Link confirmat. Se preia telefonul de pe '+originalPortal(original.data()!)+'.';
            tx.update(f.ref,{phoneExtractionStatus:url?'queued':'source_review',phoneExtractionMessage:note});
            tx.update(item.ref,{originalLink:url,needsOriginalLink:!url,reason:note,originCheckedAt:Date.now()});
            return !!url;
          });
          if(!ok)continue;
          const enqueue=provider==='olx'?upsertProspectingOlxPhoneQueueEntry:upsertPubli24ProspectingPhoneQueueEntry;
          try{
            await enqueue({adminDb:db,agencyId,requestedByUid:uid,requestedByName:contact.get('phoneExtractionRequestedByName')||'Agent',
              listingId:doc.id,link:url,title:doc.get('title')||'',forceRetry:true});
            linked++;
          }catch(e){await doc.ref.update({originCheckedAt:0});throw e;}
        }
      });
      await db.runTransaction(async tx=>{
        const current=await tx.get(ref);
        const more=current.get('wake')!==profile.wake;
        tx.update(ref,{status:expired?'expired':'connected',cursor:more?null:cursor,next:expired?null:cursor||more?Date.now()+30000:null,
          last:Date.now(),failures:0,message:expired?'Sesiunea a expirat. Reconectează Imoradar24.':batch.length?
            'Linkuri confirmate în ultima verificare: '+linked+' din '+batch.length+'.':'Verificare încheiată.'});
      });
    }catch(e){
      const disabled=e instanceof CommunicationError&&e.status===403;
      const failures=(profile.failures||0)+1;
      await ref.update({failures,next:disabled||failures>=3?null:Date.now()+300000,...(disabled?{status:'expired'}:{}),
        message:'Verificarea a fost întreruptă. Verifică sesiunea și reîncearcă.'});
    }
  });
}

// The desktop keeps its browser profile locally. The CRM receives only the public offer URL.
export async function desktopKey(db:Firestore,a:Agent,phones=false){
  await member(db,a);
  const ref=profileRef(db,a);
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),current=snap.get('desktopKey');
    if(phones&&!snap.get('localPhones'))tx.set(ref,{localPhones:true},{merge:true});
    if(current)return {key:current};
    const key=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
    tx.set(ref,{uid:a.uid,agencyId:a.agencyId,desktopKey:key},{merge:true});
    return {key};
  });
}
export async function attachOriginal(db:Firestore,a:Agent,id:string,raw:string,mode:'desktop'|'manual'|'local'){
  const item=db.collection('whatsappProspecting').doc(a.agencyId).collection('items').doc(id);
  const favorite=db.collection('agencies').doc(a.agencyId).collection('ownerListingFavorites').doc(id);
  const record=await db.runTransaction(async tx=>{
    const [row,f,l,user]=await Promise.all([tx.get(item),tx.get(favorite),tx.get(db.collection('ownerListings').doc(id)),tx.get(db.collection('users').doc(a.uid))]);
    if(!eligible(row.data(),a.uid)||!contactAllowed(f.data(),a.uid)||!activeMember(user.data(),a.agencyId)||
      !l.exists||l.get('link')!==row.get('link')||!imoradarOffer(l.get('link'))||l.get('publicationStatus')!=='ready'||
      l.get('ownerType')!=='owner'||!l.get('isCanonical')||l.get('source')!=='imoradar24'||row.get('originalLink'))
      throw new CommunicationError('Oferta nu mai este disponibilă pentru preluare sau aparține altui agent.',409);
    const provider=originalPortal(l.data()!).toLowerCase().replace(/\.ro$/,'');
    const url=checkedDestination(raw,provider);
    if(!url)throw new CommunicationError('Adresa trebuie să fie linkul direct al anunțului de pe '+originalPortal(l.data()!)+'. Verifică sursa și proprietatea.',400);
    const note='Link confirmat. Se preia numărul de telefon.';
    tx.update(item,{originalLink:url,originalLinkBy:a.uid,originalLinkMode:mode,needsOriginalLink:false,reason:note,originCheckedAt:Date.now()});
    tx.update(favorite,{phoneExtractionStatus:'queued',phoneExtractionMessage:note});
    return {url,provider,name:f.get('phoneExtractionRequestedByName')||'Agent',title:l.get('title')||''};
  });
  if((mode==='local'&&record.provider==='olx')||record.provider==='anuntul')return {queued:true};
  const enqueue=record.provider==='olx'?upsertProspectingOlxPhoneQueueEntry:upsertPubli24ProspectingPhoneQueueEntry;
  try{
    await enqueue({adminDb:db,agencyId:a.agencyId,requestedByUid:a.uid,requestedByName:record.name,
      listingId:id,link:record.url,title:record.title,forceRetry:true});
  }catch{
    await db.runTransaction(async tx=>{
      const r=await tx.get(item),f=await tx.get(favorite);
      if(r.get('originalLink')!==record.url||f.get('ownerPhone')||!eligible(r.data(),a.uid))return;
      tx.update(item,{originalLink:'',needsOriginalLink:true,originCheckedAt:0,reason:'Reîncearcă preluarea linkului.'});
      tx.update(favorite,{phoneExtractionStatus:'missing_link',phoneExtractionMessage:'Reîncearcă preluarea linkului.'});
    });
    throw new CommunicationError('Linkul nu a putut fi pus în coadă. Încearcă din nou.',503);
  }
  return {queued:true};
}
