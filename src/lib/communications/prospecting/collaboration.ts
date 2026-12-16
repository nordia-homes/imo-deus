import { plainText, requiredHandoff } from './guards';

export const contractMarker='[DRAFT_PDF]';
export const terms='Nu solicităm exclusivitate. Comisionul se achită numai la vânzarea finală și numai dacă proprietatea se vinde unui client pe care vi l-am prezentat noi, pe care l-am trecut în anexa contractului și cu care am fost la vizionarea proprietății.';
export const signing='Semnăm contractul la prima vizionare cu un client prezentat de noi. Nu este nevoie de o întâlnire separată.';
export const requestRLV='Ne puteți trimite aici releveul proprietății (RLV), complet dacă se poate? Dacă aveți doar o parte, ne ajută și aceea.';
export const question='Sunteți de acord să colaborăm pentru vânzarea acestei proprietăți?';
export const testTemplateName='nordia_test_colaborare_ro';
export function campaignTemplates(agency='Nordia Homes'){
  const intro='Bună ziua! Sunt Jarvis, asistentul virtual al agenției '+agency+'. ';
  return [
    {key:'test',name:testTemplateName,label:'Test izolat',body:intro+'Acesta este un test pentru o proprietate fictivă. '+question},
    {key:'template',name:'nordia_colaborare_ro',label:'Solicitare de colaborare',body:intro+'Vă scriu în legătură cu proprietatea pe care o aveți la vânzare. Nu solicităm exclusivitate. Dacă nu mai doriți mesaje, puteți scrie STOP. '+question},
    {key:'inviteReminder',name:'nordia_revenire_ro',label:'Revenire la invitație',body:'Bună ziua! Revin din partea agenției '+agency+' în legătură cu anunțul dumneavoastră. Dacă nu mai doriți mesaje, puteți scrie STOP. '+question},
    {key:'planReminder',name:'nordia_releveu_ro',label:'Revenire pentru RLV',body:'Revin în legătură cu planul locuinței. '+documentQuestion+' Dacă nu îl aveți, ne puteți spune aici.'},
    {key:'reopenTemplate',name:'nordia_reluare_ro',label:'Reluarea discuției',body:reopenQuestion},
  ] as const;
}
export const invitation='Bună ziua! Vă contactăm în legătură cu anunțul „{{1}}”. Nu solicităm exclusivitate. '+question;
export const proposal='Vă mulțumim pentru acord! Vă trimitem spre consultare draftul contractului de colaborare.\n'+contractMarker+'\n\n'+terms+'\n\n'+signing+'\n\n'+requestRLV;

export const uploadMarker='[RLV_UPLOAD]';
export const uploadText='Puteți încărca planul în siguranță aici: '+uploadMarker;
export const documentQuestion='Ne puteți trimite releveul proprietății?';
export const reopenQuestion='Putem continua aici discuția despre documentele pentru colaborare?';

export function clearQuestion(text:string) {
  const parts=plainText(text).split('?');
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
  clarifications?:number;uploads?:boolean;renewable?:boolean;missing?:string};
export type Action={intent:string;reply:string;decision?:Decision;rlv?:Rlv;contract?:boolean;transfer?:boolean;closed?:boolean;promise?:boolean;renew?:boolean};

export function contractText(ctx:Context) {
  const received=ctx.attachment || ctx.rlv==='review' || ctx.rlv==='complete';
  const ask=received?'Am primit fișierul, mulțumim.':ctx.rlv==='refused'||ctx.rlv==='unavailable'?'':requestRLV;
  return proposal.replace(requestRLV,ask+(ctx.uploads && ask===requestRLV?'\n'+uploadText:''))
    .replace(terms,(ctx.approvedFee?'Comisionul este de '+ctx.approvedFee+'. ':'')+terms).trim();
}

