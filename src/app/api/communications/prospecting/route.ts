import {prospectOrigins,missingLinkMessage} from '@/lib/owner-listings/prospect-origin';
import {normalizeRomanianPhone} from '@/lib/owner-listings/phone';
import { NextResponse } from 'next/server';
import {formatAppHostingError} from '@/lib/firebase-app-hosting';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assistantContext, collectionFor } from '@/lib/ai-assistant/access';
import { isDemoAgencyId } from '@/lib/demo/guards';
import { financeOptions, confirmFinance } from '@/lib/communications/prospecting/finance';
import {planScannerReady,scannerConfigured} from '@/lib/communications/prospecting/plan-scanner';
import { viewPlan } from '@/lib/communications/prospecting/rlv';
import { setDraft,draftLink,activeDraft } from '@/lib/communications/prospecting/drafts';
import { uploadMarker,contractMarker } from '@/lib/communications/prospecting/collaboration';
import { CommunicationError, connectionList, nowIso, getConversation } from '@/lib/communications/server';
import { stableId } from '@/lib/communications/crypto';
import { defaults, hourlyLimit, localTime, quota, settingsSchema } from '@/lib/communications/prospecting/settings';
import { workspace } from '@/lib/communications/prospecting/dispatch';
import { candidates } from '@/lib/communications/prospecting/selection';
import { resolveOwner, queueReply } from '@/lib/communications/prospecting/jarvis';
import { activeMember } from '@/lib/communications/prospecting/routing';
import { report } from '@/lib/communications/prospecting/report';
import { pilotAction, pilotChecks } from '@/lib/communications/prospecting/pilot';
import { deliveryAllowed, favoriteRef } from '@/lib/communications/prospecting/isolation';
import {accountOverview,saveAccount} from '@/lib/communications/prospecting/account';
import {discoverBots} from '@/lib/communications/prospecting/discovery';
import {testTemplateName} from '@/lib/communications/prospecting/collaboration';
import {checkSavedAccount,provisionHook,submitTemplate,templateDraft,templateMedia,templateFile} from '@/lib/communications/prospecting/platform-management';
import { connectWhatChimp } from '@/lib/communications/prospecting/whatchimp';

