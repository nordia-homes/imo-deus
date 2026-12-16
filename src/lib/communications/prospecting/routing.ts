import type { DocumentData } from 'firebase-admin/firestore';
import { localTime, type Settings } from './settings';

export function activeMember(profile:DocumentData | undefined,agencyId:string) {
  return profile?.agencyId===agencyId && ['admin','agent'].includes(profile.role) &&
    profile.disabled!==true && profile.isActive!==false && !['disabled','suspended','inactive'].includes(profile.status);
}

function normalized(text:string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
}

export function assignAgent(s:Settings,location:string,now:number,active:Set<string>,last:string[],owner:string|null) {
  if(owner) return active.has(owner) ? {uid:owner,assignment:'Rezervare CRM existentă'} : null;
  const place=' '+normalized(location)+' ';
  const rules=s.routing.flatMap(rule=>rule.zones.split(',').map(zone=>({rule,zone:zone.trim(),key:normalized(zone)})))
    .filter(r=>r.key && place.includes(' '+r.key+' '));
  if(!rules.length) return active.has(s.agentId) ? {uid:s.agentId,assignment:'Responsabil implicit'} : null;
  const {time,day}=localTime(now);
  const available=rules.filter(({rule})=>active.has(rule.uid) && rule.enabled && rule.days.includes(day) &&
    rule.start<=time && time<rule.end);
  available.sort((a,b)=>b.key.length-a.key.length || last.indexOf(a.rule.uid)-last.indexOf(b.rule.uid));
  const selected=available[0];
  return selected ? {uid:selected.rule.uid,assignment:'Zonă · '+selected.zone} : null;
}
