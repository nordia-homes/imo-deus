import { randomUUID } from 'node:crypto';
import type { Firestore, DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { z } from 'zod';
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';
import { agencyCollection, CommunicationError, nowIso } from '../server';
import { stableId } from '../crypto';
import type { Actor } from '../model';
import { activeMember } from './routing';
import { localTime } from './settings';
import { workspace } from './dispatch';

const id=z.string().regex(/^[^/]{1,250}$/);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const time=Date.parse(value+'T12:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value && value<=localTime(Date.now()).date;
},'Verifică data semnării.');
const amount=z.number().finite().min(0).max(100000000);
const confirmation=z.object({
  contractId:id, signedOn:date, reference:z.string().trim().min(3).max(160), confirmed:z.literal(true),
  saleId:id.nullable(), received:amount, currency:z.enum(['EUR','RON','USD']),receipt:z.string().trim().max(160),
}).refine(v=>v.received===0 || (v.saleId && v.receipt.length>=3),'Indică dosarul finalizat și referința încasării.');
type Evidence=z.infer<typeof confirmation>;
const matchesOwner=(property:DocumentData|undefined,row:DocumentData)=>{
  const phone=normalizeRomanianPhone(row.phone);
  return /^0[237]\d{8}$/.test(phone) && normalizeRomanianPhone(property?.ownerPhone)===phone;
};
function validSale(sale:DocumentData|undefined,agencyId:string,propertyId:string,phone:string) {
  return sale?.agencyId===agencyId && sale.propertyId===propertyId && sale.stage==='completed' && !sale.cancelledAt &&
    Array.isArray(sale.participants) && sale.participants.some((p:DocumentData)=>p?.role==='owner' && normalizeRomanianPhone(p.phone)===normalizeRomanianPhone(phone));
}
function validContract(contract:DocumentData|undefined,agencyId:string,row:DocumentData,signed:string) {
  if(contract?.agencyId!==agencyId || !id.safeParse(contract.propertyId).success || !row.acceptedAt) return false;
  const generated=Date.parse(contract.createdAt);
  return Number.isFinite(generated) && generated>=Date.parse(row.acceptedAt) && localTime(generated).date<=signed;
}

export async function financeOptions(db:Firestore,actor:Actor,row:DocumentData) {
  if(actor.role!=='admin' || !row.acceptedAt) throw new CommunicationError('Acces indisponibil.',403);
  const props=await agencyCollection(db,actor.agencyId,'properties').select('ownerPhone','title').get();
  const matches=props.docs.filter(p=>matchesOwner(p.data(),row));
  const options=[];
  for(let i=0;i<matches.length;i+=30) {
    const ids=matches.slice(i,i+30).map(p=>p.id);
    const [contracts,sales]=await Promise.all([
      agencyCollection(db,actor.agencyId,'generatedContracts').where('propertyId','in',ids).select('agencyId','propertyId','templateName','createdAt').get(),
      agencyCollection(db,actor.agencyId,'sales').where('propertyId','in',ids).select('agencyId','propertyId','stage','participants','cancelledAt','trackingCode','completedAt').get(),
    ]);
    for(const doc of contracts.docs) {
      const c=doc.data();
      if(!validContract(c,actor.agencyId,row,localTime(Date.now()).date)) continue;
      options.push({id:doc.id,title:matches.find(p=>p.id===c.propertyId)?.get('title') || c.propertyId,
        name:c.templateName || doc.id,created:localTime(Date.parse(c.createdAt)).date,
        sales:sales.docs.filter(d=>validSale(d.data(),actor.agencyId,c.propertyId,row.phone))
          .map(d=>({id:d.id,name:d.get('trackingCode') || d.id}))});
    }
  }
  return {options};
}

