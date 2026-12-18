import {listingOrigin} from '@/lib/owner-listings/prospect-origin';
import { favoriteRef, listingRef, testListing, matchesTest } from './isolation';
import { activeDraft } from './drafts';
import { assignAgent,activeMember } from './routing';
import { randomUUID } from 'node:crypto';
import type { Firestore, DocumentData, DocumentReference } from 'firebase-admin/firestore';
import type { Contact, Property } from '@/lib/types';
import { getDeterministicMatchedBuyers } from '@/lib/matching-engine';
import { updateProspect } from '@/lib/owner-listings/update-prospect';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { prospectOwner } from '@/lib/crm/prospect';
import { agencyCollection, nowIso } from '../server';
import { stableId } from '../crypto';
import type { Actor } from '../model';
import { queueMessage } from '../outbound';
import { postedMillis, eligibleListing, phoneClaim, previousContact, templateValues, workspace } from './dispatch';
import { inSchedule, type Settings } from './settings';

export async function candidates(db: Firestore, agencyId: string, s: Settings, now: number) {
  const source=db.collection('ownerListings');
  const [seconds,listings, buyers, portfolio] = await Promise.all([
    source.where('postedAt','>=',Math.floor((now-s.maxAgeHours*3600000)/1000)).where('postedAt','<',1e11).orderBy('postedAt','desc').limit(300).get(),
    db.collection('ownerListings').where('postedAt','>=',now - s.maxAgeHours*3600000).orderBy('postedAt','desc').limit(300).get(),
    agencyCollection(db,agencyId,'contacts').where('contactType','==','Cumparator').get(),
    agencyCollection(db,agencyId,'properties').where('status','==','Activ').select('propertyType').get(),
  ]);
  const contacts = buyers.docs.map(d => ({...d.data(),id:d.id} as Contact));
  const usable = [...seconds.docs,...listings.docs].filter(d => eligibleListing(d.data(),s,now))
    .sort((a,b)=>postedMillis(b.get('postedAt'))-postedMillis(a.get('postedAt'))).slice(0,300);
  const types: Record<string,string> = {apartment:'Apartament',house:'Casa',land:'Teren',commercial:'Spatiu comercial'};
  const ranked = usable.map(doc => {
    const row = doc.data();
    const price = row.searchPrice || row.priceValue || 0;
    const property = { ...row,id:doc.id,price,title:row.title,location:row.location,bathrooms:0,rooms:Number(row.roomsValue || row.rooms) || 0,
      propertyType:types[row.propertyType],transactionType:row.transactionType === 'rent' ? 'Inchiriere':'Vanzare',
      squareFootage:row.areaValue || 0,city:row.scopeCity || '',address:row.location || '',images:[] } as Property;
    const matches = price && row.searchCurrency !== 'RON' ? getDeterministicMatchedBuyers(property,contacts,contacts.length).length : 0;
    const comparable = usable.filter(d => d.id !== doc.id && d.get('location') === row.location &&
      d.get('propertyType') === row.propertyType && d.get('transactionType') === row.transactionType &&
      d.get('roomsValue') === row.roomsValue && d.get('searchCurrency') === row.searchCurrency)
      .map(d => Number(d.get('searchPrice'))).filter(n => n>0).sort((a,b) => a-b);
    const reasons = {
      cereri:matches ? 30:0, recent:now-postedMillis(row.postedAt) < 86400000 ? 25:0, zonă:s.zones ? 15:0,
      preț:price && comparable.length>=3 && price <= comparable[Math.floor(comparable.length/2)] ? 15:0,
      raritate:portfolio.docs.filter(d=>d.get('propertyType')===property.propertyType).length < 3 ? 10:0,
      complet:row.imageUrl && row.description && price ? 5:0,
    };
    return {id:doc.id,propertyType:row.propertyType||'',transactionType:row.transactionType || 'unknown',title:row.title || '',source:row.source,location:row.location || '',image:row.imageUrl || row.image || '',
      link:row.link || '',price:row.price || '',postedAt:postedMillis(row.postedAt),matches,reasons,
      score:Object.values(reasons).reduce((a,b)=>a+b,0)};
  }).sort((a,b)=> b.score-a.score || b.postedAt-a.postedAt || a.id.localeCompare(b.id));
  if (!ranked.length) return [];
  const root = workspace(db,agencyId);
  const agents=[...new Set([s.agentId,...s.routing.map(r=>r.uid)])].filter(Boolean);
  if (!agents.length) return [];
  const [known,favorites,profiles,config]=await Promise.all([
    db.getAll(...ranked.map(row=>root.collection('items').doc(row.id))),
    db.getAll(...ranked.map(row=>agencyCollection(db,agencyId,'ownerListingFavorites').doc(row.id)),
      {fieldMask:['takenByAgentId','collaborationStatus','contactOutcome','contactOutcomeByAgentId','reservedByAgentId','reservedAt','isFavoriteActive','wasRemovedFromFavorites','aiDoNotCall']}),
    db.getAll(...agents.map(uid=>db.collection('users').doc(uid))),root.get(),
  ]);
  const active=new Set(profiles.filter(p=>activeMember(p.data(),agencyId)).map(p=>p.id));
  return ranked.flatMap((row,index)=>{
    const favorite=favorites[index].data() || {};
    if(known[index].exists || favorite.takenByAgentId || favorite.collaborationStatus || favorite.isFavoriteActive===false || favorite.wasRemovedFromFavorites || favorite.aiDoNotCall) return [];
    const choice=assignAgent(s,row.location,now,active,config.get('rotation') || [],prospectOwner(favorite,now));
    return choice ? [{...row,...choice}] : [];
  });
}

