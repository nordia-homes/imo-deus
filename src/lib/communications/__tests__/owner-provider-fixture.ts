import {beforeEach,afterEach,vi} from 'vitest';
import {OwnerClient} from '../prospecting/owner-client';
import {addressQuestion} from '../prospecting/collaboration';
beforeEach(()=>{
  vi.spyOn(OwnerClient.prototype,'respond').mockImplementation(async ({task,payload})=>{
    const quote=String(payload.latest).slice(0,200);
    const reply=payload.stage==='adresă'?addressQuestion:payload.stage==='proiect'?'Vă mulțumesc pentru adresă. Vă las aici proiectul contractului, ca să îl puteți citi pe îndelete.':
      payload.stage==='releveu'?'Vă mulțumesc pentru confirmare.':'Mulțumesc pentru mesaj.';
    return {text:task==='review'?'OK':JSON.stringify({intent:'acceptă',summary:'Exemplu sintetic',quote,reply}),status:'completed',calls:[],usage:{inputTokens:80,cachedTokens:0,outputTokens:24,cacheWriteTokens:0}};
  });
});
afterEach(()=>vi.restoreAllMocks());
