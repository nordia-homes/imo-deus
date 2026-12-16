import type {Firestore} from 'firebase-admin/firestore';
import {adminStorage} from '@/firebase/admin';
import {temporaryDownload,readTemporaryPath} from './document-access';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {scanPlan} from './plan-scanner';
import {inspectPlan,planVerdict} from './rlv';

// The scheduled worker exercises synthetic data only. No account or outbound jobs are created.
export async function documentSelfCheck(db:Firestore) {
  const revision=process.env.K_REVISION;
  if(!revision || process.env.APP_BASE_URL!=='https://imodeus.ro')return;
  const ref=db.collection('communicationWorkerProgress').doc('whatChimpDocuments');
  const prev=await ref.get();
  if(prev.get('revision')===revision && (prev.get('ready') || prev.get('attempts')>=3 || prev.get('at')>Date.now()-180000))return;
  const attempts=prev.get('revision')===revision?(prev.get('attempts')||0)+1:1;
  const result={revision,attempts,at:Date.now(),ready:false,samples:false,scanner:false,storage:false,signing:false,plan:false,ocr:false};
  await ref.set(result);
  try{
    const sample=async(kind:string)=>{
      const r=await fetch('https://imodeus.ro/api/communications/whatchimp-demo/'+kind,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!r.ok||!r.headers.get('content-type')?.includes('application/pdf'))throw Error('sample');
      const bytes=Buffer.from(await r.arrayBuffer());
      if(bytes.length>100000 || bytes.subarray(0,5).toString()!=='%PDF-')throw Error('sample');
      return bytes;
    };
    const [plan,draft]=await Promise.all([sample('rlv'),sample('draft')]);result.samples=true;
    await scanPlan(plan,'application/pdf');await scanPlan(draft,'application/pdf');result.scanner=true;
    const file=adminStorage.bucket().file('privateCommunications/diagnostics/collaborationDrafts/'+randomUUID()+'.pdf');
    try{
      await file.save(plan,{resumable:false,preconditionOpts:{ifGenerationMatch:0},metadata:{contentType:'application/pdf',cacheControl:'private, no-store'}});
      try{
        result.storage=(await file.download())[0].equals(plan);
        const url=new URL(await temporaryDownload(file.name,60000));
        if(url.hash){
          const token=decodeURIComponent(url.hash.slice(1));
          const path=readTemporaryPath(token);
          result.signing=path===file.name && (await adminStorage.bucket().file(path).download())[0].equals(plan);
        }else{
          const r=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
          result.signing=r.ok && Buffer.from(await r.arrayBuffer()).equals(plan);
        }
      }finally{await file.delete({ignoreNotFound:true});}
    }catch{ /* The diagnostic never logs signed URLs. */ }
    try{
      const a=await inspectPlan(plan,'application/pdf');
      result.plan=planVerdict(a.assessment,{propertyType:'apartment'}).status==='complete';
    }catch{result.plan=false;}
    const {createCanvas,GlobalFonts}=await import('@napi-rs/canvas');
    GlobalFonts.registerFromPath(path.join(process.cwd(),'public','fonts','manrope','Manrope.ttf'),'ImoDeusOCR');
    const page=createCanvas(850,240),ctx=page.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,850,240);ctx.fillStyle='black';ctx.font='36px ImoDeusOCR, sans-serif';
    ctx.fillText('RELEVEU APARTAMENT',40,70);ctx.fillText('Hol 9,00 mp Camera 15,50 mp Bucatarie',40,165);
    const image=await inspectPlan(page.toBuffer('image/png'),'image/png');
    result.ocr=image.assessment.levels.includes('apartament') && image.assessment.kind!=='plan';
    result.ready=result.storage && result.signing && result.plan && result.ocr && result.scanner;
  }finally{await ref.set({...result,at:Date.now()});}
}
