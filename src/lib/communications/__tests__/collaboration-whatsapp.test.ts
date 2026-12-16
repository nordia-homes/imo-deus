import './owner-provider-fixture';
import { Firestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { afterAll,describe,expect,it,vi } from 'vitest';
import { addressQuestion,goodbye,termsQuestion,clearQuestion,conversationStep,invitation,proposal,question,terms,signing,requestRLV } from '../prospecting/collaboration';
import { whatChimpContent } from '../prospecting/sync';
import { activeDraft,setDraft } from '../prospecting/drafts';
import { reviewReply } from '../prospecting/jarvis';
import { settingsSchema } from '../prospecting/settings';
import { workspace } from '../prospecting/dispatch';
import { seal,stableId } from '../crypto';
import { drainOutbound } from '../outbound';
import { ingestMessage } from '../server';
import type { Connection } from '../model';

vi.mock('@/lib/firebase-app-hosting',()=>({requireAgencyUserFromBearerToken:vi.fn()}));
const storage=vi.hoisted(()=>({save:vi.fn(),exists:vi.fn(async()=>[true]),getSignedUrl:vi.fn(async()=>['https://storage.example/draft.pdf?temporary=1'])}));
vi.mock('@/firebase/admin',()=>({adminStorage:{bucket:()=>({file:()=>storage})}}));

it('separates collaboration from availability and explains all conditions before asking for the RLV',()=>{
  expect(clearQuestion(invitation)).toBe(true);
  for(const answer of ['Da','Accept colaborarea','Da, sunt de acord să colaborăm.','Da, colaborez','De acord!']) {
    expect(conversationStep(answer,{previous:invitation})).toMatchObject({decision:'collaborates',reply:expect.stringContaining(addressQuestion)});
  }
  expect(proposal).toContain(terms);
  expect(proposal).toContain(signing);
  expect(proposal).not.toContain(requestRLV);
  expect(proposal).toContain(termsQuestion);
  expect(proposal).toContain('anexa contractului');
  expect(proposal).toContain('cu care am fost la vizionarea');
  expect(proposal).toContain('numai la vânzarea finală');
  for(const previous of ['Mai este disponibil?','Doriți detalii despre colaborare?','Sunteți de acord să vă trimitem o prezentare despre colaborare?','Mai este valabil anunțul și doriți să colaborăm?','Acceptați colaborarea? Vă putem suna?']) {
    expect(conversationStep('Da',{previous})).toMatchObject({intent:'în clarificare'});
    expect(conversationStep('Da',{previous})?.reply).toContain(question);
  }
  expect(conversationStep('Da, dacă aveți cumpărător',{previous:invitation})?.decision).toBeUndefined();
  expect(conversationStep('Nu doresc colaborare exclusivă',{previous:invitation})).toMatchObject({intent:'exclusivitate'});
  expect(conversationStep('Da',{previous:signing+' '+question})).toMatchObject({decision:'collaborates'});
  expect(conversationStep('Nu vreau exclusivitate',{previous:invitation})?.reply).toContain(terms);
  expect(conversationStep('Nu',{previous:invitation})).toMatchObject({decision:'does_not_collaborate',closed:true,reply:goodbye});
  expect(conversationStep('STOP',{previous:invitation})).toMatchObject({closed:true,reply:''});
  expect(conversationStep('Putem joi la 16?',{previous:invitation})?.reply).toContain(signing);
  expect(conversationStep('Nu',{previous:requestRLV,decision:'collaborates',sent:true,termsAccepted:true})).toMatchObject({rlv:'unavailable'});
  expect(conversationStep('Da',{previous:proposal,decision:'collaborates',sent:true})?.contract).toBeUndefined();
  expect(conversationStep('',{previous:proposal,decision:'collaborates',sent:true,attachment:true})).toMatchObject({rlv:'review'});
  expect(whatChimpContent('{"document":{"filename":"releveu.pdf","url":"https://untrusted.invalid"}}')).toEqual({text:'',attachments:[{name:'releveu.pdf',type:'document'}]});
  expect(whatChimpContent({interactive:{button_reply:{title:'Da, colaborez'}}}).text).toBe('Da, colaborez');
});

it('only quotes a validated agency fee and keeps the decision pending',()=>{
  const text='Ce procent solicitați?';
  expect(conversationStep(text,{previous:invitation})).toMatchObject({transfer:true});
  for(const approvedFee of ['2%','1,5% + TVA','1500 EUR TVA inclus','2000 RON']) {
    const settings=settingsSchema.parse({approvedFee});
    const result=conversationStep(text,{previous:invitation,approvedFee:settings.approvedFee});
    expect(result?.reply).toContain(approvedFee);
    expect(result?.reply).toContain(terms);
    expect(result?.decision).toBeUndefined();
    expect(result?.transfer).toBeUndefined();
    expect(clearQuestion(result!.reply)).toBe(true);
  }
  for(const approvedFee of ['101%','0%','gratis','3% cu exclusivitate']) expect(settingsSchema.safeParse({approvedFee}).success).toBe(false);
});

it('quotes the agency rate with the draft and leaves unknown tax and discounts to the agent',()=>{
  const ctx={previous:invitation,approvedFee:'2%'};
  for(const text of ['Ce comision aveți?', 'Comision?', 'Da, colaborez. Cât este comisionul?']){
    const reply=conversationStep(text,ctx)!.reply;
    expect(reply.match(/2%/g)).toHaveLength(1);
    expect(reply).toContain(terms);
    expect(reply).not.toContain('TVA');
  }
  for(const text of ['Include TVA?', 'Comisionul este negociabil?', 'Accept doar cu 1%'])
    expect(conversationStep(text,ctx)).toMatchObject({transfer:true,reply:''});
  expect(conversationStep('Da',{previous:invitation})?.reply).toContain(addressQuestion);
});

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('full post-acceptance flow',()=>{
  const db=new Firestore({projectId:'demo-what-collaboration'});
  afterAll(async()=>{await db.terminate();});
  it('uses the personal PDF, sends only once, persists the decision across an incoming plan and creates no meetings',async()=>{
    const agencyId=randomUUID(),uid=randomUUID(),listingId=randomUUID(),connectionId=randomUUID();
    const actor={agencyId,uid,role:'agent'};
    const root=workspace(db,agencyId),agency=db.collection('agencies').doc(agencyId);
    const item=root.collection('items').doc(listingId);
    const number='40723456789',conversationId=stableId(connectionId,number);
    const chat=agency.collection('conversations').doc(conversationId);
    const favorite=agency.collection('ownerListingFavorites').doc(listingId);
    const active={status:'active' as const,reason:'test'};
    const connection:Connection={provider:'whatchimp',agencyId,id:connectionId,externalId:'123',channel:'whatsapp',status:'connected',
      name:'Pilot',currency:'EUR',updatedAt:new Date().toISOString(),capabilities:{send:active,templates:active}};
    const settings=settingsSchema.parse({agentId:uid,paused:false,mode:'automatic',connectionId,approvedFee:'2%'});
    const slots=Array.from({length:10},(_,i)=>({uid,jobId:String(i),at:Date.now()-i*360000}));
    const stamp=(ago:number)=>new Date(Date.now()-ago).toISOString();
    const messages:string[]=[];
    const fake=vi.fn(async(url:string,options:RequestInit)=>{
      if(url==='https://scanner.example/check')return Response.json({safe:true});
      if(!url.endsWith('/whatsapp/send'))throw new Error('unexpected network request');
      messages.push(String((options.body as URLSearchParams).get('message')));
      return Response.json({status:1,wa_message_id:'wamid.'+messages.length});
    });
    vi.stubEnv('COMMUNICATIONS_SCAN_URL','https://scanner.example/check');
    vi.stubEnv('META_TOKEN_ENCRYPTION_KEY','test-only-key');
    vi.stubGlobal('fetch',fake);
    try {
      await db.collection('users').doc(uid).set({agencyId,role:'agent'});
      await db.collection('whatChimpOperations').doc(agencyId).set({mode:'live',connectionId});
      await root.set({whatChimp:{mode:'live',id:'live',connectionId},settings,slots,revision:'r',contractDraft:{id:randomUUID()}});
      await root.collection('agents').doc(uid).set({limit:2});
      await expect(setDraft(db,actor,'agency',null)).rejects.toThrow('refuzat');
      await expect(setDraft(db,actor,'personal',new File(['invalid'],'bad.pdf'))).rejects.toThrow('PDF');
      await setDraft(db,actor,'personal',new File(['%PDF-1.6\n%%EOF'],'draft.pdf'));
      expect((await activeDraft(db,actor))?.name).toBe('draft.pdf');
      expect((await root.collection('agents').doc(uid).get()).get('limit')).toBe(2);
      await agency.collection('channelConnections').doc(connectionId).set(connection);
      await db.collection('communicationSecrets').doc(connectionId).set({agencyId,token:seal('test-only')});
      await db.collection('whatChimpRates').doc(randomUUID()).set({category:'service',prefix:'40',currency:'EUR',validFrom:'2020-01-01',validUntil:'2100-01-01',amountMicros:0});
      await favorite.set({ownerPhone:'0723456789',isFavoriteActive:true,reservedByAgentId:uid});
      await chat.set({id:conversationId,agencyId,channel:'whatsapp',connectionId,externalParticipantId:number,ownerListingId:listingId,
        name:'Owner',createdAt:stamp(400000),lastMessageAt:stamp(300000),lastOutboundAt:stamp(300000),assigneeId:uid,
        collaboratorIds:[],contactId:null,propertyIds:[],readBy:{},status:'waiting',version:1,prospectItemId:listingId});
      await chat.collection('messages').doc('invitation').set({direction:'sent',text:invitation,status:'accepted',externalId:'initial',createdAt:stamp(300000)});
      await item.set({uid,phone:'0723456789',title:'Apartament',conversationId,acceptedAt:stamp(300000),externalId:'initial'});
      const inbound=async(text:string,id:string,attachments:{name:string;type:string}[]=[])=>{
        await ingestMessage(db,connection,{channel:'whatsapp',participantId:number,accountId:'123',externalId:id,text,
          createdAt:stamp(60000),direction:'received',attachments});
      };
      await inbound('Da','yes');
      const process=async()=>reviewReply(db,actor,item,(await item.get()).data()!,settings,'r');
      await process();
      expect((await favorite.get()).get('collaborationStatus')).toBe('collaborates');
      expect((await item.get()).get('contractSentAt')).toBeUndefined();
      const rewind=async()=>{
        const job=(await item.get()).get('replyJob');
        await chat.collection('messages').doc(job).update({createdAt:stamp(120000)});
        await chat.update({lastOutboundAt:stamp(120000),lastMessageAt:stamp(120000)});
      };
      await drainOutbound(db);
      expect(messages[0]).toContain(addressQuestion);
      await rewind();
      await chat.collection('messages').where('externalId','==','yes').get().then(r=>r.docs[0].ref.update({createdAt:stamp(150000)}));
      await inbound('Brașov, Strada Florilor nr. 7, ap. 3','address');
      await process();
      expect((await item.get()).get('addressComplete')).toBe(true);
      const queued=(await item.get()).get('contractJob');
      const pending=db.collection('communicationOutboundJobs').doc(queued);
      await pending.update({status:'unknown'});
      const original=(await item.get()).data()!;
      await item.update({replyId:'previous-reply',replyState:'review'});
      await process();
      expect((await item.get()).data()).toMatchObject({human:true,decision:'collaborates',contractPending:false,contractJob:queued});
      expect((await db.collection('communicationOutboundJobs').where('agencyId','==',agencyId).get()).size).toBe(2);
      await item.set(original);
      await pending.update({status:'queued'});
      await drainOutbound(db);
      expect(messages[1]).toEqual(proposal.replace('[DRAFT_PDF]','\n[DRAFT_PDF]').replace(terms,'Comisionul agenției este de 2%. '+terms).replace('[DRAFT_PDF]','https://storage.example/draft.pdf?temporary=1'));
      expect((await item.get()).data()).toMatchObject({decision:'collaborates',contractStatus:'accepted'});
      expect((await root.get()).get('slots')).toEqual(slots);
      await process();await drainOutbound(db);
      expect(messages.length).toBe(2);
      expect((await item.get()).get('rlv')).toBeUndefined();
      await rewind();
      await chat.collection('messages').where('externalId','==','address').get().then(r=>r.docs[0].ref.update({createdAt:stamp(140000)}));
      await inbound('Da','terms');await process();await drainOutbound(db);
      expect(messages[2]).toContain(requestRLV);
      expect((await item.get()).get('rlv')).toBe('requested');
      await chat.collection('messages').where('externalId','==','terms').get().then(r=>r.docs[0].ref.update({createdAt:stamp(90000)}));
      const job=(await item.get()).get('replyJob');
      await chat.collection('messages').doc(job).update({createdAt:stamp(120000)});
      await chat.update({lastOutboundAt:stamp(120000),lastMessageAt:stamp(120000)});
      await inbound('Atașez planul','plan',[{type:'document',name:'plan.pdf'}]);
      await process();
      expect((await item.get()).data()).toMatchObject({decision:'collaborates',rlv:'review',contractPending:false});
      expect((await agency.collection('tasks').get()).empty).toBe(true);
      expect((await agency.collection('viewings').get()).empty).toBe(true);
    } finally {vi.unstubAllEnvs();vi.unstubAllGlobals();}
  },60000);
});
