import {addressParts,type OwnerAddress} from './owner-address';
import { plainText, requiredHandoff } from './guards';

export const contractMarker='[DRAFT_PDF]';
export const terms='Colaborarea este fără exclusivitate. Comisionul se achită numai la vânzarea finală, doar dacă cumpărătorul este un client pe care vi l-am prezentat noi, cu care am fost la vizionarea proprietății și pe care l-am trecut în anexa contractului.';
export const signing='Semnăm contractul de colaborare la prima vizionare cu un client prezentat de noi. Nu este nevoie să ne întâlnim separat.';
export const requestRLV='Ne puteți trimite, vă rog, releveul proprietății (RLV), de preferat complet? Dacă aveți doar o parte, ne ajută și aceea.';
export const addressQuestion='Îmi puteți scrie, vă rog, adresa completă a proprietății? M-ar ajuta localitatea, strada și numărul, iar pentru un apartament, blocul, scara și numărul apartamentului, dacă se aplică.';
export const termsQuestion='Sunteți de acord să lucrăm în aceste condiții?';
export const goodbye='Vă mulțumesc că mi-ați răspuns. Vă respect decizia și vă doresc mult succes cu vânzarea!';
export const question='Sunteți de acord să colaborăm pentru vânzarea acestei proprietăți?';
export const testTemplateName='nordia_test_colaborare_ro';
export const invitation='Bună ziua! Vă contactăm în legătură cu anunțul „{{1}}”. Nu solicităm exclusivitate. '+question;
export const proposal='Vă mulțumesc pentru adresă. Vă las aici proiectul contractului, ca să îl puteți citi pe îndelete.\n'+contractMarker+'\n\n'+signing+'\n\n'+terms+'\n\n'+termsQuestion;

export const uploadMarker='[RLV_UPLOAD]';
export const uploadText='Puteți încărca planul în siguranță aici: '+uploadMarker;
export const documentQuestion='Ne puteți trimite releveul proprietății?';
export const reopenQuestion='Putem continua aici discuția despre documentele pentru colaborare?';

export function clearQuestion(text:string) {
  const t=plainText(text);
  // A single, unambiguous written confirmation can also be the invitation.
  const confirm='daca sunteti de acord cu aceasta colaborare, va rog sa mi confirmati printr un raspuns la acest mesaj.';
  if(!t.includes('?')&&t.includes(confirm)){
    const [before,after,...again]=t.split(confirm);
    return !again.length&&!/\b(?:confirmati|raspundeti|spuneti|trimiteti|acceptati|sunteti de acord|daca doriti|va rog|scrieti|contactati|programare)\b/.test(before)
      &&(!after.trim()||/^(?:pentru transparenta totala, \*?comisionul nostru este de [^.!?]+\.\s*)?(?:va multumesc pentru timpul acordat si astept raspunsul dvs\.)?$/.test(after.trim()));
  }
  const parts=t.split('?');
  if(parts.length!==2 || parts[1].trim()) return false;
  const ask=parts[0].split(/[.!]/).at(-1)?.trim() || '';
  // Only an invitation to this agency. Questions about existing arrangements are never consent.
  return /^(?:(?:sunteti de acord|ati fi de acord|doriti|acceptati) sa colaboram|putem colabora|(?:acceptati|doriti) (?:o colaborare|colaborarea) cu noi|(?:doriti sa colaborati|colaborati) cu noi)(?: (?:pentru|la) (?:vanzarea (?:acestei proprietati|imobilului|apartamentului|casei|proprietatii)(?: dumneavoastra)?|aceasta vanzare))?(?: fara exclusivitate)?$/.test(ask);
}
export function asksCollaboration(text:string) {
  return clearQuestion(text) && !/\b(?:programam|intalnire|inchiriere|chirie|colaborati deja|alta agentie)\b/.test(plainText(text));
}