export async function collectOne(db: Firestore, actor: Actor, s: Settings, revision: string) {
  const root = workspace(db,actor.agencyId);
  const now = Date.now();
  const candidate = (await candidates(db,actor.agencyId,s,now))[0];
  if (!candidate) {
    await root.update({nextSelection:now+300000});
    return;
  }
  const item = root.collection('items').doc(candidate.id);
  await db.runTransaction(async tx => {
    const [config,existing,source] = await Promise.all([tx.get(root),tx.get(item),tx.get(db.collection('ownerListings').doc(candidate.id))]);
    const times: number[] = (config.get('selectedAt') || []).filter((t:number)=> t>now-3600000);
    if (config.get('whatChimp.mode')==='test' || existing.exists || config.get('settings.paused') || !config.get('settings.collect') || config.get('revision') !== revision || !s.collect || s.paused ||
        times.length >= s.selections || config.get('nextSelection') > now || !eligibleListing(source.data(),s,now)) return;
    const favorite=await tx.get(agencyCollection(db,actor.agencyId,'ownerListingFavorites').doc(item.id));
    const owner=prospectOwner(favorite.data() || {},now);
    const profile=await tx.get(db.collection('users').doc(candidate.uid));
    if(!activeMember(profile.data(),actor.agencyId) || (owner && owner!==candidate.uid) ||
       (source.get('location') || '')!==candidate.location || favorite.get('isFavoriteActive')===false || favorite.get('takenByAgentId') || favorite.get('collaborationStatus') || favorite.get('aiDoNotCall')) return;
    const rotation:string[]=(config.get('rotation') || []).filter((id:string)=>id!==candidate.uid).slice(-40);
    tx.update(root,{rotation:[...rotation,candidate.uid],selectedAt:[...times,now],lastSelection:now,nextSelection:now+3600000/s.selections});
    tx.set(favorite.ref,{ownerListingId:item.id,whatsappProspecting:true,whatsappAgentId:candidate.uid,isFavoriteActive:true},{merge:true});
    tx.create(item,{...candidate,...listingOrigin(source.data()!),addedAt:now,state:'selected',nextCheck:now,requestId:randomUUID()});
  });
}

