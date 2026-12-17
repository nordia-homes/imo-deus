import type {DocumentData, Firestore} from 'firebase-admin/firestore';
import {imoradarOffer,imoradarProps,imoradarGallery,summaryFacts,type Features} from './prospect-gallery';
import {phoneListingUrl} from './prospect-origin';
import {extractOlxDescriptionFromHtml,extractOlxParamsFromHtml,extractOlxImagesFromHtml} from './sources/olx';
import {extractPubli24DetailFromHtml} from './sources/publi24';

export async function offerHtml(url:string){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10500),cache:'no-store'});
  if(!res.ok||!res.body||!res.headers.get('content-type')?.includes('text/html'))throw Error('listing');
  const chunks:Buffer[]=[];let total=0;
  const reader=res.body.getReader();
  try{while(true){
    const {value,done}=await reader.read();if(done)break;
    total+=value.length;if(total>6*1024*1024)throw Error('size');
    chunks.push(Buffer.from(value));
  }}finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks).toString('utf8');
}
function photos(images:unknown[]){
  const unique=new Map<string,string>();
  for(const image of images){
    if(typeof image!=='string'||image.length>3000)continue;
    try{
      const u=new URL(image.replaceAll('&amp;','&'));
      if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(roamcdn\.net|olxcdn\.com|olx\.ro|publi24\.ro|publi24\.net|imoradar24\.ro|akamaized\.net)$/.test(u.hostname))continue;
      if(/logo|avatar|placeholder|banner|listing-thumb|\.svg/i.test(u.pathname))continue;
      const key=u.pathname.match(/\/v1\/files\/([^/]+)/)?.[1]||u.pathname.replace(/\/prop\/rad\/[^/]+\//,'/prop/rad/');
      if(!unique.has(key))unique.set(key,u.href);
    }catch{continue;}
  }
  return [...unique.values()];
}
export async function prospectDetail(db:Firestore,id:string,item:DocumentData) {
  const row=item.test?item:(await db.collection('ownerListings').doc(id).get()).data()||item;
  const source=row.source;
  const link=source==='imoradar24'?imoradarOffer(row.link):source==='olx'||source==='publi24'?phoneListingUrl(row,source):'';
  const fallback=photos([row.imageUrl,item.image,...(Array.isArray(row.images)?row.images:[])]);
  let images:string[]=[],description='',details:Features=[],notice='';
  let facts=summaryFacts(row);
  try{
    if(item.test||!link||!['www.imoradar24.ro','www.olx.ro','olx.ro','www.publi24.ro','publi24.ro'].includes(new URL(link).hostname))throw Error('offline');
    const html=await offerHtml(link);
    if(source==='imoradar24'){
      const props=imoradarProps(html);
      if(!props?.listingMeta?.id||!link.endsWith('-'+props.listingMeta.id)&&!link.endsWith('-'+props.listingMeta.id+'/'))throw Error('identity');
      const d=imoradarGallery(props);images=photos(d.images);description=d.description;details=d.details;
      if(d.unavailable||d.locked)notice='Anunțul nu mai este disponibil integral pe portal. Sunt afișate datele disponibile.';
    }else{
      const fragment=html.split(/(?:data-testid="ad-recommendations"|<h[23][^>]*>\s*Anunțuri similare)/i)[0];
      const result=source==='olx'?{...extractOlxParamsFromHtml(fragment),description:extractOlxDescriptionFromHtml(fragment),images:extractOlxImagesFromHtml(fragment)}:extractPubli24DetailFromHtml(fragment,link);
      images=photos(result.images);description=result.description;
      facts=summaryFacts({...row,area:result.area||row.area,rooms:result.rooms||row.rooms,constructionYear:result.constructionYear||row.constructionYear});
    }
  }catch{notice=item.test?'Fișă de test.':'Portalul nu a furnizat fișa completă. Sunt afișate datele salvate în ImoDeus.';}
  return {facts,images:images.length?images:fallback,description:description||row.fullDescription||row.description||'',details,notice};
}