export type Decision='collaborates'|'does_not_collaborate'|'pending';
export type Rlv='requested'|'review'|'complete'|'partial'|'unavailable'|'refused'|'unreadable'|'other';
export type Context={previous:string;approvedFee?:string;decision?:Decision;sent?:boolean;attachment?:boolean;rlv?:Rlv;
  propertyTitle?:string;address?:OwnerAddress;apartment?:boolean;termsAccepted?:boolean;feeAtProposal?:string;agency?:string;
  clarifications?:number;uploads?:boolean;renewable?:boolean;missing?:string};
export type Action={address?:OwnerAddress;addressComplete?:boolean;termsAccepted?:boolean;requestPlan?:boolean;intent:string;reply:string;decision?:Decision;rlv?:Rlv;contract?:boolean;transfer?:boolean;closed?:boolean;promise?:boolean;renew?:boolean};

export function contractText(ctx:Context) {
  return proposal.replace(terms,(ctx.approvedFee?'Comisionul agenției este de '+ctx.approvedFee+'. ':'')+terms);
}
const affirm=/^(?:da|da,? sunt de acord|sunt de acord|de acord|da,? accept|accept|da,? sigur|da,? va rog|sigur ca da|da,? bineinteles|da,? de acord|da,? putem|da,? accept conditiile|accept conditiile|sunt de acord cu (?:aceste )?conditiile(?: propuse)?|de acord cu aceste conditii)$/;
const explicit=/^(?:da[, ]+)?(?:accept(?:am)? (?:colaborarea|sa colaboram)|(?:sunt|suntem) de acord (?:sa colaboram|cu colaborarea)|(?:doresc|vreau|putem) sa colaboram|putem colabora|colaborez|colaboram)(?: cu (?:voi|dvs|dumneavoastra|agentia dumneavoastra|agentia|agentii))?$/;
export function conversationStep(text:string,ctx:Context):Action|null {
  const t=plainText(text).replace(/^(?:buna ziua|buna seara|buna|salut|buna dimineata)[,!. ]+/,'').replace(/[.!]+$/,'').trim();
  const flag=requiredHandoff(text);
  const yes=ctx.decision==='collaborates',agreed=Boolean(yes&&ctx.sent&&ctx.termsAccepted);
  const direct=asksCollaboration(ctx.previous),askedTerms=ctx.previous.trim().endsWith(termsQuestion)&&ctx.previous.split('?').length===2;
  const askPlan=agreed&&(ctx.previous.includes(requestRLV)||ctx.previous.includes(documentQuestion)||ctx.previous.includes(uploadMarker));
  const stop=(intent:string):Action=>({intent,reply:'',closed:true});
  if(flag==='retragere'||flag==='indisponibil')return stop(flag);
  if(flag==='operator'||flag==='apel')return {intent:flag,reply:'',transfer:true};
  if(ctx.decision==='does_not_collaborate')return stop('închis');
  if(flag==='refuz'||/^(?:nu,? )?(?:nu (?:mai )?(?:colaborez|colaboram|doresc colaborarea|doresc sa colaboram|accept colaborarea|vreau sa colaboram)|renunt la colaborare|m am razgandit,? nu mai colaborez|(?:doresc|prefer|vreau) sa vand (?:direct|singur[a]?|fara agentie))(?:,? (?:va )?multumesc)?$/.test(t)||
     (!yes&&direct&&/^(?:nu|nu,? (?:va )?multumesc|nu sunt de acord|nu sunt interesat[a]?|nu ma intereseaza|nu,? nu ma intereseaza|nu,? nu (?:doresc|vreau)|nu (?:doresc|vreau)(?:,? (?:va )?multumesc)?)$/.test(t)))
    return {intent:'refuz',decision:'does_not_collaborate',closed:true,reply:goodbye};
  if(/\b(?:sunteti|esti|vorbesc cu) (?:un |o )?(?:bot|robot|ai|om|inteligenta artificiala|persoana reala)\b/.test(t))
    return {intent:'identitate',reply:'Sunt Jarvis, asistentul digital al echipei '+(ctx.agency||'Nordia Homes')+'. Dacă preferați, vă pot pune în legătură cu un coleg.'};
  if(/\btva\b/.test(t)&&!ctx.approvedFee?.includes('TVA')||
    /\b(?:negociabil\w*|negociem|negociati|reducere|reduceti|scadeti)\b/.test(t)&&/comision|procent|tarif|%/.test(t+' '+plainText(ctx.previous))||
    /(?:\d\s*%|la suta|doar daca|numai daca|cu conditia|dar numai|accept daca|da,? dar|sunt de acord daca)/.test(t)&&!t.endsWith('?')&&!/^da,? dar fara exclusivitate$/.test(t))
    return {intent:'condiții de discutat',reply:'',transfer:true};
  const hasPlan=/\b(?:rlv\w*|releve\w*|schita|plan(?:ul)?)\b/.test(t);
  const hasFee=/\b(?:comision\w*|procent\w*|tarif\w*|cat percepeti|cat solicitati|cat luati|cat costa|cat platesc|cand platesc|cand se plateste|vand singur|vand eu|platesc inainte|cat va datorez|cum va platesc)\b/.test(t);
  const exclusive=/\bexclusiv\w*/.test(t);
  const signingAsk=flag==='întâlnire'||/\b(?:cand semnam|cum semnam|semnarea|cand semnez|cand se semneaza|unde semnam)\b/.test(t);
  const explainPlan=/\b(?:ce (?:e|este|inseamna) (?:un )?(?:rlv|releveu\w*|plan)|ce document|la ce (?:ajuta|foloseste) releveul)\b/.test(t);
  const unavailable=hasPlan&&/\b(?:nu (?:am|detin|gasesc|pot trimite|il am)|lipseste|nu exista)\b/.test(t);
  const refused=hasPlan&&/\b(?:nu (?:vreau|doresc|accept|trimit|il trimit|va trimit|o trimit)|refuz|prefer sa pastrez)\b/.test(t);
  const promise=/\b(?:maine|poimaine|mai tarziu|peste |luni|marti|miercuri|joi|vineri|sambata|duminica|astazi|azi|la ora |pe \d)/.test(t)&&/\b(?:trimit|atasez|revin|reveniti|scrieti|contactati|dau|vorbim|raspund|transmit|incarc)\b/.test(t);
  const protectedPlan=ctx.rlv==='complete';
  const rlv:Rlv|undefined=protectedPlan?undefined:ctx.attachment?'review':refused?'refused':unavailable?'unavailable':undefined;
  const addr=addressParts(text,ctx.address,ctx.apartment);
  const [first,...rest]=t.split(/[.!]\s+|,\s+(?=cat |ce |care |cand |trimit|nu am |va trimit|adresa|str\.? |strada |bd\.? |bulevardul )/);
  const extra=rest.join(' ');
  const follows=!extra||/^(?:(?:cat (?:este|e)|care (?:este|e)|ce) comisionul?|ce comision (?:aveti|percepeti|solicitati)|ce procent solicitati|cand semnam|trimiteti(?: mi)? (?:draftul|contractul)|(?:va )?trimit (?:rlv|releveul|planul)(?: maine)?|nu am (?:rlv|releveu))\??$/.test(extra)||addr.changed&&!/[?]|\b(?:dar|daca|numai|doar|nu)\b/.test(extra);
  const agrees=follows&&(explicit.test(first)&&(!/^(?:da,? )?colabor(?:ez|am)(?: cu agentii)?$/.test(first)||direct)||direct&&affirm.test(first)&&!first.includes('conditi'));
  const consent=Boolean(yes&&ctx.sent&&!agreed&&askedTerms&&affirm.test(t));
  if(/\b(?:reclamatie|litigiu|succesiune|problema cu actele|avocat|date personale|costurile promovarii|tarif fix|as prefera un apel|sunati|contactat de un agent)\b/.test(t))
    return {intent:'operator',reply:'',transfer:true};
  if(/\b(?:astept aprobarea|sunt plecat|revin cand|dupa ce discut|amanam)\b/.test(t))return {intent:'amânare',reply:'',transfer:true};
  const rate=ctx.approvedFee?'Comisionul agenției este de '+ctx.approvedFee+'. ':'';
  let answer='';
  if(/\b(?:ce anunt|care anunt|care proprietate|ce proprietate|despre ce apartament)\b/.test(t)){
    const title=ctx.propertyTitle?.trim();
    if(!title||title.length>140||/https?:|@|\d{7}|[{}\[\]]|\?/.test(title))return {intent:'identificare proprietate',transfer:true,reply:''};
    answer='Vă scriu în legătură cu anunțul „'+title+'”.';
  }
  if(/\b(?:cum promovati|exemple de colaborari|oferta in scris)\b/.test(t)){
    answer='Vă pot explica aici cum lucrăm. Prezentăm proprietatea cumpărătorilor interesați și îi însoțim la vizionare. '+terms;
    if(t.includes('exemple'))answer='Din respect pentru confidențialitate, nu pot distribui informații despre alți proprietari. '+answer;
  }
  if(/\b(?:pot vinde singur|vand (?:eu|singur)|cumparatorul meu|am deja o agentie|alta agentie)\b/.test(t))
    answer='Da, puteți vinde și pe cont propriu sau prin altă agenție. Dacă găsiți cumpărătorul independent de noi, nu ne datorați comision.';
  if(/\b(?:unde treceti|cum identificati|cum dovediti|cum stiu cine)\b/.test(t))
    answer='În anexa contractului trecem clienții pe care vi-i prezentăm și cu care venim la vizionare. Așa puteți verifica exact pentru cine se aplică înțelegerea.';
  if(!ctx.sent&&/\b(?:verifica|vedea|citi|consult|trimite|trimiteti)\b.*\b(?:draft\w*|proiect\w*|contract\w*)\b/.test(t))
    answer='Sigur. Vă trimitem proiectul spre consultare după ce avem acordul de colaborare și adresa proprietății. Îl puteți citi în liniște înainte de prima vizionare.';
  if(/\b(?:ce servicii|cum (?:lucrati|colaboram)|ce presupune colaborarea|cum functioneaza)\b/.test(t))
    answer='Vă prezentăm cumpărători interesați de proprietate și îi însoțim la vizionare. '+terms;
  if(/\b(?:discutam numai|accept doar|nu doresc fotografii|fara vizite|evaluare|oferta ferma|oferte ferme|cumparator concret|doar cu client|numai cu client)\b/.test(t))
    return {intent:'preferințe de verificat',reply:'',transfer:true};
  if(yes&&/^(?:da,? )?(?:este inca liber|apartamentul se elibereaza|am rezervare|mai este de actualitate|va dau voie sa prezentati|accept colaborarea cu agentia)/.test(t))answer='Vă mulțumesc pentru precizare.';
  if(!yes&&/^(?:da,? )?(?:este inca liber|apartamentul se elibereaza|am rezervare|mai este de actualitate|va dau voie sa prezentati)/.test(t))
    return {intent:'în clarificare',reply:'Vă mulțumesc pentru precizare. '+question};
  if(hasFee||exclusive||/\banexa\b/.test(t)){
    if(hasFee&&!ctx.approvedFee)return {intent:'comision',reply:'',transfer:true};
    if(!answer||exclusive)answer=(hasFee?rate:'')+terms;
    else if(hasFee)answer+=' '+rate+terms;
    if(exclusive&&/fara exclusivitate|nu vreau exclusivitate|nu doresc exclusivitate/.test(t))answer='Sigur, puteți continua să vindeți și pe cont propriu. '+(hasFee?rate:'')+terms;
  }
  if(signingAsk)answer+=(answer?' ':'')+signing;
  if(explainPlan)answer+=(answer?' ':'')+'Releveul este planul locuinței, cu încăperile, dimensiunile și suprafețele lor. Ne ajută să le arătăm cumpărătorilor cum este compartimentată.';
  if(yes&&!ctx.sent&&/^(?:nu|nu,? multumesc|nu vreau|nu doresc|nu acum|nu pot|nu o dau)$/.test(t))
    return {intent:'adresă de clarificat',transfer:true,reply:'Înțeleg. Vă respect alegerea și nu voi insista.'};
  if(yes&&/\b(?:nu (?:va )?(?:dau|trimit|comunic|spun|ofer)|nu vreau sa (?:dau|comunic)|prefer sa nu|doar la vizionare)\b/.test(t)&&(!ctx.sent||t.includes('adres'))&&!hasPlan)
    return {intent:'adresă confidențială',reply:'Înțeleg și vă respect alegerea. Putem discuta mai întâi ce informații vă simțiți confortabil să ne oferiți.',transfer:true};
  if(yes&&ctx.sent&&/(?:link|contract|draft|proiect)/.test(t)&&/(?:expirat|retrimite|din nou|nu (?:pot|merge|se deschide))/.test(t))
    return ctx.renewable?{intent:'link reînnoit',renew:true,reply:'Sigur, găsiți același proiect aici. '+contractMarker+(agreed?'':'\n\n'+termsQuestion)}:{intent:'verifică linkul',transfer:true,reply:''};
  if(yes&&ctx.sent&&addr.changed&&(addr.conflict||/\b(?:corect|gresit|schimbat|de fapt)\b/.test(t)))return {intent:'corecție adresă',reply:'',transfer:true};
  if(yes&&ctx.sent&&!agreed&&((askedTerms&&/^(?:nu|nu,? multumesc|nu sunt de acord|nu accept)$/.test(t))||/nu (?:accept|sunt de acord cu|semnez|vreau sa semnez)/.test(t)))
    return {intent:'condiții neacceptate',transfer:true,reply:'Înțeleg. Vă mulțumesc că mi-ați spus. Ce anume ați dori să lămurim?'};
  if(consent){
    if(!ctx.address||!addr.complete||!ctx.approvedFee||ctx.feeAtProposal!==ctx.approvedFee)return {intent:'verifică termenii',transfer:true,reply:''};
    const known=rlv||ctx.rlv;
    const request=!known;
    return {intent:'condiții acceptate',termsAccepted:true,requestPlan:request,rlv,
      reply:request?'Vă mulțumesc pentru încredere! '+requestRLV+(ctx.uploads?'\n\n'+uploadText:''):
        'Vă mulțumesc pentru confirmare.'+(known==='review'?' Am primit și fișierul. Îl verificăm înainte să vă mai cerem ceva.':'')};
  }
  if(yes&&!ctx.sent&&(affirm.test(t)||/^(?:ok|bine|multumesc|sigur)$/.test(t))&&!addr.changed)return {intent:'adresă incompletă',reply:'Vă mulțumesc. Îmi puteți scrie aici adresa proprietății, inclusiv localitatea și numărul?'};
  const advance=(!yes&&agrees)||(yes&&!ctx.sent&&(addr.changed||ctx.attachment||/^(?:da|bine|ok|multumesc|trimiteti(?: mi)? (?:contractul|draftul))$/.test(t)));
  if(advance){
    if(addr.conflict||addr.changed&&(/\?|\b(?:corectez|gresit|gresita|de fapt|nu este|nu e)\b/.test(t))||/\b(?:daca|cu conditia|dar numai)\b/.test(t))return {intent:'verifică adresa și condițiile',reply:'',transfer:true};
    const evidence={...(!yes?{decision:'collaborates' as const}:{}),rlv,...(addr.changed?{address:addr.parts,addressComplete:addr.complete}:{})};
    if(addr.complete){
      if(!ctx.approvedFee)return {...evidence,intent:'verifică procentul',reply:'',transfer:true};
      return {...evidence,intent:'adresă primită',contract:true,reply:contractText(ctx)};
    }
    const partial=addr.changed||ctx.address;
    const ask=partial?'Ca să avem adresa completă, îmi puteți preciza și '+addr.missing.join(', ')+'?':addressQuestion;
    return {...evidence,intent:yes?'adresă incompletă':'acceptă',reply:(answer?answer+'\n\n':!yes?'Mă bucur că putem colabora. Vă mulțumesc pentru încredere!\n\n':'')+ask};
  }
  if(yes&&ctx.attachment)return {intent:'document',rlv,reply:protectedPlan?'Vă mulțumesc pentru fișierul suplimentar.':'Am primit fișierul, vă mulțumesc.'+(!agreed&&ctx.sent?' '+termsQuestion:' Îl verificăm și vă spunem dacă mai lipsește ceva.')};
  if(yes&&(refused||unavailable||askPlan&&/^(?:nu|nu am|nu il am|nu,? multumesc)$/.test(t)))
    return {intent:'fără RLV',rlv:protectedPlan?undefined:refused?'refused':'unavailable',reply:'Vă mulțumesc că mi-ați spus. Putem continua colaborarea și fără releveu.'+(!ctx.sent?' '+addressQuestion:!agreed?' '+termsQuestion:'')};
  if(promise)return {intent:'revenire promisă',promise:true,reply:'Sigur, vă mulțumesc. Aștept mesajul dumneavoastră.'};
  if(flag==='amânare')return {intent:flag,reply:'',transfer:true};
  if(!agreed&&hasPlan&&/\b(?:partial|incomplet|doar o parte|numai o parte)\b/.test(t))answer='E în regulă dacă aveți doar o parte din releveu. Putem reveni la acest detaliu după ce lămurim condițiile colaborării.';
  if(agreed&&hasPlan&&/\b(?:partial|incomplet|doar o parte|numai o parte)\b/.test(t))return {intent:'RLV parțial',reply:'E în regulă, ne ajută și partea pe care o aveți.'+(ctx.uploads?' '+uploadText:'')};
  if(yes&&!ctx.sent&&/(?:de ce|pentru ce|la ce).*adres/.test(t))answer='Adresa ne ajută să identificăm exact proprietatea și să evităm confuziile cu alte anunțuri din zonă.';
  if(yes&&!ctx.sent&&addr.changed&&/\?|\b(?:daca|nu este|gresit|gresita|nu e|corectez|de fapt)\b/.test(t))return {intent:'verifică adresa',reply:'',transfer:true};
  if(answer)return {intent:exclusive?'exclusivitate':hasFee?'comision':signingAsk?'semnare':explainPlan?'RLV':'detalii',
    reply:answer+(agreed?'':'\n\n'+(!yes?question:ctx.sent?termsQuestion:addressQuestion))};
  if(yes&&ctx.sent&&!agreed&&(/^(?:da|ok|bine|sigur|multumesc|in regula|poate|de acord)$/.test(t)||affirm.test(t)))
    return {intent:'confirmare condiții',reply:'Ca să fiu sigur că am înțeles bine, mă refer la colaborarea fără exclusivitate și la comisionul menționat în proiect. '+termsQuestion};
  if(agreed&&/^(?:da|ok|bine|multumesc|multumim|sigur|in regula|cu placere)$/.test(t))return {intent:'confirmare',reply:''};
  if(!yes&&(flag==='neclar'||/^(?:nu|accept|da,? este disponibil[a]?|este disponibil[a]?|inca valabil|sigur ca da)$/.test(t)||/\b(?:daca|doar cu|cu conditia|numai daca|as colabora|as accepta)\b/.test(t))){
    if((ctx.clarifications||0)>=2)return {intent:'indecis',reply:'Vă mulțumesc. Vă las timp să vă gândiți.'};
    return {intent:'în clarificare',reply:ctx.clarifications||ctx.previous.includes(terms)?'Ce ați dori să lămurim înainte să decideți dacă lucrăm împreună?':terms+' '+question};
  }
  if(ctx.attachment||!t)return {intent:'document',rlv,reply:ctx.attachment?'Am primit fișierul. '+question:'',transfer:!ctx.attachment};
  return null;
}