export const runtime = 'nodejs';
const docId = z.string().regex(/^[^/]{1,500}$/);
async function handle(request: Request) {
  const ctx = await assistantContext(request);
  if (isDemoAgencyId(ctx.agencyId)) throw new CommunicationError('Integrarea este indisponibilă în contul demo.',403);
  const {adminDb:db,agencyId,uid} = ctx;
  const admin = ctx.role === 'admin';
  const root = workspace(db,agencyId);
  const personal = root.collection('agents').doc(uid);
  const items = root.collection('items');
  if (request.method === 'GET') {
    const q=new URL(request.url).searchParams;
    if(q.has('templateFile'))return templateFile(db,ctx,q.get('connectionId')||'',q.get('templateFile')||'',q.get('origin')||undefined);
    if(q.has('property')){
      const doc=await items.doc(docId.parse(q.get('property'))).get();
      if(!doc.exists||doc.get('removedFromQueue')||!admin&&doc.get('uid')!==uid)throw new CommunicationError('Proprietate indisponibilă.',403);
      if(doc.get('conversationId'))await getConversation(db,ctx,doc.get('conversationId'));
      const {prospectDetail}=await import('@/lib/owner-listings/prospect-detail');
      return prospectDetail(db,doc.id,doc.data()!);
    }
    const cursor=q.get('cursor');
    const focus = new URL(request.url).searchParams.get('listingId');
    let query = (admin ? items : items.where('uid','==',uid)).orderBy('addedAt','desc');
    if (cursor) {
      const after = await items.doc(docId.parse(cursor)).get();
      if (!after.exists || !admin && after.get('uid')!==uid) throw new CommunicationError('Pagină indisponibilă.');
      query = query.startAfter(after);
    }
    const [config,agent,rows,connections,users] = await Promise.all([
      root.get(),personal.get(),query.limit(51).get(),connectionList(db,agencyId),
      db.collection('users').where('agencyId','==',agencyId).select('name','displayName','role').get(),
    ]);
    const s = settingsSchema.parse(config.get('settings') || {agentId:uid,approvedFee:'2%',uploads:true,vision:true});
    const owner=connections.find(c=>c.id===config.get('whatChimp.connectionId')) as (typeof connections[number]&{configuredBy?:string})|undefined;
    const myTest=config.get('whatChimp.mode')==='test'&&config.get('whatChimp.uid')===uid;
    const manager=admin||myTest||(!config.get('whatChimp.connectionId')?!config.get('whatChimpProfile.uid')||config.get('whatChimpProfile.uid')===uid:owner?.configuredBy===uid);
    const account=await accountOverview(db,ctx,config.data()||{});
    const limit = Math.min(s.hourly,agent.get('limit') || s.hourly);
    const now = Date.now();
    const {used,own,available,next} = quota(config.get('slots') || [],s.hourly,uid,limit,now);
    const page = rows.docs.slice(0,50);
    if(focus&&!cursor&&!page.some(d=>d.id===focus)){
      const match=await items.doc(docId.parse(focus)).get();
      if(match.exists&&(admin||match.get('uid')===uid))page.unshift(match as typeof page[number]);
    }
    const chats = !admin ? page.filter(d=>d.get('conversationId')).map(d=>collectionFor(ctx,'conversations').doc(d.get('conversationId'))) : [];
    const hidden = new Set(chats.length ? (await db.getAll(...chats)).filter(c=>!c.exists || c.get('assigneeId') && c.get('assigneeId')!==uid).map(c=>c.id) : []);
    // The portal resolves the number independently of the dispatch worker, including while locked.
    const visible=page.filter(d=>!hidden.has(d.get('conversationId'))&&!d.get('removedFromQueue'));
    const origins=await prospectOrigins(db,visible);
    const pending=visible.filter(d=>!d.get('directCallAt')&&!d.get('test')&&!d.get('jobId')&&d.get('addedToProspects')&&!d.get('removedFromQueue'));
    const contacts=new Map((pending.length?await db.getAll(...pending.map(d=>collectionFor(ctx,'ownerListingFavorites').doc(d.id)),
      {fieldMask:['ownerPhone','phoneExtractionStatus','phoneExtractionMessage','isFavoriteActive','whatsappAgentId']}):[]).map(d=>[d.id,d]));
    return {admin,manager,account,uid,limit,used,own,available,next,lagSeconds:config.get('lagSeconds')||0,backlog:config.get('backlog')||0,
      deliveryAllowed:(admin||myTest) && await deliveryAllowed(db,agencyId,config.get('whatChimp')),
      liveAllowed:admin && Boolean(config.get('whatChimp.connectionId')) && await deliveryAllowed(db,agencyId,{...config.get('whatChimp'),mode:'live'}),
      whatChimp:manager ? config.get('whatChimp') || null : config.get('whatChimp.mode')==='test'?{mode:'test'}:null,
      testPreview:manager ? config.get('testPreview') || '' : '',
      planScannerReady:await planScannerReady(),scannerConfigured:scannerConfigured(),personalDraft:agent.get('contractDraft') || null,
      agencyDraft:config.get('contractDraft') || null,configured:Boolean(config.get('settings')),
      today:config.get('date')===localTime(now).date ? config.get('count') || 0 : 0,
      settings:admin ? s : {...defaults,agentId:uid,...(manager?{agencyName:s.agencyName,template:s.template,language:s.language,approvedFee:s.approvedFee||'2%',connectionId:s.connectionId,variables:s.variables,vision:s.vision,uploads:s.uploads,inviteReminder:s.inviteReminder,planReminder:s.planReminder,reopenTemplate:s.reopenTemplate}:{}),paused:s.paused,collect:s.collect,send:s.send,mode:s.mode,hourly:s.hourly,daily:s.daily},
      version:config.get('version') || '',lastRun:config.get('lastRun'),nextRun:config.get('nextRun'),error:config.get('error'),
      agents:users.docs.filter(d=>['admin','agent'].includes(d.get('role'))).map(d=>({id:d.id,name:d.get('displayName') || d.get('name') || d.id})),
      connections:connections.filter(c=>(admin || c.provider==='whatchimp')&&c.channel==='whatsapp' && c.status==='connected'),
      items:visible.map(d=>{
        const {finance,financeVersion,...row}=d.data();
        const f=contacts.get(d.id);
        const live=f?.exists&&f.get('isFavoriteActive')&&(!f.get('whatsappAgentId')||f.get('whatsappAgentId')===row.uid);
        const phone=live?normalizeRomanianPhone(f.get('ownerPhone')):'';
        const origin=origins.get(d.id)!;
        const missing=!row.originalLink&&origin.needsOriginalLink&&!phone&&['not_required','missing_link'].includes(f?.get('phoneExtractionStatus'));
        return {...row,...origin,...(row.originalLink?{needsOriginalLink:false}:{}),...(live?{phone,phoneStatus:missing?'missing_link':f.get('phoneExtractionStatus')||'',
          phoneInfo:missing?missingLinkMessage(origin.portalLabel):f.get('phoneExtractionMessage')||'',
          ...(phone&&row.state==='phone'?{state:'selected',reason:''}:missing&&row.state==='phone'?{reason:''}:{})}:{}),id:d.id,...(admin?{finance,financeVersion}:{})};
      }),
      cursor:rows.size>50 ? rows.docs[49].id : null};
  }
  if(request.headers.get('content-type')?.includes('multipart/form-data')) {
    if(Number(request.headers.get('content-length'))>16*1024*1024) throw new CommunicationError('Fișier prea mare.');
    const form=await request.formData();
    const file=form.get('file');
    if(form.get('action')==='templateMedia'&&file&&typeof file!=='string')return templateMedia(db,ctx,String(form.get('connectionId')),file);
    if(!file || typeof file==='string' || form.get('confirmed')!=='true') throw new CommunicationError('Confirmă că documentul este un draft fără date personale.');
    return setDraft(db,ctx,String(form.get('scope')),file);
  }
  const body = await request.json();
  const action = z.string().parse(body.action);
  if(action==='phoneKey'){
    const {phoneKey}=await import('@/lib/owner-listings/phone-api');
    return phoneKey(db,ctx,z.enum(['generate','revoke','status']).parse(body.operation));
  }
  if(action==='imoradar'){
    const {imoradarAccount,desktopKey}=await import('@/lib/owner-listings/imoradar-connection');
    if(body.operation==='desktop')return desktopKey(db,ctx,body.phones===true);
    try{return await imoradarAccount(db,ctx,z.enum(['start','status','confirm','retry','disconnect']).parse(body.operation));}catch(e){
      if(e instanceof CommunicationError||e instanceof z.ZodError)throw e;
      const code=Number((e as {status?:number}).status);
      throw new CommunicationError(code===402?'Minutele Browserbase sunt epuizate. Folosește conectarea locală din Desktop 0.1.15 sau introdu linkul în fișă.':'Conectarea cloud nu a reușit. Redeschide sesiunea sau folosește profilul local.',code===402?402:503);
    }
  }
  if(action==='discover')return {bots:await discoverBots(body.token)};
  if(action==='account')return saveAccount(db,ctx,body);
  if(action==='save' && body.settings?.template===testTemplateName)throw new CommunicationError('Șablonul demonstrativ este rezervat testelor.');
  if(action==='pause'&&!admin){
    const c=await root.get();
    if(c.get('whatChimp.mode')!=='test'||c.get('whatChimp.uid')!==uid||!body.testId||body.testId!==c.get('whatChimp.id'))
      throw new CommunicationError('Poți controla doar testul tău.',403);
  }
  if (['save','simulate','analyze','report','finance','financeOptions'].includes(action) && !admin)
    throw new CommunicationError('Drepturi de administrator necesare.',403);
  if(action==='removeDraft')return setDraft(db,ctx,z.enum(['personal','agency']).parse(body.scope),null);
  if(action==='previewDraft'){
    const document=await activeDraft(db,ctx);
    if(!document)throw new CommunicationError('Nu există un draft activ.');
    return {url:await draftLink(agencyId,document.id)};
  }
  if(['checkTest','prepareTest','closeTest','allowLive'].includes(action))return pilotAction(db,ctx,body);
  if(action==='pause' && body.paused===false){
    const config=await root.get();
    const gate=config.get('whatChimp');
    if(gate?.mode==='test'){
      if(uid!==gate.uid || body.testId!==gate.id || body.version!==config.get('version'))
        throw new CommunicationError('Confirmă explicit pornirea testului pentru numărul configurat.',409);
      const checks=await pilotChecks(db,ctx,settingsSchema.parse(config.get('settings')),gate.phone);
      if(!checks.ready || checks.preview!==config.get('testPreview'))
        throw new CommunicationError('Condițiile de trimitere s-au schimbat. Reverifică testul.',409);
    }
  }
  if (action==='report') return report(db,agencyId,body);
  if(['listTemplates','saveTemplateDraft','deleteTemplateDraft'].includes(action))return templateDraft(db,ctx,body);
  if(action==='submitTemplate'||action==='previewTemplate')return submitTemplate(db,ctx,body);
  if(action==='checkSavedAccount')return checkSavedAccount(db,ctx,String(body.connectionId));
  if(action==='provisionHook')return provisionHook(db,ctx,String(body.connectionId));
  if(action==='connect'){
    const result=await connectWhatChimp(db,ctx,body);
    if(!result.modern)return result;
    try{await provisionHook(db,ctx,result.id);return {...result,hookReady:true};}
    catch{return {...result,hookReady:false};}
  }
  if (action==='simulate') return {rows:(await candidates(db,agencyId,settingsSchema.parse(body.settings),Date.now())).slice(0,10)};
  if(action==='analyze') {
    const text=z.string().trim().min(1).max(2000).parse(body.text);
    const previous=z.string().max(2000).default('').parse(body.previous);
    const settings=settingsSchema.parse(body.settings);
    const stage=z.enum(['invite','address','conditions','plan']).default('invite').parse(body.stage);
    const contract=stage==='conditions'||stage==='plan';
    const {action:sample,summary,ai,costUSD}=await resolveOwner(ctx,settings,text,{previous,decision:stage==='invite'?'pending':'collaborates',
      sent:contract,termsAccepted:stage==='plan',feeAtProposal:settings.approvedFee,
      address:contract?{city:'brașov',street:'strada exemplu',number:'1',unit:'2'}:undefined,
      propertyTitle:String(body.property||''),apartment:/apartament|garsonier|studio/i.test(String(body.property)),attachment:Boolean(body.attachment)},['Agenție: '+previous,'Proprietar: '+text],
      'Simulare · '+z.string().max(200).default('').parse(body.property));
    return {...sample,summary,ai,costUSD,reply:sample.reply.replace(contractMarker,'[link PDF de test]').replace(uploadMarker,'[încărcare de test]'),approved:!sample.transfer && Boolean(sample.reply)};
  }
  if ((action==='save' && body.settings?.uploads || action==='pause' && body.paused===false && (await root.get()).get('settings.uploads')) && !await planScannerReady())
    throw new CommunicationError('ClamAV nu răspunde pe server. Verifică serviciul sau dezactivează încărcarea privată a releveelor.',503);
  if (['save','pause','limit'].includes(action)) {
    await db.runTransaction(async tx=>{
      const config = await tx.get(root);
      const current = config.get('settings') || defaults;
      const member = await tx.get(db.collection('users').doc(uid));
      if (member.get('role')!==ctx.role || member.get('agencyId')!==agencyId) throw new CommunicationError('Acces revocat.',403);
      if (action==='limit') {
        const limit = hourlyLimit.max(current.hourly).parse(body.limit);
        tx.set(personal,{limit,updatedAt:nowIso()},{merge:true});
        return;
      }
      const gate=config.get('whatChimp');
      if(action==='pause' && !admin && (gate?.mode!=='test'||gate.uid!==uid||gate.id!==body.testId))throw new CommunicationError('Acces revocat.',403);
      if(gate?.mode==='test' && action==='save')throw new CommunicationError('Închide testul înainte să modifici setările.',409);
      if (action==='pause' && !config.get('settings')) throw new CommunicationError('Salvează mai întâi configurația.');
      if ((action==='save' || body.paused===false) && body.version!==(config.get('version') || ''))
        throw new CommunicationError('Setările s-au schimbat. Reîncarcă pagina.',409);
      const s = settingsSchema.parse(action==='pause' ? {...current,paused:z.boolean().parse(body.paused)} : {...body.settings,paused:current.paused});
      if (action==='save' || !s.paused) {
        const team=[...new Set([docId.parse(s.agentId),...s.routing.map(r=>r.uid)])];
        const members=await tx.getAll(...team.map(id=>db.collection('users').doc(id)));
        if(members.some(p=>!activeMember(p.data(),agencyId))) throw new CommunicationError('Alege responsabili activi din agenție.');
      }
      if (s.connectionId && !s.paused) {
        const connection = await tx.get(collectionFor(ctx,'channelConnections').doc(s.connectionId));
        if (connection.get('provider')==='whatchimp' && !await deliveryAllowed(db,agencyId,gate,tx))
          throw new CommunicationError('Expedierile WhatChimp sunt blocate pe server. Poți verifica configurația fără expediere.',403);
        if (connection.get('provider')==='whatchimp' && (gate?.connectionId!==s.connectionId ||
            (gate?.mode!=='live' && (gate?.mode!=='test' || body.testId!==gate.id || uid!==gate.uid))))
          throw new CommunicationError('Pregătește testul izolat sau confirmă separat activarea în producție.',409);
        if (connection.get('channel')!=='whatsapp' || connection.get('status')!=='connected')
          throw new CommunicationError('Conectează mai întâi numărul WhatsApp.');
      }
      const version = randomUUID();
      const revision = action==='pause' && config.get('revision') ? config.get('revision') : stableId(JSON.stringify({...s,routing:null,agentId:null,paused:null,hourly:null,daily:null,start:null,end:null,days:null,selections:null,collect:null}));
      const record = {settings:s,revision,version,updatedBy:uid,updatedAt:nowIso()};
      tx.set(root,{...record,nextRun:Date.now()},{merge:true});
      tx.create(root.collection('versions').doc(version),record);
    });
    return {saved:true};
  }
  const item = items.doc(docId.parse(body.id));
  const snapshot = await item.get();
  if (!snapshot.exists || !admin && snapshot.get('uid')!==uid) throw new CommunicationError('Prospect indisponibil.',403);
  if (snapshot.get('conversationId')) await getConversation(db,ctx,snapshot.get('conversationId'));
  if(snapshot.get('directCallAt')&&!snapshot.get('acceptedAt')&&['suspend','resume','approve','check'].includes(action))throw new CommunicationError('Apelul direct nu permite automatizare WhatsApp.',409);
  if(action==='manualPhone'){
    const {savePhone}=await import('@/lib/owner-listings/manual-phone');
    return savePhone(db,ctx,item.id,body);
  }
  if(action==='phoneHistory'){
    if(snapshot.get('uid')!==uid&&!admin)throw new CommunicationError('Acces refuzat.',403);
    const {masked}=await import('@/lib/owner-listings/manual-phone');
    const changes=await item.collection('phoneHistory').orderBy('at','desc').limit(30).get();
    return {changes:changes.docs.map(d=>({...d.data(),before:masked(d.get('before')),after:masked(d.get('after'))}))};
  }
  if(action==='localPhone'){
    const {localPhone}=await import('@/lib/owner-listings/local-phone');
    return localPhone(db,ctx,item.id,body);
  }
  if(action==='originalLink'){
    const {attachOriginal}=await import('@/lib/owner-listings/imoradar-connection');
    return attachOriginal(db,ctx,item.id,z.string().trim().max(2500).parse(body.link),z.enum(['manual','desktop','local']).parse(body.mode));
  }
  if(action==='viewPlan')return viewPlan(item,agencyId,z.string().regex(/^[a-f0-9]{64}$/).parse(body.planId));
  if(snapshot.get('test') && ['financeOptions','finance'].includes(action))throw new CommunicationError('Testele nu intră în evidența financiară.');
  if(action==='financeOptions') return financeOptions(db,ctx,snapshot.data()!);
  if(action==='finance') {
    await confirmFinance(db,ctx,item,body);
    return {saved:true};
  }
  if (action==='approve') {
    if (snapshot.get('uid')!==uid) throw new CommunicationError('Doar responsabilul poate aproba propunerea.',403);
    return queueReply(db,ctx,item,z.string().trim().min(1).max(1200).parse(body.text),true,docId.parse(body.replyId));
  }
  await db.runTransaction(async tx=>{
    const row = await tx.get(item);
    if (!row.exists || row.get('uid')!==snapshot.get('uid') || row.get('conversationId')!==snapshot.get('conversationId'))
      throw new CommunicationError('Prospect modificat. Reîncarcă pagina.',409);
    const chat = row.get('conversationId') ? await tx.get(collectionFor(ctx,'conversations').doc(row.get('conversationId'))) : null;
    if (chat && !admin && chat.get('assigneeId') && chat.get('assigneeId')!==uid) throw new CommunicationError('Acces revocat.',403);
    const update = {updatedAt:nowIso(),updatedBy:uid,nextCheck:Date.now()};
    if(action==='rlv') {
      const rlv=z.enum(['complete','partial','unavailable','requested']).parse(body.rlv);
      if(!row.get('addressComplete')||!row.get('termsAcceptedAt')||!row.get('contractSentAt') || row.get('decision')!=='collaborates') throw new CommunicationError('Adresa și acordul pentru condiții trebuie confirmate.');
      const reference=z.string().trim().max(200).default('').parse(body.reference);
      if((rlv==='complete'||rlv==='partial') && !row.get('planIds')?.length && reference.length<5)
        throw new CommunicationError('Adaugă referința fișierului verificat în afara ImoDeus.');
      if(row.get('pendingDocument'))throw new CommunicationError('Așteaptă verificarea fișierului primit.',409);
      tx.update(item,{...update,rlv,rlvAt:nowIso(),rlvVerifiedBy:uid,rlvReference:reference,
        documentVersion:(row.get('documentVersion')||0)+1,documentNotice:null,followAt:null,followRequest:null,
        promisedFor:null,missing:'',blocked:''});
      tx.update(favoriteRef(db,agencyId,item.id),{whatsappRlv:rlv});
    } else if (action==='takeover' || action==='resume') {
      if (!chat?.exists || row.get('closed')) throw new CommunicationError('Conversație indisponibilă.');
      const human = action==='takeover';
      tx.update(chat.ref,{humanTakeover:human,version:chat.get('version')+1});
      tx.update(item,{...update,human,draft:'',replyState:'review',autoReady:false,replyId:null,blocked:'',followAt:null,failures:0});
    } else if (action==='suspend') {
      const manualResume=row.get('phoneManual')&&row.get('paused')&&row.get('human')&&!row.get('conversationId')&&!row.get('jobId')&&!row.get('acceptedAt')&&!row.get('directCallAt')&&row.get('phone')&&(!row.get('decision')||row.get('decision')==='pending');
      tx.update(item,{...update,paused:!row.get('paused'),...(manualResume?{human:false}:{})});
    }
    else if (action==='exclude') tx.update(item,{...update,excluded:true,paused:true});
    else if (action==='check') tx.update(item,{...update,nextSync:0,nextReceipt:0,blocked:'',failures:0});
    else throw new CommunicationError('Acțiune necunoscută.');
    tx.create(item.collection('events').doc(),{action,uid,at:nowIso(),...(action==='rlv'?{rlv:body.rlv,reference:body.reference||'',plans:row.get('planIds')||[]}:{})});
  });
  return {saved:true};
}
async function endpoint(request:Request) {
  try {const value=await handle(request);return value instanceof Response?value:NextResponse.json(value,{headers:{'Cache-Control':'no-store'}});}
  catch (error) {
    if (error instanceof CommunicationError) return NextResponse.json({message:error.message},{status:error.status});
    if (error instanceof z.ZodError) return NextResponse.json({message:error.issues[0]?.message || 'Date incorecte.'},{status:400});
    const {status}=formatAppHostingError(error);
    if(status===401 || status===403)
      return NextResponse.json({message:status===401?'Autentificare necesară.':'Acces refuzat.'},{status,headers:{'Cache-Control':'no-store'}});
    return NextResponse.json({message:'Operația nu a reușit. Verifică autentificarea, conexiunea și configurația.'},{status:500});
  }
}
export {endpoint as GET,endpoint as POST};
