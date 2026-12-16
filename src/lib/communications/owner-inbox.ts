import type {Firestore} from 'firebase-admin/firestore';
import {canReadConversation,type Actor,type Conversation} from './model';
import {checkDestination,listingRef,favoriteRef} from './prospecting/isolation';
import {prospectOwner} from '@/lib/crm/prospect';

export type InboxProperty={
  id:string;title:string;location:string;rooms?:number;squareFootage?:number;
  priceLabel:string;image:string;link:string;
  proposal?:{text:string;replyId:string;readOnly:boolean;paused:boolean};
};
const safeLink=(value:unknown)=>typeof value==='string'&&/^https:\/\/[^/]/i.test(value)?value:'';
const numeric=(v:unknown)=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):undefined;

export async function ownerProperty(db:Firestore,actor:Actor,c:Conversation):Promise<InboxProperty|null>{
  const id=c.ownerListingId;
  if(!id||id.includes('/')||id==='.'||id==='..'||c.agencyId!==actor.agencyId||!canReadConversation(actor,c))return null;
  const root=db.collection('whatsappProspecting').doc(actor.agencyId);
  const [record,favorite]=await Promise.all([root.collection('items').doc(id).get(),favoriteRef(db,actor.agencyId,id).get()]);
  const item=record.data(),assigned=prospectOwner(favorite.data()||{},Date.now());
  if(actor.role!=='admin'&&((assigned&&assigned!==actor.uid)||(item?.uid&&item.uid!==actor.uid)))return null;
  // Only resolve an agency-bound listing. Never look up an arbitrary global ID from a URL or phone.
  if(item?.conversationId&&item.conversationId!==c.id)return null;
  if(item?.conversationId!==c.id&&!favorite.exists)return null;
  const source=(await listingRef(db,actor.agencyId,id).get()).data()||{};
  if(!item&&!source.title&&!favorite.get('title'))return null;
  const price=source.price||item?.price||source.priceValue||'';
  const proposal=item?.uid===actor.uid&&item.conversationId===c.id&&item.replyState==='draft'&&item.replyVersion===c.version&&item.draft&&item.replyId&&!item.closed&&!item.excluded?
    {text:String(item.draft),replyId:String(item.replyId),readOnly:!!(item.contractPending||item.planRequestPending||item.farewellPending),paused:!!item.paused||!!(await root.get()).get('settings.paused')}:undefined;
  return {id,title:String(source.title||item?.title||favorite.get('title')||'Proprietate asociată'),
    location:String(source.location||item?.location||source.scopeCity||''),
    rooms:numeric(source.roomsValue||source.rooms||item?.rooms),squareFootage:numeric(source.areaValue||item?.areaValue),
    priceLabel:typeof price==='number'?new Intl.NumberFormat('ro-RO',{style:'currency',currency:source.searchCurrency==='RON'?'RON':'EUR',maximumFractionDigits:0}).format(price):String(price),
    image:safeLink(source.imageUrl)||safeLink(source.image)||safeLink(item?.image),
    link:safeLink(source.link)||safeLink(item?.link)||'/owner-listings/prospecting/whatsapp?listingId='+encodeURIComponent(id),proposal};
}
export async function inboxContext(db:Firestore,actor:Actor,c:Conversation){
  const [property,locked]=await Promise.all([
    ownerProperty(db,actor,c).catch(()=>null),
    c.channel==='whatsapp'?checkDestination(db,c,actor.uid).then(()=>false,()=>true):false
  ]);
  return {ownerProperty:property,deliveryLocked:locked};
}
