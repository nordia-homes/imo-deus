import {describe,it,expect} from 'vitest';
import {conversationStep as step,question,addressQuestion,contractText,termsQuestion,goodbye,requestRLV,terms,signing,type Context} from '../prospecting/collaboration';
import {addressParts} from '../prospecting/owner-address';
import {practiceCases} from '../prospecting/academy';
import {followPlan} from '../prospecting/follow';
import {defaults} from '../prospecting/settings';

const invite:Context={previous:question,approvedFee:'2%',uploads:true,apartment:true};
const address:Context={...invite,previous:addressQuestion,decision:'collaborates'};
const conditions:Context={...address,sent:true,feeAtProposal:'2%',address:addressParts('Iași, Strada Unirii nr. 7, ap. 3').parts,previous:contractText(address)};
const plan:Context={...conditions,termsAccepted:true,previous:requestRLV,rlv:'requested'};
describe('Romanian owner conversation',()=>{
  it('audits all 250 practice situations at four stages and disallows premature requests',()=>{
    expect(practiceCases).toHaveLength(250);
    for(const context of [invite,address,conditions,plan])for(const x of practiceCases){
      const action=step(x.text,{...context,propertyTitle:x.property});
      if(!action)continue;
      expect(action.contract,x.text).toBeFalsy();
      expect(action.requestPlan,x.text).toBeFalsy();
      expect(action.reply).not.toContain('[DRAFT_PDF]');
      if(context!==plan)expect(action.reply).not.toContain('[RLV_UPLOAD]');
      if(action.decision==='collaborates')expect(x.text).toBe('Accept colaborarea cu agenția.');
      if(action.decision==='does_not_collaborate')expect(action.reply).toBe(goodbye);
      if(action.intent==='retragere')expect(action.reply).toBe('');
      expect(action.reply.length).toBeLessThanOrEqual(1200);
    }
  });
  it('collects fragments without inventing fields and asks only for the missing part',()=>{
    const first=step('București, str. Lalelelor nr. 32, bl. A',address)!;
    expect(first.addressComplete).toBe(false);expect(first.reply).toContain('numărul apartamentului');
    expect(first.reply).not.toContain('localitatea');
    const next=step('Scara 2, ap. 34',{...address,address:first.address})!;
    expect(next.addressComplete).toBe(true);expect(next.contract).toBe(true);
    for(const part of ['2%',terms,signing,termsQuestion,'[DRAFT_PDF]'])expect(next.reply).toContain(part);
    expect(next.reply).not.toContain('RLV');
    expect(step('De fapt, nr. 45',{...address,address:first.address})?.transfer).toBe(true);
    expect(step('Nu vă dau adresa',address)?.decision).toBeUndefined();
    expect(step('Nu colaborez cu agenții',address)?.reply).toBe(goodbye);
    expect(addressParts('Str. 1 Decembrie 1918 nr. 17, Iași, ap. 43').parts.street).toContain('1918');
    const noNumber=step('Iași, Strada Unirii, ap. nr. 3',address)!;
    expect(noNumber.address?.number).toBeUndefined();
    expect(noNumber.address?.unit).toBe('3');
    expect(noNumber.contract).toBeFalsy();
    expect(noNumber.reply).toContain('numărul străzii');
    expect(addressParts('Strada Brașov nr. 40, ap. 1').complete).toBe(false);
  });
  it('keeps acceptance specific to the last question and supports a question with consent',()=>{
    const r=step('Da, colaborez. Cât este comisionul?',invite)!;
    expect(r.decision).toBe('collaborates');expect(r.reply).toContain('2%');expect(r.reply).toContain(addressQuestion);
    expect(r.contract).toBeFalsy();
    for(const t of ['Da, dar numai după ce discut cu soția.','Da, este disponibil.','STOP','Poate','Cu cât vindeți?','Nu vreau exclusivitate.','Da, dacă aveți cumpărător','Accept doar cu 1%'])expect(step(t,invite)?.decision).toBeUndefined();
    for(const t of ['Nu','Nu, mulțumesc!','Nu, nu doresc.','Nu vreau să colaborez','Doresc să vând direct.'])expect(step(t,invite)?.reply).toBe(goodbye);
    expect(step('Da, dar fără exclusivitate.',invite)?.reply).toContain(question);
    expect(step('Vreau să înțeleg ce servicii oferiți.',invite)?.reply).toContain('cumpărători');
    expect(step('Nu, mulțumesc! Nu mai scrieți.',invite)?.reply).toBe('');
    expect(step('Da',{...conditions,previous:'Ați primit documentul?'})?.requestPlan).toBeFalsy();
    expect(step('Da',{...conditions,feeAtProposal:'3%'})?.transfer).toBe(true);
    expect(step('Da',{...conditions,address:undefined})?.requestPlan).toBeFalsy();
    expect(step('Nu',conditions)?.decision).toBeUndefined();
    expect(step('Nu',conditions)?.transfer).toBe(true);
    expect(step('Da, sunt de acord.',conditions)).toMatchObject({termsAccepted:true,requestPlan:true,reply:expect.stringContaining('[RLV_UPLOAD]')});
    expect(step('Da',{...conditions,attachment:true})?.requestPlan).toBe(false);
    expect(step('Da',plan)?.requestPlan).toBeFalsy();
    expect(step('Nu',plan)?.rlv).toBe('unavailable');
    expect(step('Nu trimit releveul',plan)?.decision).toBeUndefined();
    expect(step('Sunteți un robot?',plan)?.reply).toContain('digital');
  });
  it('blocks plan reminders without all evidence and checks scoped objections',()=>{
    const row={state:'read',acceptedAt:'2026-03-26T14:00:00Z',consent:true,contractStatus:'delivered',contractSentAt:'2026-03-26T15:00:00Z',decision:'collaborates',rlv:'requested'};
    expect(followPlan(row,{...defaults,mode:'automatic',send:true,paused:false,reminders:2})).toBeNull();
    for(const t of ['Pot vinde singur între timp?','Am deja o agenție.','Când semnăm?','Când plătesc?','Ce este un RLV?']){
      const r=step(t,conditions)!;expect(r.reply).toContain(termsQuestion);expect(r.requestPlan).toBeFalsy();
    }
  });
});
