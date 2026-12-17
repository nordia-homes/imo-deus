import {summaryFacts} from './prospect-gallery';
import type { DocumentData, Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';

// Keep the import channel (source) intact for eligibility, audit and contractual checks.
const labels: Record<string,string> = {
  olx:'OLX', publi24:'Publi24', imoradar24:'Imoradar24', imobiliare:'Imobiliare.ro',
  storia:'Storia', romimo:'Romimo.ro', anuntul:'Anuntul.ro', lajumate:'LaJumate.ro',
  homezz:'HomeZZ.ro', autovit:'Autovit', imovirtual:'Imovirtual',
};
function clean(value:unknown){
  return typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,80):'';
}
function portalName(label:string) {
  const key=label.toLowerCase().replace(/^www\./,'').replace(/\.ro$/,'');
  return Object.hasOwn(labels,key)?labels[key]:label;
}

export function originalPortal(listing: DocumentData) {
  let domain='';
  try {
    const url=new URL(listing.originSourceUrl);
    if(url.protocol==='https:' && !/(^|\.)imoradar24\.ro$/.test(url.hostname))
      domain=url.hostname.replace(/^www\./,'');
  } catch { /* Older snapshots only have the name. */ }
  const label=clean(listing.originSourceLabel) || domain || clean(listing.sourceLabel) || clean(listing.source);
  return portalName(label);
}

export function phoneListingUrl(listing: DocumentData, portal:'olx'|'publi24'|'anuntul') {
  const direct=listing.source===portal;
  if(!direct && clean(listing.originSourceLabel) && originalPortal(listing).toLowerCase().replace(/\.ro$/,'')!==portal)return '';
  for(const candidate of [direct?listing.link:null, listing.originSourceUrl, listing.sourceUrl]){
    try {
      const url=new URL(candidate);
      if(url.protocol!=='https:' || url.username || url.password || url.port ||
        !(url.hostname===portal+'.ro'||url.hostname.endsWith('.'+portal+'.ro')))continue;
      // A portal homepage or a search page cannot identify the owner.
      if(portal==='anuntul'?/^\/anunt-[^/]+-[a-z\d]{4,}\/?$/i.test(url.pathname):portal==='olx'? /\/oferta\/[^/]+/i.test(url.pathname): /\/anunt(?:uri)?\/.+\.html\/?$/i.test(url.pathname))
        return url.href;
    } catch { /* Try the next candidate. */ }
  }
  return '';
}

export function listingOrigin(listing:DocumentData) {
  const portalLabel=originalPortal(listing);
  const portal=portalLabel.toLowerCase().replace(/\.ro$/,'');
  const needsOriginalLink=listing.source==='imoradar24' && (portal==='olx'||portal==='publi24'||portal==='anuntul') && !phoneListingUrl(listing,portal);
  return {portalLabel,needsOriginalLink,...summaryFacts(listing)};
}

export const missingLinkMessage=(label:string)=>'Lipsește linkul direct către anunțul '+label+'.';

// Legacy prospecting records lack the origin. Read only the fields needed to display it.
export async function prospectOrigins(db:Firestore, docs:QueryDocumentSnapshot[]) {
  const result=new Map<string,ReturnType<typeof listingOrigin>>();
  const missing:QueryDocumentSnapshot[]=[];
  for(const doc of docs) {
    const row=doc.data();
    result.set(doc.id,row.portalLabel?{portalLabel:row.portalLabel,needsOriginalLink:!!row.needsOriginalLink,...summaryFacts(row)}:listingOrigin(row));
    if(!row.test && (!row.portalLabel||row.rooms===undefined||row.needsOriginalLink||row.portalLabel==='Anuntul.ro'))missing.push(doc);
  }
  for(let i=0;i<missing.length;i+=200){
    const refs=missing.slice(i,i+200).map(d=>db.collection('ownerListings').doc(d.id));
    const listings=await db.getAll(...refs,{fieldMask:['source','sourceLabel','originSourceLabel','originSourceUrl','sourceUrl','link','rooms','roomsValue','searchRooms','area','areaValue','floor','floorNumber','constructionYear','constructionYearValue','year','bathrooms','compartmentalization','layout','scopeCity']});
    for(const listing of listings) {
      const row=listing.data();
      if(row)result.set(listing.id,listingOrigin(row));
    }
  }
  return result;
}
