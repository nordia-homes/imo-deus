import {describe,it,expect,vi,afterEach} from 'vitest';
import {resolveOwner} from '../prospecting/owner-dialogue';
import {OwnerClient,ownerModels,ownerCost,type OwnerRequest} from '../prospecting/owner-client';
import {defaults} from '../prospecting/settings';
import {asksCollaboration,question,contractText,termsQuestion,type Context} from '../prospecting/collaboration';
const actor={agencyId:'demo',uid:'agent'},s={...defaults,approvedFee:'2%',agencyName:'Nordia Homes',uploads:true};
const usage={inputTokens:100,outputTokens:20,cacheWriteTokens:0,cachedTokens:0};
function run(text:string,answer:string,ctx:Context={previous:question},verdict='OK',intent='acceptă'){
 const respond=vi.fn(async({task}:OwnerRequest)=>({status:'completed',calls:[],usage,text:task==='review'?verdict:JSON.stringify({intent,reply:answer,quote:text,summary:'Citat real'})}));
 const result=Promise.resolve().then(()=>resolveOwner(actor,s,text,ctx,['Agenție: '+ctx.previous,'Proprietar: '+text],'',{respond}));
 return {result,respond};
}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe('WhatChimp Sol + Terra',()=>{
 it('generates even for a familiar response and checks the actual assembled message',async()=>{
   const q=run('Da','Mulțumesc mult! Îmi scrieți adresa completă, inclusiv localitatea?');
   const r=await q.result;
   expect(q.respond.mock.calls.map(([a])=>a.task)).toEqual(['compose','review']);
   expect(q.respond.mock.calls[1][0].payload.finalReply).toBe(r.action.reply);
   expect(r.action.reply).toContain('Mulțumesc mult!');expect(r.action.decision).toBe('collaborates');
   expect(r.costUSD).toBeCloseTo(.0006,8);expect(r.ai?.supervisor).toBe('gpt-6.1-terra');
   expect(ownerCost('compose',usage)).toBeCloseTo(.0004,8);
 });
 it('requires review of exact contractual text before any progress',async()=>{
   const q=run('Iași, str. Florilor nr. 7','Vă mulțumesc! Vă las proiectul pentru lectură.',{decision:'collaborates',previous:'Adresa?'},'AGENT');
   const r=await q.result;
   expect(q.respond.mock.calls[1][0].payload.finalReply).toContain(termsQuestion);
   expect(r.action).toMatchObject({transfer:true,reply:''});expect(r.action.contract).toBeUndefined();
 });
 it('never sends on generation error, supervisor failure, wrong rate, invented URL or premature document request',async()=>{
   for(const a of ['Comisionul este 1%.','Vă rog să trimiteți releveul.','https://invalid.local/','[DRAFT_PDF]']){
     const r=await run('Ce comision aveți?',a).result;
     expect(r.action).toMatchObject({transfer:true,reply:''});
   }
   for(const fail of ['compose','review']){
     const q=run('Da','Îmi dați adresa completă?');
     const original=q.respond.getMockImplementation()!;
     q.respond.mockImplementation(req=>req.task===fail?Promise.reject(Error('offline')):original(req));
     expect((await q.result).action).toMatchObject({transfer:true,reply:''});
   }
 });
 it('keeps the fixed stop and the refusal independent of the model',async()=>{
   for(const t of ['STOP','Nu, mulțumesc!']){const q=run(t,'invalid');const r=await q.result;
     expect(q.respond).not.toHaveBeenCalled();expect(r.action.closed).toBe(true);expect(!!r.action.reply).toBe(t!=='STOP');}
 });
 it('validates the RLV request through Terra after terms',async()=>{
   const q=run('Da','Vă mulțumesc pentru încredere!',{decision:'collaborates',previous:contractText({previous:'',approvedFee:'2%'}),feeAtProposal:'2%',sent:true,address:{city:'iași',street:'str. florilor',number:'9'}});
   expect((await q.result).action.requestPlan).toBe(true);
   expect(q.respond.mock.calls[1][0].payload.finalReply).toContain('[RLV_UPLOAD]');
 });
 it('recognises the single written request for collaboration without guessing between multiple requests',()=>{
   const invite='Dacă sunteți de acord cu această colaborare, vă rog să-mi confirmați printr-un răspuns la acest mesaj.';
   expect(asksCollaboration(invite)).toBe(true);
   expect(asksCollaboration(invite+' Pentru transparență totală, *comisionul nostru este de 2%* și se achită la vânzare. Vă mulțumesc pentru timpul acordat și aștept răspunsul dvs.')).toBe(true);
   expect(asksCollaboration('Este disponibil? '+invite)).toBe(false);
   expect(asksCollaboration(invite+' Confirmați vizionarea.')).toBe(false);
 });
 it('keeps preferences under human control even after review',async()=>{
   const q=run('Fără vizite seara.','Am înțeles, mulțumesc pentru precizare.',undefined,'OK','condiționat');
   const r=await q.result;expect(q.respond).toHaveBeenCalledTimes(2);expect(r.action.transfer).toBe(true);expect(r.ai?.verdict).toBe('AGENT');
 });
 it('uses only the exact requested model IDs and strict JSON with storage disabled',async()=>{
   vi.stubEnv('OPENAI_API_KEY','fake');
   const models:string[]=[];
   vi.stubGlobal('fetch',vi.fn(async(url:string,opts:RequestInit)=>{
     expect(url).toBe('https://api.openai.com/v1/responses');
     const data=JSON.parse(String(opts.body));models.push(data.model);
     expect(data.store).toBe(false);expect(data.text.format.strict).toBe(true);
     const result=data.model===ownerModels.compose?{intent:'acceptă',summary:'Acord',quote:'Da',reply:'Îmi puteți scrie adresa completă?'}:{verdict:'OK',reason:'Corect'};
     return Response.json({status:'completed',model:data.model,usage:{input_tokens:88,output_tokens:55},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
   }));
   const r=await resolveOwner(actor,s,'Da',{previous:question},['Proprietar: Da'],'',new OwnerClient());
   expect(models).toEqual(['gpt-6.2-sol','gpt-6.1-terra']);expect(r.ai?.verdict).toBe('OK');
 });
 it('surfaces exhausted API credit and never downgrades',async()=>{
   vi.stubEnv('OPENAI_API_KEY','fake');
   const fetch=vi.fn(async()=>Response.json({error:{code:'credit_balance_exhausted'}},{status:429}));
   vi.stubGlobal('fetch',fetch);
   const r=await resolveOwner(actor,s,'Da',{previous:question},['Proprietar: Da'],'');
   expect(r.ai?.reason).toContain('epuizat');expect(r.action.reply).toBe('');expect(fetch).toHaveBeenCalledTimes(1);
 });
});