async function prepare(db: Firestore, actor: Actor, item: DocumentReference, s: Settings, revision: string) {
  const agency = db.collection('agencies').doc(actor.agencyId);
  return db.runTransaction(async tx => {
    const [config, selected, favorite, source] = await Promise.all([tx.get(item.parent.parent!), tx.get(item),
      tx.get(favoriteRef(db,actor.agencyId,item.id)),tx.get(listingRef(db,actor.agencyId,item.id))]);
    if (config.get('settings.paused') || config.get('revision') !== revision || selected.get('paused') || selected.get('excluded') || selected.get('jobId')) return;
    const row = favorite.data();
    const listing = source.data();
    const pilot = testListing(item.id);
    if(pilot || config.get('whatChimp.mode')==='test') {
      if(!listing?.test || !selected.get('test') || !matchesTest(config.get('whatChimp'),item.id,actor.uid,
          '40'+String(row?.ownerPhone||'').slice(1),s.connectionId)) return;
    }
    const now = Date.now();
    const owner = prospectOwner(row || {},now);
    if(selected.get('phoneManual')&&normalizeRomanianPhone(row?.ownerPhone)!==normalizeRomanianPhone(selected.get('phone')))
      throw new Error('Telefonul a fost modificat. Verifică fișa.');
    if (listing && (listing.price || '')!==selected.get('price')) throw new Error('Preț modificat. Reverifică proprietatea.');
    if (!row?.isFavoriteActive || (owner && owner !== actor.uid) || !listing || (!pilot && !eligibleListing(listing,s,now)))
      throw new Error('Anunț retras, expirat sau atribuit altui agent.');
    const phone = normalizeRomanianPhone(row.ownerPhone);
    if (!/^0[237]\d{8}$/.test(phone)) {
      tx.update(item,{state:'phone',reason:row.phoneExtractionMessage || 'Telefon indisponibil',nextCheck:now+180000});
      return;
    }
    const participant = '40'+phone.slice(1);
    const claim = await tx.get(phoneClaim(db,actor.agencyId,participant));
    const stop = claim.get('revoked') || claim.get('refused') || row.aiDoNotCall;
    const reason = stop ? 'Contactare refuzată.' : claim.get('whatsappJobId') ? 'Proprietar deja contactat.' :
      await previousContact(db,tx,actor.agencyId,participant);
    if (reason) {
      tx.update(item,{phone,state:'blocked',reason,consent:false,nextCheck:now+3600000});
      return;
    }
    const connectionId = s.connectionId;
    if (!connectionId) {
      tx.update(item,{phone,state:'connection',reason:'Alege un expeditor WhatsApp.',nextCheck:now+300000});
      return;
    }
    const conversationId = stableId(connectionId,participant);
    const conversations = agency.collection('conversations');
    const consents = agency.collection('communicationConsents');
    const consent = consents.doc(stableId(connectionId,participant,'marketing'));
    const [connection,chat,marketing,global] = await Promise.all([
      tx.get(agency.collection('channelConnections').doc(connectionId)), tx.get(conversations.doc(conversationId)),
      tx.get(consent),tx.get(consents.doc(stableId(connectionId,participant,'all'))),
    ]);
    if (connection.get('status') !== 'connected' || connection.get('channel') !== 'whatsapp') throw new Error('Conexiune indisponibilă.');
    if (chat.exists && (chat.get('humanTakeover') || chat.get('assigneeId') && chat.get('assigneeId') !== actor.uid))
      throw new Error('Conversație preluată de un agent.');
    if (chat.get('ownerListingId') && chat.get('ownerListingId')!==item.id) {
      tx.update(item,{phone,state:'blocked',reason:'Număr asociat altei proprietăți.',nextCheck:now+3600000});
      return;
    }
    const revoked = global.get('status') === 'revoked' || marketing.get('status') === 'revoked';
    const covered = config.get('updatedBy') && s.partners.includes(listing.source) && s.coverage && selected.get('source') === listing.source;
    const manual = marketing.get('status') === 'granted' && (pilot
      ? marketing.get('source')==='whatchimp-test' && marketing.get('testId')===config.get('whatChimp.id')
      : !['partner','whatchimp-test'].includes(marketing.get('source')));
    if (revoked || (!manual && !covered)) {
      tx.update(item,{phone,consent:false,state:'consent',reason:revoked ? 'Acord retras.' : 'Acord neconfirmat.',nextCheck:now+300000});
      return;
    }
    const timestamp = nowIso();
    const receipt = stableId(item.id,participant,listing.source,s.coverage,connectionId);
    const existing = await tx.get(consent.collection('history').doc(receipt));
    if (!manual) {
      const record = {conversationId, connectionId, ownerListingId:item.id, externalParticipantId:participant,
        agencyId:actor.agencyId, purpose:'marketing',status:'granted',source:'partner',portal:listing.source,
        recordedBy:'Agentul 1', configuredBy:config.get('updatedBy'),recordedAt:existing.get('recordedAt') || timestamp,evidence:s.coverage};
      if (!existing.exists) tx.create(existing.ref,record);
      tx.set(consent,record);
      tx.update(favorite.ref,{whatsappAgreement:{receipt,connectionId,phone,source:listing.source,at:record.recordedAt}});
    }
    if (chat.exists) tx.update(chat.ref,{prospectItemId:item.id,ownerListingId:item.id});
    if (!chat.exists) tx.create(chat.ref,{prospectItemId:item.id,id:conversationId,agencyId:actor.agencyId,channel:'whatsapp',connectionId,
      externalParticipantId:participant,phone:participant,name:listing.ownerName || participant,contactId:null,
      propertyIds:[],ownerListingId:item.id,assigneeId:actor.uid,collaboratorIds:[],accessUids:[actor.uid],status:'new',
      lastMessageAt:timestamp,createdAt:timestamp,latestMessage:'',lastInboundAt:null,lastOutboundAt:null,needsReply:false,readBy:{},version:1});
    tx.update(item,{phone,conversationId,consent:true,consentSource:pilot?'Test confirmat':manual ? 'CRM' : listing.source,
      state:'ready',reason:'',nextCheck:now+60000});
    return {conversationId, parameters:templateValues(s,listing), addedAt:selected.get('addedAt'),requestId:selected.get('requestId')};
  });
}

