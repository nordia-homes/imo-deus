import {z} from 'zod';
import {CommunicationError} from '../server';

export type BotChoice={botId:string;phoneId:string;display:string;currency:string};
function id(v:unknown){
  if(typeof v==='number'&&!Number.isSafeInteger(v))return '';
  return /^\d{1,32}$/.test(String(v))?String(v):'';
}
export function botChoices(result:any):BotChoice[]{
  if(['0','false'].includes(String(result?.status)))return [];
  const data=result?.message?.whatsapp_bots_details??result?.data?.whatsapp_bots_details??
    result?.whatsapp_bots_details??result?.message?.data?.whatsapp_bots_details;
  if(!data||typeof data!=='object')return [];
  const choices=new Map<string,BotChoice>();
  for(const entry of (Array.isArray(data)?data:Object.values(data))){
    const row=entry as Record<string,unknown>;
    if(!row ||typeof row!=='object')continue;
    const botId=id(row.whatsapp_bot_id??row.bot_id??row.id);
    if(!botId)continue;
    const phoneId=id(row.phone_number_id??row.whatsapp_phone_number_id??row.phone_id);
    const display=String(row.display_phone_number??row.phone_number??row.whatsapp_number??row.mobile??'').replace(/[^\d+ -]/g,'').slice(0,30).trim();
    const currency=String(row.currency??row.waba_currency??'').toUpperCase();
    choices.set(botId+':'+phoneId,{botId,phoneId,display,currency:['EUR','USD','RON'].includes(currency)?currency:''});
  }
  return [...choices.values()].slice(0,200);
}
export async function discoverBots(input:unknown) {
  const token=z.string().trim().min(8).max(4096).parse(input);
  const endpoint='https://app.whatchimp.com/api/v1/user/myInfo';
  const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)} as const;
  try{
    let response=await fetch(endpoint,{...options,method:'POST',body:new URLSearchParams({apiToken:token})});
    if([400,404,405].includes(response.status))response=await fetch(endpoint+'?'+new URLSearchParams({apiToken:token}),options);
    if(response.ok){
      const bots=botChoices(await response.json());
      if(bots.length)return bots;
    }
  }catch{ /* Do not propagate provider payloads, URLs or token values. */ }
  throw new CommunicationError('Nu am putut identifica numerele WhatChimp. Verifică cheia și accesul la User Info sau folosește identificatorii manuali.',409);
}
