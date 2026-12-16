import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Actor} from '../model';

export const ownerModels={compose:'gpt-6.2-sol',review:'gpt-6.1-terra'} as const;
export type OwnerTask=keyof typeof ownerModels;
export const intents=['disponibil','interes','condiționat','acceptă','comision','exclusivitate','apel','întâlnire','amânare','indisponibil','refuz','retragere','operator','neclar','adresă','condiții','document','confirmare','revenire'] as const;
export const generated=z.object({intent:z.enum(intents),summary:z.string().min(1).max(800),quote:z.string().min(1).max(500),reply:z.string().max(1100)}).strict();
const verdict=z.object({verdict:z.enum(['OK','AGENT']),reason:z.string().max(350)}).strict();
const formats={
  compose:{intent:{type:'string',enum:[...intents]},summary:{type:'string'},quote:{type:'string'},reply:{type:'string'}},
  review:{verdict:{type:'string',enum:['OK','AGENT']},reason:{type:'string'}}
};
export type OwnerRequest={task:OwnerTask;tenant:Actor;instructions:string;payload:Record<string,unknown>};
export type OwnerResult={status:string;calls:unknown[];text:string;reason?:string;usage:{inputTokens:number;outputTokens:number;cachedTokens:number;cacheWriteTokens:number}};
export interface OwnerProvider{id?:string;respond(request:OwnerRequest):Promise<OwnerResult>}
// Standard short-context USD per million tokens, developers.openai.com/api/docs/pricing, 2026-12-16.
export function ownerCost(task:OwnerTask,u:OwnerResult['usage']){
  const rate=task==='compose'?2:1;
  return (Math.max(0,u.inputTokens-u.cachedTokens-u.cacheWriteTokens)+u.cachedTokens*.05+u.cacheWriteTokens*1.25+u.outputTokens*5)*rate/1e6;
}
export class OwnerCreditError extends Error {}
export class OwnerClient implements OwnerProvider {
  async respond({task,tenant,instructions,payload}:OwnerRequest):Promise<OwnerResult>{
    if(!process.env.OPENAI_API_KEY)throw Error('Cheia OpenAI nu este configurată.');
    const properties=formats[task];
    const input=JSON.stringify(payload);
    const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(24000),headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({model:ownerModels[task],store:false,instructions,input:[{role:'user',content:input}],
        safety_identifier:createHash('sha256').update(tenant.agencyId+':'+tenant.uid).digest('hex'),
        reasoning:{effort:'low'},max_output_tokens:task==='compose'?2000:1300,
        text:{format:{type:'json_schema',name:'owner_'+task,strict:true,schema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}}})});
    if(!response.ok){
      if(response.status===429&&['credit_balance_exhausted','insufficient_quota'].includes((await response.json().catch(()=>null))?.error?.code))throw new OwnerCreditError();
      throw Error('OpenAI HTTP '+response.status);
    }
    const data=await response.json();
    if(data.status!=='completed'||!(data.model===ownerModels[task]||String(data.model).startsWith(ownerModels[task]+'-'))||!Array.isArray(data.output)||
       data.output.some((x:any)=>!['message','reasoning'].includes(x.type)))throw Error('Răspuns AI incomplet.');
    const content=data.output.filter((x:any)=>x.type==='message').flatMap((x:any)=>x.content||[]);
    if(content.length!==1||content[0].type!=='output_text')throw Error('Răspuns AI invalid.');
    const raw=JSON.parse(content[0].text);
    const review=task==='review'?verdict.parse(raw):null;
    const u=data.usage;
    if(!Number.isFinite(u?.input_tokens)||!Number.isFinite(u?.output_tokens))throw Error('Consum AI indisponibil.');
    return {text:review?review.verdict:JSON.stringify(generated.parse(raw)),reason:review?.reason,status:'completed',calls:[],
      usage:{inputTokens:u.input_tokens,outputTokens:u.output_tokens,cachedTokens:u.input_tokens_details?.cached_tokens||0,cacheWriteTokens:u.input_tokens_details?.cache_write_tokens||0}};
  }
}
