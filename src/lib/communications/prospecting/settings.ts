import { terms,signing } from './collaboration';
import { z } from 'zod';

export const hourlyLimit = z.number().int().min(1).max(10);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const portal = z.enum(['olx', 'publi24', 'imoradar24']);
export const fields = ['title', 'location', 'price', 'area', 'link'] as const;
export const settingsSchema = z.object({
  agencyName:z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N} .&'-]+$/u).default('Nordia Homes'),
  paused: z.boolean().default(true),
  collect: z.boolean().default(false),
  send: z.boolean().default(false),
  mode: z.enum(['off', 'assisted', 'automatic']).default('off'),
  hourly: hourlyLimit.default(10),
  daily: z.number().int().min(1).max(240).default(30),
  selections: z.union([z.literal(2), z.literal(3)]).default(3),
  start: clock.default('09:00'),
  end: clock.default('19:00'),
  days: z.array(z.number().int().min(0).max(6)).min(1).default([1,2,3,4,5,6,0]),
  maxAgeHours: z.number().int().min(1).max(720).default(48),
  queueHours: z.number().int().min(1).max(720).default(48),
  sources: z.array(portal).min(1).default(portal.options),
  partners: z.array(portal).default([]),
  coverage: z.string().trim().max(500).default(''),
  transaction: z.enum(['all','sale','rent']).default('sale'),
  property: z.enum(['all','apartment','house','land','commercial']).default('all'),
  zones: z.string().trim().max(300).default(''),
  minPrice: z.number().nonnegative().default(0),
  maxPrice: z.number().nonnegative().default(0),
  connectionId: z.string().regex(/^[a-zA-Z0-9_-]{0,160}$/).default(''),
  template: z.string().trim().max(200).default(''),
  language: z.string().trim().max(20).default('ro'),
  variables: z.array(z.enum(fields)).max(20).default([]),
  routing:z.array(z.object({
    uid:z.string().regex(/^[^/]{1,128}$/),zones:z.string().trim().min(1).max(400),
    days:z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start:clock,end:clock,enabled:z.boolean(),
  }).strict()).max(40).default([]),
  agentId: z.string().regex(/^[^/]{0,128}$/).default(''),
  reminders: z.number().int().min(0).max(2).default(0),
  inviteHours: z.number().int().min(1).max(168).default(48),
  undecidedHours: z.number().int().min(1).max(168).default(72),
  planHours: z.number().int().min(1).max(168).default(24),
  inviteReminder: z.string().trim().max(200).default(''),
  planReminder: z.string().trim().max(200).default(''),
  reopenTemplate: z.string().trim().max(200).default(''),
  uploads:z.boolean().default(false),
  vision:z.boolean().default(false),
  historyZone:z.enum(['Europe/Bucharest','UTC']).default('Europe/Bucharest'),
  delay: z.number().int().min(15).max(30).default(20),
  personality: z.string().max(1500).default('Scrie firesc, cald și concis în română, din partea echipei. Răspunde întâi la întrebarea proprietarului.'),
  approvedFee: z.string().trim().max(40).default('').refine(value=>{
    if(!value) return true;
    const match=/^(\d{1,7}(?:[.,]\d{1,2})?)\s*(%|EUR|RON)(?: (?:\+ TVA|TVA inclus))?$/.exec(value);
    if(!match) return false;
    const amount=Number(match[1].replace(',','.'));
    return amount>0 && (match[2]!=='%' || amount<=100);
  },'Comisionul trebuie să fie o valoare pozitivă în %, EUR sau RON. Poți preciza + TVA sau TVA inclus.'),
  knowledge: z.string().max(8000).default(terms+' '+signing),
  faq: z.string().max(5000).default(''),
  objections: z.string().max(5000).default(''),
  examples: z.string().max(5000).default(''),
}).strict().superRefine((s, ctx) => {
  const fail = (message: string) => ctx.addIssue({code: 'custom', message});
  if (s.routing.some(r=>r.start>=r.end || !/[a-z0-9ăâîșț]/i.test(r.zones))) fail('Completează zonele și programul fiecărui agent.');
  if (s.vision && !s.uploads) fail('Activează încărcarea privată înainte de analiza documentelor.');
  if (s.start >= s.end) fail('Ora de încheiere trebuie să fie după ora de început.');
  if (s.maxPrice && s.minPrice > s.maxPrice) fail('Interval de preț invalid.');
  if (s.partners.length && !s.coverage) fail('Precizează categoriile acoperite și referința acordului prin partener.');
  if (s.send && s.transaction!=='sale') fail('Pentru invitații de colaborare selectează tranzacția Vânzare.');
  if (s.send && (!s.connectionId || !s.template || !s.language)) fail('Selectează conexiunea și șablonul pentru expediere.');
  if (s.mode === 'automatic' && !s.knowledge.trim()) fail('Completează informațiile aprobate ale agenției.');
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults = settingsSchema.parse({});
export type Slot = { at: number; uid: string; jobId: string };

export function quota(slots: Slot[], hourly: number, uid: string, personal: number, now: number) {
  const active = slots.filter(s => s.at > now - 3600000).sort((a,b) => a.at - b.at);
  const own = active.filter(s => s.uid === uid);
  const available = Math.max(0, Math.min(hourly - active.length, personal - own.length));
  const next = Math.max(now,
    active.length >= hourly ? active[active.length - hourly].at + 3600000 : 0,
    own.length >= personal ? own[own.length - personal].at + 3600000 : 0);
  return { active, available, next, used: active.length, own: own.length };
}
export function localTime(now: number) {
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Bucharest', year:'numeric',
    month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(now);
  return { date: parts.slice(0,10), time: parts.slice(-5), day: new Date(parts.slice(0,10)+'T12:00Z').getUTCDay() };
}
export function inSchedule(s: Settings, now: number) {
  const {day, time} = localTime(now);
  return s.days.includes(day) && time >= s.start && time < s.end;
}
