import {z} from 'zod';

export const buttonLabels={quick_reply:'Răspuns rapid',url:'Deschide un site',call:'Apel telefonic',copy_code:'Copiază codul',request_contact_info:'Solicită contactul'} as const;
export type ButtonKind=keyof typeof buttonLabels;
const button=z.object({type:z.enum(['quick_reply','url','call','copy_code','request_contact_info']),
  text:z.string().max(25).optional(),url:z.string().max(2000).optional(),phone:z.string().max(20).optional(),dynamic:z.boolean().optional()});
export const draftSchema=z.object({
  name:z.string().trim().max(512),body:z.string().trim().max(1024),language:z.string().regex(/^[a-z]{2,3}(_[A-Za-z]{2,4})?$/).default('ro'),
  category:z.enum(['marketing','utility','authentication']).default('marketing'),
  header:z.object({type:z.enum(['text','image','document','video']),text:z.string().max(60).optional(),
    example:z.string().regex(/^med_[a-zA-Z0-9]+$/).optional(),filename:z.string().max(255).optional(),origin:z.string().regex(/^tpl_[A-Za-z0-9]+$/).optional()}).nullable().default(null),
  footer:z.string().max(60).default(''),buttons:z.array(button).max(10).default([]),
  examples:z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/),z.string().max(500)).default({}),
  ttl:z.number().int().min(30).max(43200).nullable().default(null),
  code:z.object({expiry_minutes:z.number().int().min(1).max(90).nullable(),security_note:z.boolean(),button:z.enum(['copy','autofill']),
    button_text:z.string().max(25),package_name:z.string().max(224).optional(),signature_hash:z.string().max(11).optional()}).optional(),
  providerId:z.string().regex(/^tpl_[A-Za-z0-9]+$/).optional(),updatedAt:z.string().max(50).optional()
});
export type Design=z.infer<typeof draftSchema>;
export type Draft=Design&{id?:string;savedAt?:string};
export const initialDesign=():Design=>draftSchema.parse({name:'',body:''});
export const variableKeys=(body:string)=>[...new Set(Array.from(body.matchAll(/{{([a-zA-Z][a-zA-Z0-9_]{0,63})}}/g),m=>m[1]))];
export function sampleKeys(d:Design){
  return [...new Set([...variableKeys(d.body),...d.buttons.flatMap((b,i)=>b.type==='url'&&b.dynamic?['link_'+(i+1)]:b.type==='copy_code'?['offer_code']:[])])];
}
export function designError(d:Design){
  if(!/^[a-z0-9_]{1,512}$/.test(d.name))return 'Folosește litere mici, cifre și _ pentru numele șablonului.';
  if(d.category==='authentication'){
    if(!d.code?.button_text.trim()||d.ttl&&d.ttl>900)return 'Completează butonul pentru cod și alege o valabilitate de cel mult 900 de secunde.';
    if(d.code.button==='autofill'&&(!d.code.package_name||d.code.signature_hash?.length!==11))return 'Completează pachetul Android și semnătura de 11 caractere.';
    return '';
  }
  if(!d.body.trim())return 'Scrie mesajul pentru destinatar.';
  if(/[{}]/.test(d.body.replace(/{{[a-zA-Z][a-zA-Z0-9_]{0,63}}}/g,''))||/[{}]/.test(d.footer+(d.header?.text||'')))
    return 'Folosește variabile numite în mesaj, de exemplu {{zona}}. Antetul și subsolul sunt fixe.';
  if(/^\s*\{\{|\}\}[\s\p{P}]*$/u.test(d.body))return 'Pune text înainte și după variabile.';
  if(d.header&&(d.header.type==='text'?!d.header.text?.trim():!d.header.example))return 'Completează antetul sau selectează „Fără antet”.';
  for(const b of d.buttons){
    if(['url','call','quick_reply'].includes(b.type)&&!b.text?.trim())return 'Adaugă textul fiecărui buton.';
    if(b.type==='url'){
      try{const u=new URL(b.url||'');if(!['http:','https:'].includes(u.protocol)||u.username||u.password||/[{}]/.test(u.href)||/[{}]/.test(b.url||''))throw Error();}
      catch{return 'Introdu un link complet, de exemplu https://exemplu.ro/.';}
    }
    if(b.type==='call'&&!/^\+[1-9]\d{6,14}$/.test(b.phone||''))return 'Introdu numărul cu prefix internațional, de exemplu +40…';
  }
  if(sampleKeys(d).some(k=>!d.examples[k]?.trim()))return 'Completează un exemplu pentru fiecare variabilă.';
  if(d.buttons.filter(b=>b.type==='url').length>2||['call','copy_code','request_contact_info'].some(t=>d.buttons.filter(b=>b.type===t).length>1))
    return 'Poți adăuga până la două linkuri și câte un buton de apel, de cod sau de contact.';
  return '';
}
export function providerParts(d:Design) {
  if(d.category==='authentication')return {code:d.code,delivery_ttl_seconds:d.ttl};
  const h=d.header;
  return {body:d.body.trim(),header:h?h.type==='text'?{type:h.type,text:h.text?.trim()}:{type:h.type,example:h.example}:null,
    footer:d.footer.trim()||null,buttons:d.buttons.map(b=>b.type==='call'?{type:b.type,text:b.text,phone:b.phone}:
      b.type==='url'?{type:b.type,text:b.text,url:b.url,dynamic:!!b.dynamic}:b.type==='quick_reply'?{type:b.type,text:b.text}:{type:b.type}),
    ...(sampleKeys(d).length?{values:Object.fromEntries(sampleKeys(d).map(k=>[k,{from:'send',example:d.examples[k]}]))}:{}),
    ...(d.category==='utility'?{delivery_ttl_seconds:d.ttl}:{})};
}
