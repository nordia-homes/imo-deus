import type {DocumentData} from 'firebase-admin/firestore';

export function imoradarOffer(value:unknown){
  try{
    const url=new URL(String(value));
    if(!['www.imoradar24.ro','imoradar24.ro'].includes(url.hostname)||url.protocol!=='https:'||url.port||url.username||url.password)return '';
    if(!/^\/oferta\/[^/]+-\d+\/?$/.test(url.pathname))return '';
    return 'https://www.imoradar24.ro'+url.pathname;
  }catch{return '';}
}
export function imoradarProps(html:string){
  const payload=html.match(/\bdata-page="([^"]+)"/i)?.[1];
  if(!payload)return null;
  try{return JSON.parse(payload.replaceAll('&quot;','"').replaceAll('&#039;',"'").replaceAll('&amp;','&')).props;}
  catch{return null;}
}
export function originalAction(props:any,offer:string,provider:string){
  const id=imoradarOffer(offer).match(/-(\d+)\/?$/)?.[1];
  if(!id||!['olx','publi24'].includes(provider)||String(props?.listingMeta?.id)!==id)return '';
  const items=props.sections?.find((x:any)=>x.type==='listing-sources')?.data?.items;
  const found=new Set<string>();
  for(const entry of Array.isArray(items)?items:[]){
    try{
      const url=new URL(entry.inlineAction?.href);
      if([provider+'.ro','www.'+provider+'.ro'].includes(url.hostname)&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port){
        found.add(url.href);continue;
      }
      if(url.origin==='https://www.imoradar24.ro'&&!url.username&&!url.password&&url.pathname==='/link-extern/'+id&&
          url.searchParams.get('source')?.toLowerCase()===provider+'.ro')found.add(url.href);
    }catch{continue;}
  }
  return found.size===1?[...found][0]:'';
}
const clean=(value:unknown)=>typeof value==='number'||typeof value==='string'?String(value).trim():'';
export function summaryFacts(row:DocumentData) {
  return {rooms:clean(row.rooms||row.roomsValue||row.searchRooms),area:clean(row.area||row.areaValue),
    year:clean(row.constructionYear||row.year||row.constructionYearValue),floor:clean(row.floor||row.floorNumber),
    bathrooms:clean(row.bathrooms),layout:clean(row.compartmentalization||row.layout),city:clean(row.scopeCity)};
}
export type Features={label:string;value:string}[];
export function imoradarGallery(props:any){
  const sections=Array.isArray(props?.sections)?props.sections:[];
  const section=(name:string)=>sections.find((s:any)=>s.type===name)?.data;
  const gallery=section('gallery');
  const images:string[]=gallery?.mediaLocked?[]:(gallery?.photos||[]).map((photo:any)=>photo.large||photo.src);
  const description=(section('description')?.blocks||[]).map((b:any)=>
    (b.segments||[]).map((s:any)=>clean(s.value)).join(' ')).filter(Boolean).join('\n\n');
  const details:Features=[];
  const add=(label:unknown,value:unknown)=>{
    const l=clean(label).replace(/:\s*$/,''),v=clean(value);
    if(l&&v&&!details.some(x=>x.label===l&&x.value===v))details.push({label:l,value:v});
  };
  const names:Record<string,string>={bedroom_count:'Camere',usable_surface:'Suprafață utilă',floor_number:'Etaj',construction_year:'An construcție',compartmentalization_type:'Compartimentare',bathroom_count:'Băi'};
  for(const part of ['summary','key-features']) for(const item of section(part)?.items||[])add(names[item.key]||'Caracteristici',item.label);
  for(const group of section('specifications-panel')?.items||[]){
    for(const entry of group.data?.items||[]){
      if(Array.isArray(entry.items))add(entry.heading||entry.label||group.heading,entry.items.map((v:any)=>clean(v.label||v)).filter(Boolean).join(', '));
      else add(entry.value?entry.label:group.heading,entry.value||entry.label||entry);
    }
  }
  return {images,description,details,unavailable:!!section('listing-state'),locked:!!gallery?.mediaLocked};
}