export async function confirmFinance(db:Firestore,actor:Actor,item:DocumentReference,input:unknown) {
  if(actor.role!=='admin' || item.parent.parent?.path!==workspace(db,actor.agencyId).path) throw new CommunicationError('Acces refuzat.',403);
  const body=z.object({version:z.string(),evidence:confirmation.nullable()}).parse(input);
  const evidence=body.evidence;
  const root=workspace(db,actor.agencyId);
  const refs=(e:Evidence|null)=>e ? ['contract:'+e.contractId,...(e.saleId?['sale:'+e.saleId]:[])]
    .map(key=>root.collection('attributions').doc(stableId(key))) : [];
  await db.runTransaction(async tx=>{
    const member=await tx.get(db.collection('users').doc(actor.uid));
    const row=(await tx.get(item)).data();
    if(!activeMember(member.data(),actor.agencyId) || member.get('role')!=='admin') throw new CommunicationError('Acces revocat.',403);
    if(!row?.acceptedAt || (row.financeVersion || '')!==body.version) throw new CommunicationError('Date modificate. Reîncarcă pagina.',409);
    let propertyId='';
    if(evidence) {
      const contract=await tx.get(agencyCollection(db,actor.agencyId,'generatedContracts').doc(evidence.contractId));
      if(!validContract(contract.data(),actor.agencyId,row,evidence.signedOn)) throw new CommunicationError('Contractul sau data nu corespund prospectării.');
      propertyId=contract.get('propertyId');
      const property=await tx.get(agencyCollection(db,actor.agencyId,'properties').doc(propertyId));
      if(!matchesOwner(property.data(),row)) throw new CommunicationError('Telefonul proprietarului nu corespunde.');
      if(evidence.saleId) {
        const sale=await tx.get(agencyCollection(db,actor.agencyId,'sales').doc(evidence.saleId));
        if(!validSale(sale.data(),actor.agencyId,propertyId,row.phone)) throw new CommunicationError('Dosarul nu corespunde proprietarului sau nu este finalizat.');
      }
    }
    const before=refs(row.finance || null),after=refs(evidence);
    const all=[...new Map([...before,...after].map(r=>[r.path,r])).values()];
    if(!all.length) throw new CommunicationError('Nu există o asociere.');
    const claims=await tx.getAll(...all);
    if(claims.some(c=>c.exists && c.get('itemId')!==item.id)) throw new CommunicationError('Contractul sau dosarul aparține deja altui prospect.',409);
    for(const old of before) if(!after.some(r=>r.path===old.path)) tx.delete(old);
    for(const ref of after) tx.set(ref,{itemId:item.id});
    const version=randomUUID();
    const finance=evidence ? {...evidence,propertyId,recordedBy:actor.uid,recordedAt:nowIso()} : null;
    tx.update(item,{finance,financeVersion:version});
    tx.create(item.collection('events').doc(version),{action:'finance',uid:actor.uid,at:nowIso(),finance,previous:row.finance || null});
  });
}

// Read current CRM records again. A removed contract or cancelled sale cannot keep producing revenue.
export async function verifiedRows(db:Firestore,agencyId:string,rows:DocumentData[]) {
  const relevant=rows.filter(r=>r.finance);
  const records=new Map<string,DocumentData>();
  for (const [collection,key,fields] of [
    ['properties','propertyId',['ownerPhone']],['generatedContracts','contractId',['agencyId','propertyId','createdAt']],
    ['sales','saleId',['agencyId','propertyId','participants','stage','cancelledAt']],
  ] as const) {
    const ids=[...new Set(relevant.map(r=>r.finance[key]).filter(Boolean))];
    for(let i=0;i<ids.length;i+=100) {
      const docs=await db.getAll(...ids.slice(i,i+100).map(v=>agencyCollection(db,agencyId,collection).doc(v)),{fieldMask:[...fields]});
      for(const doc of docs) if(doc.exists) records.set(collection+'/'+doc.id,doc.data()!);
    }
  }
  return rows.map(row=>{
    const f=row.finance;
    if(!f) return row;
    const c=records.get('generatedContracts/'+f.contractId);
    if(!validContract(c,agencyId,row,f.signedOn) || c?.propertyId!==f.propertyId || !matchesOwner(records.get('properties/'+f.propertyId),row))
      return {...row,finance:null,reviewFinance:true};
    if(f.saleId && !validSale(records.get('sales/'+f.saleId),agencyId,f.propertyId,row.phone))
      return {...row,finance:{...f,saleId:null,received:0},reviewFinance:true};
    return row;
  });
}

export const costing=z.object({subscription:amount.default(0),infrastructure:amount.default(0),
  eur:z.number().positive().max(1000).nullable().default(null),usd:z.number().positive().max(1000).nullable().default(null)}).default({});
export function returnsReport(rows:DocumentData[],costs:Record<string,number>,aiUSD:number,input:unknown) {
  const parameters=costing.parse(input);
  const contracts=new Set<string>(),sales=new Set<string>();
  const income:Record<string,number>={};
  for(const {finance:f} of rows) {
    if(!f?.confirmed || contracts.has(f.contractId)) continue;
    contracts.add(f.contractId);
    if(!f.saleId || sales.has(f.saleId)) continue;
    sales.add(f.saleId);
    if(f.received>0) income[f.currency]=(income[f.currency] || 0)+f.received;
  }
  const rates:Record<string,number|null>={RON:1,EUR:parameters.eur,USD:parameters.usd};
  function convert(values:Record<string,number>) {
    let total=0;
    for(const [currency,value] of Object.entries(values)) {
      if(!value) continue;
      const rate=rates[currency];
      if(!rate) return null;
      total+=value*rate;
    }
    return total;
  }
  const variable=convert({...costs,USD:(costs.USD || 0)+aiUSD});
  const total=variable===null?null:variable+parameters.subscription+parameters.infrastructure;
  const revenue=convert(income);
  return {parameters,contracts:contracts.size,sales:sales.size,income,total,revenue,
    costPerContract:contracts.size && total!==null ? total/contracts.size:null,
    revenueRatio:total && revenue!==null ? revenue/total:null,review:rows.filter(r=>r.reviewFinance).length};
}
