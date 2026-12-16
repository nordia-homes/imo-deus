import {plainText} from './guards';

// Only facts supplied by the owner count. Never complete an address from a listing or model guess.
export type OwnerAddress={street?:string;number?:string;city?:string;unit?:string;building?:string;entry?:string};
const street=/\b(?:strada|str\.?|bulevardul|bd\.?|b dul|bld\.?|calea|soseaua|sos\.?|aleea|intrarea|piata|splaiul|drumul|fundatura|prelungirea)\s+([a-z0-9][a-z0-9 .']{0,70}?)(?=(?:,?\s+(?:nr\.?|numarul|numar|bl\.?|bloc(?:ul)?|sc\.?|ap\.?|apartament(?:ul)?|sector(?:ul)?)\s*|\s+\d{1,5}[a-z]?(?:[, .]|$)|[,;!?]|$))/;
const city=/\b(?:bucuresti|cluj napoca|cluj|iasi|timisoara|brasov|oradea|craiova|constanta|sibiu|ploiesti|pitesti|galati|bacau|arad|buzau|suceava|otopeni|voluntari|popesti leordeni|chiajna|bragadiru|pantelimon|tunari|corbeanca|chitila|buftea|berceni|floresti|targu mures|alba iulia|baia mare|satu mare|botosani|targoviste|ramnicu valcea|braila|drobeta turnu severin|piatra neamt|focsani)\b/;
export function addressParts(text:string,prior:OwnerAddress={},apartment=false){
  const t=plainText(text).replace(/\s+([,;])/g,'$1');
  // A separately labelled flat or block number must never supply the street number.
  const streetText=t.replace(/\b(?:ap\.?|apt\.?|apartament(?:ul)?|bl\.?|bloc(?:ul)?|sc\.?|scara)\s*(?:nr\.?|numarul|numar)\s*(?=[a-z]?\d)/g,', ');
  const match=street.exec(streetText);
  const named=match&&/^(.+?)(?:,?\s+(?:nr\.?|numarul|numar)\s*\d)/.exec(streetText.slice(match.index))?.[1];
  const streetName=named&&!/[,;!?]/.test(named)&&named.length<85?named:match?.[0];
  const number=/\b(?:nr\.?|numarul|numar)\s*(\d{1,5}[a-z]?)\b/.exec(streetText)?.[1]||
    (match?/^\s+(\d{1,5}[a-z]?)\b/.exec(streetText.slice(match.index+match[0].length))?.[1]:undefined);
  const location=t.replace(street,' ');
  const place=city.exec(location)?.[0]||(/\bsector(?:ul)?\s*[1-6]\b/.test(location)?'bucuresti':undefined)||
    /\b(?:localitatea|orasul|municipiul|comuna|satul)\s+([a-z]+(?: [a-z]+)?)(?=[,.!]|$)/.exec(location)?.[1];
  const unit=/\b(?:ap\.?|apt\.?|apartament(?:ul)?)\s*(?:nr\.?\s*)?(\d{1,5}[a-z]?)\b/.exec(t)?.[1];
  const building=/\b(?:bl\.?|bloc(?:ul)?)\s*([a-z]?\d{1,4}[a-z]?|[a-z])\b/.exec(t)?.[1];
  const entry=/\b(?:sc\.?|scara)\s*([a-z]|\d{1,3})\b/.exec(t)?.[1];
  const parts:OwnerAddress={...prior};
  const found={street:streetName,number,city:place,unit,building,entry};
  let changed=false,conflict=false;
  for(const key of Object.keys(found) as (keyof OwnerAddress)[]){
    const value=found[key];
    if(!value)continue;
    if(prior[key]&&prior[key]!==value)conflict=true;
    parts[key]=value;changed=true;
  }
  const missing=[!parts.city&&'localitatea',!parts.street&&'strada',!parts.number&&'numărul străzii',
    (apartment||parts.building)&&!parts.unit&&'numărul apartamentului'].filter(Boolean) as string[];
  return {parts,missing,changed,conflict,complete:!missing.length};
}
export function displayAddress(a:OwnerAddress){
  return [a.city,a.street,a.number&&'nr. '+a.number,a.building&&'bl. '+a.building,a.entry&&'sc. '+a.entry,a.unit&&'ap. '+a.unit].filter(Boolean).join(', ');
}
