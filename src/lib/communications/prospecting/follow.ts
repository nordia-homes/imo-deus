import type {DocumentData} from 'firebase-admin/firestore';
import { bucharestLocalToIso } from '@/lib/bucharest-time';
import { plainText } from './guards';
import { localTime, type Settings } from './settings';
import { asksCollaboration, documentQuestion, question, reopenQuestion } from './collaboration';

export type FollowKind='invite'|'plan'|'reopen';
export const reminderCopy={
  invite:'Revin în legătură cu anunțul dumneavoastră. '+question,
  plan:'Revin în legătură cu planul locuinței. '+documentQuestion+' Dacă nu îl aveți, ne puteți spune aici.',
  reopen:reopenQuestion,
};
export function validReminder(kind:FollowKind,text:string) {
  return kind==='invite' ? asksCollaboration(text) : text.trim()===reminderCopy[kind];
}
export function promiseDate(text:string,at:number) {
  const t=plainText(text);
  const local=localTime(at), day=86400000;
  const time=/\b(?:ora|la|dupa) (\d{1,2})(?::(\d\d))?\b/.exec(t);
  const hour=time?time[1].padStart(2,'0')+':'+(time[2]||'00'):'11:00';
  const date=/\bpe (\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\b/.exec(t);
  const week=['duminica','luni','marti','miercuri','joi','vineri','sambata'].findIndex(d=>new RegExp('\\b'+d+'\\b').test(t));
  const later=/\bpeste (o|doua|trei|\d+) (zile|zi|saptaman\w*|ore|ora)\b/.exec(t);
  let days=0;
  if(date) {
    const suffix='-'+date[2].padStart(2,'0')+'-'+date[1].padStart(2,'0');
    let year=Number(date[3]||local.date.slice(0,4));
    if(!date[3] && year+suffix<local.date)year++;
    const iso=bucharestLocalToIso(year+suffix,hour);
    return iso && Date.parse(iso)>at?Date.parse(iso):null;
  }
  if(later){
    const count=Number(later[1]) || (later[1]==='o'?1:later[1]==='doua'?2:3);
    if(count>365)return null;
    if(later[2].startsWith('or'))return at+count*3600000;
    days=count*(later[2].startsWith('saptaman')?7:1);
  } else if(t.includes('poimaine'))days=2;
  else if(t.includes('maine'))days=1;
  else if(week>=0)days=(week-local.day+7)%7 || 7;
  else if(t.includes('mai tarziu'))return at+4*3600000;
  else if(!time && !/\b(?:azi|astazi)\b/.test(t))return null;
  const target=new Date(Date.parse(local.date+'T12:00Z')+day*days).toISOString().slice(0,10);
  const iso=bucharestLocalToIso(target,time||days?hour:'18:00');
  return iso && Date.parse(iso)>at?Date.parse(iso):null;
}

export function followPlan(row:DocumentData,s:Settings,expired=false) {
  if(!s.send || s.mode!=='automatic' || s.paused || !s.reminders || row.excluded || row.paused || row.closed ||
    row.human || row.consent!==true || row.decision==='does_not_collaborate' || row.pendingDocument ||
    ['failed','unknown'].includes(row.contractStatus) || ['complete','refused','unavailable','review'].includes(row.rlv) ||
    !['delivered','read'].includes(row.state) || (row.followCount||0)>=s.reminders) return null;
  const kind:FollowKind=expired?'reopen':row.decision==='collaborates'?'plan':'invite';
  if(row.decision==='collaborates'&&(!row.termsAcceptedAt||!row.addressComplete||!row.planRequestedAt))return null;
  if(kind==='plan' && (!row.contractSentAt || !['delivered','read'].includes(row.contractStatus)))return null;
  if(expired && row.reopenedFor===row.replyId)return null;
  const origin=Math.max(Date.parse(row.acceptedAt)||0,Date.parse(row.contractSentAt)||0,
    Date.parse(row.lastResponseAt)||0,Date.parse(row.lastFollowAt)||0,Date.parse(row.rlvAt)||0,Date.parse(row.lastOwnerAt)||0);
  const hours=kind==='plan'?s.planHours:row.lastReply?s.undecidedHours:s.inviteHours;
  const due=Number(row.promisedFor)|| (expired?origin:origin+hours*3600000);
  const template=kind==='plan'?s.planReminder:kind==='invite'?s.inviteReminder:s.reopenTemplate;
  return {kind,due,template,copy:reminderCopy[kind]};
}

export function memoryFacts(text:string,at:string,source:string,previous:DocumentData={},intent:string) {
  const t=plainText(text),next={...previous};
  const topics:Record<string,RegExp>={
    availability:/\b(disponibil\w*|valabil|vandut|eliber\w*)\b/, price:/\b(pret\w*|euro|eur|lei|ron|negociabil\w*)\b/,
    agencies:/\b(agentii|agentie|intermediar\w*)\b/, fee:/\b(comision\w*|procent\w*)\b/,
    conditions:/\b(daca|conditi\w*|exclusiv\w*|numai|doar)\b/, promise:/\b(trimit|revin|maine|reveniti|mai tarziu)\b/,
    documents:/\b(rlv|releve\w*|planul|schita|contract\w*)\b/,
  };
  for(const [key,re] of Object.entries(topics))if(re.test(t))next[key]={text:text.slice(0,350),at,source,intent};
  return next;
}

export function stage(r:DocumentData) {
  if(r.closed || r.excluded || r.decision==='does_not_collaborate')return 'closed';
  if(r.human || r.blocked || r.rlv==='review' || ['failed','unknown'].includes(r.contractStatus) ||
    ['failed','unknown'].includes(r.replyState) || ['failed','unknown'].includes(r.state))return 'attention';
  if(r.decision==='collaborates'){
    if(r.addressComplete && r.termsAcceptedAt && r.rlv==='complete' && ['delivered','read'].includes(r.contractStatus))return 'ready';
    if(['refused','unavailable'].includes(r.rlv))return 'without';
    return 'documents';
  }
  return r.acceptedAt?'active':'selected';
}
