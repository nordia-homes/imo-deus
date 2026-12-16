import {CommunicationError} from '../server';
import {stableId} from '../crypto';
import type {WhatsAppTemplate} from '../templates';

export const platformKey=(token:string)=>/^wc_(live|test)_/.test(token);
export const channelId=/^ch_[0-9A-Za-z]{1,100}$/;
export class PlatformError extends CommunicationError {
  constructor(public code:string,public http:number){
    const reason:Record<string,string>={
      window_closed:'Fereastra de răspuns WhatsApp a expirat.',
      not_found:'WhatChimp nu a găsit resursa pe acest canal.',
      missing_scope:'Cheia nu are drepturile necesare. Verifică Settings → Integrations → API keys.',
      conflict:'Șablonul s-a modificat. Actualizează lista înainte de a continua.',
    };
    super(http===401?'Cheia a fost refuzată. Folosește o cheie activă din WhatChimp → Settings → Integrations → API keys.':
      http===403?reason.missing_scope:http===429?'WhatChimp limitează solicitările. Reîncearcă mai târziu.':
      reason[code]||('WhatChimp nu a confirmat operația ('+http+'). Verifică datele și permisiunile cheii.'),http===429?429:http>=500?502:409);
  }
}
export async function platform(token:string,path:string,method='GET',body?:unknown,key?:string){
  if(!platformKey(token)||!path.startsWith('/'))throw new CommunicationError('Conexiune WhatChimp invalidă.');
  let response:Response;
  try{
    response=await fetch('https://api.whatchimp.com/v1'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',
      ...(key?{'Idempotency-Key':key}:{})},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
      ...(body?{body:JSON.stringify(body)}:{})});
  }catch{throw new CommunicationError('WhatChimp nu răspunde. Verifică starea înainte de a reîncerca.',502);}
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw new PlatformError(String(data?.error?.code||''),response.status);
  if(!data)throw new CommunicationError('Răspuns WhatChimp incomplet.',502);
  return data;
}
export async function pages(token:string,path:string,query:Record<string,string>,max=30){
  const rows:any[]=[],seen=new Set<string>();let cursor='';
  for(let i=0;i<max;i++){
    const result=await platform(token,path+'?'+new URLSearchParams({...query,limit:'100',...(cursor?{cursor}:{})}));
    if(!Array.isArray(result.data))break;
    rows.push(...result.data);
    if(result.has_more===false)return rows;
    if(!result.next_cursor||seen.has(result.next_cursor))break;
    cursor=result.next_cursor;seen.add(cursor);
  }
  throw new CommunicationError('Lista WhatChimp este incompletă. Reîncearcă sincronizarea.',409);
}
export async function channels(token:string){
  const me=await platform(token,'/me');
  if(!me.workspace?.id||me.workspace.plan_ended)throw new CommunicationError('Verifică abonamentul WhatChimp.',409);
  const missing=['templates:read','chats:read','send:write','webhooks:write'].filter(k=>!me.can?.includes(k));
  if(missing.length)throw new CommunicationError('Completează permisiunile cheii în WhatChimp · '+missing.join(', '),409);
  const list=(await pages(token,'/channels',{channel:'whatsapp'})).filter(r=>r.type==='whatsapp'&&r.status==='connected'&&channelId.test(r.id));
  if(!list.length)throw new CommunicationError('Cheia este validă, dar nu are acces la un număr WhatsApp conectat. Verifică Settings → Channels.',409);
  return list.map(r=>({botId:r.id as string,phoneId:r.id as string,display:String(r.phone||'').replace(/[^+0-9]/g,'').slice(0,20),currency:''}));
}
export function normalizePlatformTemplate(t:any,channel:string):WhatsAppTemplate & {providerId:string;updatedAt:string;editable:boolean}{
  const simple=Boolean(t.channel_ids?.includes(channel)&&t.channel==='whatsapp'&&t.format==='standard'&&t.body&&!t.header&&!t.footer&&!t.buttons?.length&&!t.needs?.length&&!/[{}]/.test(t.body));
  return {name:t.name,language:t.language,category:String(t.category).toUpperCase(),status:String(t.status).toUpperCase(),
    providerId:t.id,updatedAt:t.updated_at,editable:simple&&t.language==='ro'&&t.category==='marketing'&&['approved','rejected','draft'].includes(t.status),
    components:[{type:'BODY',text:String(t.body||'')},...(!simple||!t.sendable?[{type:'UNSUPPORTED'}]:[])]};
}
export async function platformMessages(token:string,channel:string,phone:string,since:string){
  let rows;
  try{rows=await pages(token,'/messages',{channel,contact:'+'+phone,since},50);}
  catch(e){if(e instanceof PlatformError&&e.http===404&&e.code==='not_found')return [];throw e;}
  return rows.filter(m=>m.channel?.id===channel&&m.id&&['incoming','outgoing'].includes(m.direction)).map(m=>({
    wa_message_id:m.id,at:new Date(m.created_at).toISOString(),reply_to:m.reply_to,message_status:m.status,
    sender:m.direction==='incoming'?'subscriber':m.sent_by?.type==='bot'?'bot':'operator',
    message_content:{type:m.type,text:m.text||'',...(['image','document'].includes(m.type)&&m.media?{[m.type]:{filename:m.media.filename,mediaId:m.media.id}}:{})},
  }));
}
export async function sendPlatform(token:string,channel:string,phone:string,input:any,jobId?:string){
  if(input.template?.parameters?.length)throw new CommunicationError('Pentru acest canal se folosesc șabloane text fără variabile.');
  const result=await platform(token,'/messages','POST',{to:'+'+phone.replace(/^\+/,''),from:channel,
    ...(input.template?{template:{name:input.template.name,language:input.template.language}}:{text:input.text})},
    jobId?stableId(channel,jobId):undefined);
  if(!/^msg_[A-Za-z0-9]+$/.test(result.id)||result.channel?.id!==channel||result.status==='failed')throw new Error('Expediere neconfirmată.');
  return result.id as string;
}