export async function processItem(db: Firestore, actor: Actor, item: DocumentReference, s: Settings, revision: string) {
  const row = (await item.get()).data();
  if (!row || row.paused || row.excluded || row.jobId || row.uid !== actor.uid) return;
  const config=await item.parent.parent!.get();
  if (config.get('revision')!==revision || config.get('settings.paused') ||
      (config.get('whatChimp.mode')==='test' ? config.get('whatChimp.listingId')!==item.id : testListing(item.id))) return;
  if(testListing(item.id) && !row.addedToProspects)return;
  if (!row.addedToProspects) {
    await updateProspect({...actor,adminDb:db},{listingId:item.id,action:'add',automatic:true});
    await item.update({state:'phone',addedToProspects:true});
  }
  const result = await prepare(db,actor,item,s,revision);
  if (!result || !s.send || !inSchedule(s,Date.now())) return;
  if(row.transactionType!=='sale') throw new Error('Fluxul de colaborare este pentru vânzări.');
  if(s.mode!=='off' && !await activeDraft(db,actor)) throw new Error('Încarcă draftul contractului în instrucțiunile Jarvis.');
  if (Date.now()-result.addedAt > s.queueHours*3600000) throw new Error('Invitația necesită reverificare.');
  if (result.parameters.some(value=>!value)) throw new Error('Lipsesc date pentru șablon.');
  await queueMessage(db,actor,result.conversationId,{requestId:result.requestId,prospectingListingId:item.id,
    template:{name:s.template,language:s.language,parameters:result.parameters}},false,{listingId:item.id,revision});
}
