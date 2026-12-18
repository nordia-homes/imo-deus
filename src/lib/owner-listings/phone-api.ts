import {createHash,randomBytes} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {z} from 'zod';
import {CommunicationError} from '@/lib/communications/server';
import {activeMember} from '@/lib/communications/prospecting/routing';
import {workspace} from '@/lib/communications/prospecting/dispatch';
import {editable,originLink,savePhone,type Operator} from './manual-phone';
import {originalPortal} from './prospect-origin';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const denied=()=>new CommunicationError('Cheie invalidă, expirată sau revocată.',401);
export async function phoneKey(db:Firestore,a:Operator,operation:string){
  const personal=workspace(db,a.agencyId).collection('agents').doc(a.uid).collection('private').doc('phoneKey');
  const keys=db.collection('prospectingPhoneKeys');
  return db.runTransaction(async tx=>{
    const [existing,user]=await tx.getAll(personal,db.collection('users').doc(a.uid));
    if(!activeMember(user.data(),a.agencyId)||a.keyHash)throw denied();
    if(operation==='status')return {expires:existing.get('expires')||0};
    if(!['generate','revoke'].includes(operation))throw denied();
    if(existing.get('hash'))tx.delete(keys.doc(existing.get('hash')));
    if(operation==='revoke'){tx.delete(personal);return {expires:0};}
    const key='imp_phone_'+randomBytes(32).toString('hex'),hash=digest(key),expires=Date.now()+90*86400000;
    tx.set(personal,{hash,expires});
    tx.create(keys.doc(hash),{uid:a.uid,agencyId:a.agencyId,expires});
    return {key,expires};
  });
}
export async function authenticatePhone(db:Firestore,request:Request):Promise<Operator>{
  const header=request.headers.get('authorization')||'';
  if(!/^Bearer imp_phone_[a-f0-9]{64}$/.test(header))throw denied();
  const keyHash=digest(header.slice(7)),key=await db.collection('prospectingPhoneKeys').doc(keyHash).get();
  if(!key.exists||!(key.get('expires')>Date.now()))throw denied();
  const uid=key.get('uid'),agencyId=key.get('agencyId');
  if(!activeMember((await db.collection('users').doc(uid).get()).data(),agencyId))throw denied();
  return {uid,agencyId,keyHash};
}
export async function pendingPhones(db:Firestore,a:Operator,cursor:string){
  let q=workspace(db,a.agencyId).collection('items').where('uid','==',a.uid).orderBy('addedAt','desc');
  if(cursor){
    const ref=await workspace(db,a.agencyId).collection('items').doc(z.string().regex(/^[^/]{1,500}$/).parse(cursor)).get();
    if(!ref.exists||ref.get('uid')!==a.uid)throw denied();
    q=q.startAfter(ref);
  }
  const page=await q.limit(51).get();
  const docs=page.docs.slice(0,50).filter(d=>editable(d.data(),a.uid)&&!d.get('phone')&&!d.get('jobId')&&!d.get('conversationId'));
  const favorites=db.collection('agencies').doc(a.agencyId).collection('ownerListingFavorites');
  const contacts=docs.length?await db.getAll(...docs.map(d=>favorites.doc(d.id)),{fieldMask:['isFavoriteActive','ownerPhone','aiDoNotCall','whatsappAgentId']}):[];
  const listings=docs.length?await db.getAll(...docs.map(d=>db.collection('ownerListings').doc(d.id)),{fieldMask:['ownerType','isCanonical','publicationStatus','source','link','sourceLabel','originSourceLabel','originSourceUrl','sourceUrl']}):[];
  return {items:docs.flatMap((d,i)=>{
    const f=contacts[i],l=listings[i].data();
    if(!l||l.ownerType!=='owner'||!l.isCanonical||l.publicationStatus!=='ready'||l.link!==d.get('link')||!f.get('isFavoriteActive')||f.get('ownerPhone')||f.get('aiDoNotCall')||f.get('whatsappAgentId')&&f.get('whatsappAgentId')!==a.uid)return [];
    return [{id:d.id,title:d.get('title'),addedAt:d.get('addedAt'),portal:originalPortal(l),link:originLink(l,d.data())}];
  }),cursor:page.size>50?page.docs[49].id:null};
}
export async function phoneEndpoint(request:Request,id?:string){
  const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  try{
    const {adminDb:db}=await import('@/firebase/admin');
    const actor=await authenticatePhone(db,request);
    if(id===undefined)return response(await pendingPhones(db,actor,new URL(request.url).searchParams.get('cursor')||''));
    if(!/^[a-zA-Z0-9_.:-]{1,500}$/.test(id))throw denied();
    const raw=await request.text();
    if(raw.length>2048)return response({message:'Cerere prea mare.'},413);
    const result=await savePhone(db,actor,id,JSON.parse(raw));
    return response(result,'confirm' in result?409:200);
  }catch(e){
    if(e instanceof CommunicationError)return response({message:e.message},e.status);
    if(e instanceof z.ZodError||e instanceof SyntaxError)return response({message:'Date invalide.'},400);
    return response({message:'Operația nu a putut fi finalizată.'},500);
  }
}
