import {createHash,randomUUID} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {z} from 'zod';
import {activeMember} from '@/lib/communications/prospecting/routing';
import {CommunicationError} from '@/lib/communications/server';
import {phoneListingUrl,originalPortal} from './prospect-origin';
import {checkedDestination,contactAllowed,eligible} from './imoradar-connection';

const notes={
  login:'Conectează contul pe portal, apoi reia verificarea.',
  challenge:'Portalul cere o verificare manuală. Deschide anunțul în profilul local.',
  attention:'Portalul cere o alegere în fereastra locală. Verifică anunțul.',
  missing:'Portalul nu a afișat un număr de telefon în pagina anunțului.',
  unavailable:'Anunțul nu mai este disponibil.',
  ambiguous:'Sunt afișate mai multe numere. Verifică manual proprietarul.',
  mismatch:'Pagina deschisă nu corespunde anunțului. Verifică linkul direct.',
  busy:'Închide fereastra portalului pentru a relua verificarea.',
  temporary:'Portalul nu răspunde. Reîncearcă preluarea.',
  available:'Telefon preluat local din anunț.',
};
const schema=z.discriminatedUnion('operation',[
  z.object({operation:z.literal('claim'),retry:z.boolean().optional()}),
  z.object({operation:z.literal('finish'),ticket:z.string().uuid(),status:z.enum(['available','login','challenge','attention','missing','unavailable','ambiguous','mismatch','busy','temporary']),phone:z.string().regex(/^0[237]\d{8}$/).optional()}),
  z.object({operation:z.literal('review'),reason:z.enum(['conflict','redirect','missing'])})
]);
const reject=()=>new CommunicationError('Oferta s-a modificat sau nu mai este eligibilă pentru preluare.',409);
export async function localPhone(db:Firestore,a:{uid:string;agencyId:string},id:string,input:unknown){
  const cmd=schema.parse(input);
  const item=db.collection('whatsappProspecting').doc(a.agencyId).collection('items').doc(id);
  const fav=db.collection('agencies').doc(a.agencyId).collection('ownerListingFavorites').doc(id);
  const lease=item.collection('private').doc('localPhone');
  const hash=createHash('sha256').update(a.agencyId+':'+id).digest('hex');
  return db.runTransaction(async tx=>{
    const [row,f,l,user,lock]=await tx.getAll(item,fav,db.collection('ownerListings').doc(id),db.collection('users').doc(a.uid),lease);
    const r=row.data(),listing=l.data();
    if(!r||!listing||!activeMember(user.data(),a.agencyId)||!eligible(r,a.uid,true)||!contactAllowed(f.data(),a.uid)||
      listing.publicationStatus!=='ready'||listing.ownerType!=='owner'||!listing.isCanonical||r.link!==listing.link||r.source!==listing.source||r.conversationId)throw reject();
    const provider=originalPortal(listing).toLowerCase().replace(/\.ro$/,'');
    if(provider==='publi24'&&cmd.operation!=='review')throw reject();
    if(provider!=='olx'&&provider!=='publi24'&&provider!=='anuntul')throw reject();
    const url=checkedDestination(r.originalLink||phoneListingUrl(listing,provider),provider);
    const now=Date.now(),stamp=new Date(now).toISOString();
    if(cmd.operation==='review'){
      if(url||r.source!=='imoradar24')throw reject();
      const reason=cmd.reason==='conflict'?'Imoradar24 indică alt portal. Verifică anunțul înainte să adaugi linkul corect.':
        cmd.reason==='redirect'?'Portalul nu a confirmat destinația. Verifică linkul în fișă.':'Imoradar24 nu oferă un link direct pentru această sursă. Adaugă-l în fișă.';
      tx.update(fav,{phoneExtractionStatus:'source_review',phoneExtractionMessage:reason});
      return {review:true};
    }
    if(!url)throw reject();
    const queued=provider==='anuntul'?null:await tx.get(db.collection(provider==='olx'?'ownerListingOlxPhoneQueue':'ownerListingEnrichmentQueue').doc(provider==='olx'?hash:'prospecting_'+hash+'_phone'));
    if(queued?.exists&&(queued.get('listingId')!==id||queued.get('agencyId')!==a.agencyId||queued.get('status')==='processing'&&Date.parse(queued.get('lockedAt'))>now-900000))throw reject();
    if(cmd.operation==='claim'){
      if(lock.get('until')>now||lock.get('next')>now&&!cmd.retry||lock.get('at')>now-5000)return {skip:true};
      const ticket=randomUUID();
      tx.set(lease,{ticket,url,uid:a.uid,until:now+65000,at:now,requestId:r.requestId||''});
      if(queued?.exists)tx.update(queued.ref,{status:'cancelled',updatedAt:stamp,error:'Preluare locală în Desktop.'});
      tx.update(fav,{phoneExtractionStatus:'local_processing',phoneExtractionMessage:'Se verifică telefonul în ImoDeus Desktop.',phoneExtractionLastAttemptAt:stamp,phoneExtractionNextAttemptAt:null});
      return {ticket,provider,url};
    }
    if(!lock.exists||lock.get('ticket')!==cmd.ticket||lock.get('url')!==url||lock.get('uid')!==a.uid||lock.get('until')<now||
       lock.get('requestId')!==(r.requestId||'')||(cmd.status==='available')!==!!cmd.phone)throw reject();
    const next=now+(['temporary','busy'].includes(cmd.status)?300000:86400000);
    tx.set(lease,{at:now,next,until:0});
    const note=notes[cmd.status];
    tx.update(fav,{phoneExtractionStatus:cmd.phone?'available':'local_'+cmd.status,phoneExtractionMessage:note,
      phoneExtractionError:cmd.phone?null:note,phoneExtractionLastAttemptAt:stamp,updatedAt:stamp,
      ...(cmd.phone?{ownerPhone:cmd.phone,phoneResolvedAt:stamp,phoneResolvedBy:provider+'-desktop',phoneExtractionCompletedAt:stamp}:{})});
    if(cmd.phone)tx.update(item,{phone:cmd.phone,reason:'',...(r.state==='phone'?{state:'selected'}:{})});
    return {saved:!!cmd.phone};
  });
}