export function conversationStep(text:string,ctx:Context):Action|null {
  const t=plainText(text).replace(/[.!]+$/,'').trim();
  const yes=ctx.decision==='collaborates';
  const flag=requiredHandoff(text);
  const stop=(intent:string):Action=>({intent,reply:'',closed:true});
  if(flag==='retragere') return stop(flag);
  if(flag==='operator'||flag==='apel') return {intent:flag,reply:'',transfer:true};
  if(flag==='indisponibil') return stop(flag);
  const direct=clearQuestion(ctx.previous);
  if(flag==='refuz' || /^(?:(?:nu,? )?nu (?:mai )?colaborez|nu colaboram|nu doresc colaborarea|nu mai doresc sa colaboram|nu accept colaborarea|renunt la colaborare|m am razgandit,? nu mai colaborez|nu doresc sa colaboram)$/.test(t) ||
     (!yes && direct && /^(?:nu|nu,? multumesc|nu sunt de acord|nu sunt interesat[a]?|nu ma intereseaza)$/.test(t)))
    return {...stop('refuz'),decision:'does_not_collaborate'};
  if(/\btva\b/.test(t) && !ctx.approvedFee?.includes('TVA'))
    return {intent:'comision',reply:'',transfer:true};
  if(/\b(?:negociabil\w*|negociem|negociati|reducere|reduceti|scadeti)\b/.test(t) &&
      (/\b(?:comision\w*|procent\w*|tarif\w*)\b|%/.test(t) || /\bcomision\w*\b/.test(plainText(ctx.previous))))
    return {intent:'comision',reply:'',transfer:true};
  const prompt=yes?'':' '+question;
  const hasPlan=/\b(?:rlv\w*|releve\w*|schita|plan(?:ul)?|document\w*)\b/.test(t);
  const askPlan=ctx.previous.includes(requestRLV)||ctx.previous.includes(documentQuestion)||ctx.previous.includes(uploadMarker);
  const hasFee=/\b(?:comision\w*|procent\w*|tarif\w*|cat percepeti|cat solicitati|cat luati)\b/.test(t);
  const feeQuestion=hasFee && (/\b(?:cat|procent\w*|valoare\w*|tarif\w*|care e|care este|ce|cati|tva)\b/.test(t) ||
    /^(?:comision(?:ul)?|tarif(?:ul)?)\s*\?$/.test(t));
  const explicit=/^(?:da[, ]+)?(?:accept(?:am)? (?:colaborarea|sa colaboram)|(?:sunt|suntem) de acord (?:sa colaboram|cu colaborarea)|(?:doresc|vreau|putem) sa colaboram|colaborez|colaboram)(?: cu (?:voi|dvs|dumneavoastra|agentia dumneavoastra|agentia))?$/;
  const affirmative=/^(?:da|da,? sunt de acord|sunt de acord|de acord|da,? accept|accept|da,? sigur|da,? va rog)$/;
  const [first,...rest]=t.split(/[.!]\s+|,\s+(?=cat |ce procent|trimit|nu am |va trimit)/);
  const extra=rest.join(' ');
  const follows= !extra || /^(?:(?:cat (?:este|e)|care (?:este|e)) comisionul|ce procent solicitati|cand semnam|trimiteti(?: mi)? (?:draftul|contractul)|(?:va )?trimit (?:rlv|releveul|planul)(?: maine)?|nu am (?:rlv|releveu))\??$/.test(extra);
  const bare=/^(?:da,? )?colabor(?:ez|am)(?: cu agentii)?$/.test(first);
  const accepts=follows && ((explicit.test(first) && (!bare || direct)) || (direct && affirmative.test(first)));
  const unavailable=hasPlan && /\b(?:nu (?:am|detin|gasesc|pot trimite|il am)|lipseste|nu exista)\b/.test(t);
  const refused=hasPlan && /\b(?:nu (?:vreau|doresc|accept|trimit|il trimit|va trimit|o trimit)|refuz|prefer sa pastrez)\b/.test(t);
  const promise=/\b(?:maine|poimaine|mai tarziu|peste |luni|marti|miercuri|joi|vineri|sambata|duminica|astazi|azi|la ora |pe \d)/.test(t) &&
    /\b(?:trimit|atasez|revin|reveniti|scrieti|contactati|dau|vorbim|raspund|transmit|incarc)\b/.test(t);
  const protectedPlan=ctx.rlv==='complete';
  const rlv=protectedPlan?undefined:ctx.attachment?'review':refused?'refused':unavailable?'unavailable':undefined;
  if((accepts || (yes && !ctx.sent && /^(?:trimite(?:ti)?(?: mi)? (?:draftul|contractul)|da,? va rog|multumesc|ok|da)$/.test(t))) && !ctx.sent) {
    return {intent:'acceptă',...(!yes?{decision:'collaborates' as const}:{}),contract:true,rlv,promise,
      reply:contractText({...ctx,rlv:rlv||ctx.rlv}),transfer:feeQuestion&&!ctx.approvedFee};
  }
  if(yes && ctx.attachment) return {intent:'document',rlv,reply:protectedPlan?'Mulțumim pentru fișierul suplimentar.':
    'Mulțumim, am primit fișierul. Îl vom verifica pentru a vedea dacă avem releveul complet.'};
  if(yes && (refused || unavailable || (askPlan && /^(?:nu|nu am|nu il am|nu,? multumesc)$/.test(t))))
    return {intent:'fără RLV',rlv:protectedPlan?undefined:refused?'refused':'unavailable',reply:'Mulțumim pentru precizare. Putem continua colaborarea și fără releveu.'};
  if(promise && !ctx.attachment) return {intent:'revenire promisă',promise:true,reply:'Mulțumim, am notat. Așteptăm mesajul dumneavoastră.'};
  if(flag==='amânare') return {intent:flag,reply:'',transfer:true};
  if(yes && ctx.sent && /(?:link|contract|draft)/.test(t) && /(?:expirat|retrimite|din nou|nu (?:pot|merge|se deschide))/.test(t))
    return ctx.renewable?{intent:'link reînnoit',renew:true,reply:'Puteți consulta același draft aici: '+contractMarker}:{intent:'verifică linkul',transfer:true,reply:''};
  if(yes && ctx.sent && hasPlan && /\b(?:partial|incomplet|doar o parte)\b/.test(t))
    return {intent:'RLV parțial',reply:'Este în regulă. Trimiteți, vă rog, partea pe care o aveți.'+(ctx.uploads?' '+uploadText:'')};
  if(flag==='întâlnire') return {intent:'semnare',reply:signing+prompt};
  if(yes && ctx.sent && (accepts || /^(?:da|ok|bine|multumesc|multumim|sigur|in regula)$/.test(t)))
    return {intent:'confirmare',reply:''};
  if(feeQuestion) {
    if(ctx.approvedFee) return {intent:'comision',reply:'Comisionul este de '+ctx.approvedFee+'. '+terms+prompt};
    return {intent:'comision',reply:terms+' Pentru valoarea exactă a comisionului, vă punem în legătură cu agentul responsabil.',transfer:true};
  }
  if(hasFee || /\b(?:exclusiv\w*|cand platesc|cand se plateste|vand singur|vand eu)\b/.test(t))
    return {intent:t.includes('exclusiv')?'exclusivitate':'comision',reply:terms+prompt};
  if(/\b(?:cand semnam|cum semnam|semnarea|cand semnez)\b/.test(t)) return {intent:'semnare',reply:signing+prompt};
  if(!yes && (flag==='neclar' || /^(?:nu|accept|da,? este disponibil[a]?|este disponibil[a]?|inca valabil|sigur ca da)$/.test(t) ||
     /\b(?:daca|doar cu|cu conditia|numai daca|as colabora|as accepta)\b/.test(t))) {
    if((ctx.clarifications||0)>=2) return {intent:'indecis',reply:'Mulțumim. Vă lăsăm timp de gândire.'};
    return {intent:'în clarificare',reply:ctx.clarifications || ctx.previous.includes(terms)?
      'Ce anume ați dori să lămurim înainte să decideți dacă lucrăm împreună?':terms+' '+question};
  }
  if(yes && /\b(?:ce (?:e|este|inseamna) (?:un )?(?:rlv|releveul)|ce document)\b/.test(t))
    return {intent:'RLV',reply:'Releveul este planul proprietății cu încăperile, dimensiunile și suprafețele lor. Ne ajută planul complet, dacă îl aveți.'};
  if(ctx.attachment || !t) return {intent:'document',rlv,reply:ctx.attachment?'Am primit fișierul. '+question:'',transfer:!ctx.attachment};
  return null;
}
