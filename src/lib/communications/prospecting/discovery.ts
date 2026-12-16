import {channels,platformKey} from './platform';
import {z} from 'zod';
import {CommunicationError} from '../server';

export type BotChoice={botId:string;phoneId:string;display:string;currency:string};
function id(v:unknown){
  if(typeof v==='number'&&!Number.isSafeInteger(v))return '';
  return /^(?!0+$)\d{1,32}$/.test(String(v).trim())?String(v).trim():'';
}
function decode(v:any){
  if(typeof v!=='string'|| !/^\s*[\[{]/.test(v))return v;
  try{
    // Node 22 gives us the original JSON lexeme, before large Meta IDs lose precision.
    return JSON.parse(v,(_key:string,value:any,context?:{source?:string})=>
      typeof value==='number'&&!Number.isSafeInteger(value)&&context?.source?context.source:value);
  }catch{return undefined;}
}
export function botChoices(result:any):BotChoice[]{
  const choices=new Map<string,BotChoice>();
  function visit(value:any,depth:number,inside=false,mapKey=''){
    const row=decode(value);
    if(!row||typeof row!=='object'||depth>7||choices.size>=200)return;
    if(Array.isArray(row)){for(const item of row)visit(item,depth+1,inside);return;}
    if(!inside&&['0','false','error','failed'].includes(String(row.status).toLowerCase()))return;
    const botId=id(row.whatsapp_bot_id??row.bot_id??row.whatsappBotId??(inside?row.id:undefined))||id(mapKey);
    const phoneId=id(row.phone_number_id??row.whatsapp_phone_number_id??row.whatsapp_business_phone_number_id??row.phoneNumberId??row.phone_id);
    if(botId&&(inside||phoneId)){
      const display=String(row.display_phone_number??row.phone_number??row.whatsapp_number??row.mobile??'').replace(/[^\d+ -]/g,'').slice(0,30).trim();
      const currency=String(row.currency??row.waba_currency??'').trim().toUpperCase();
      choices.set(botId+':'+phoneId,{botId,phoneId,display,currency:['EUR','USD','RON'].includes(currency)?currency:''});
      return;
    }
    for(const [key,child] of Object.entries(row)){
      if(['whatsapp_bots_details','whatsapp_bot_details','whatsapp_bots','whatsappBotsDetails'].includes(key))visit(child,depth+1,true);
      else if(['message','data','result','user','user_info','details','bots'].includes(key))visit(child,depth+1,inside);
      else if(inside&&/^\d+$/.test(key))visit(child,depth+1,true,decode(child)?.phone_number_id?key:'');
    }
  }
  visit(result,0);
  return [...choices.values()].slice(0,200);
}
export async function discoverBots(input:unknown) {
  const token=z.string().trim().min(8,'Introdu cheia API din Settings → API Developer Console.').max(4096).parse(input);
  if(platformKey(token))return channels(token);
  const endpoint='https://app.whatchimp.com/api/v1/user/myInfo';
  const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)} as const;
  const params=new URLSearchParams({apiToken:token});
  for(const method of ['POST','GET']){
    try{
      const response=await fetch(method==='POST'?endpoint:endpoint+'?'+params,{...options,method,...(method==='POST'?{body:params}:{})});
      if(response.status===429)throw new CommunicationError('WhatChimp limitează momentan verificările. Reîncearcă peste câteva minute.',429);
      const data=decode(await response.text());
      if(response.ok){
        const bots=botChoices(data);
        if(bots.length)return bots;
      }
      if(response.status===401||response.status===403||/unauthenticated|invalid (?:api|token)|invalid key|unauthorized/i.test(String(data?.message)))
        throw new CommunicationError('WhatChimp a refuzat autentificarea. Copiază cheia API din Settings → API Developer Console și verifică accesul API al contului.',409);
      if(method==='POST'&&response.status<500)continue;
      if(response.status>=500)throw new CommunicationError('WhatChimp este temporar indisponibil. Reîncearcă mai târziu.',502);
      if(response.ok&&String(data?.status)==='1')throw new CommunicationError('WhatChimp a acceptat cheia, dar nu a returnat un bot identificabil. Verifică numărul în Connect WhatsApp sau introdu manual identificatorii.',409);
      throw new CommunicationError('WhatChimp nu a confirmat accesul la User Info. Verifică abonamentul și accesul API sau introdu manual identificatorii.',409);
    }catch(error){
      if(error instanceof CommunicationError)throw error;
      throw new CommunicationError('Nu am putut identifica numerele. Conexiunea cu WhatChimp a eșuat. Reîncearcă.',502);
    }
  }
  throw new CommunicationError('Nu am putut identifica numerele WhatChimp.',409);
}
