import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createCanvas,loadImage,type Canvas} from '@napi-rs/canvas';
import {createWorker,OEM,PSM} from 'tesseract.js';
import {plainText} from './guards';

// Only derived features, never the OCR transcript, are persisted or sent to the conversational model.
export function classifyPlan(raw:string,lines:number,clipped:boolean,quality:number) {
  const text=plainText(raw).replace(/²/g,'2');
  const rooms=new Set(text.match(/\b(?:bucatarie|camera|baie|living|dormitor|sufragerie|hol|balcon|terasa|debara|logie|vestibul|garaj|dressing|birou)\b/g)||[]);
  const dims=text.match(/\b\d{1,3}[.,]\d{1,2}\s*(?:mp|m2|m\b)?/g)||[];
  const header=/\b(?:releve\w*|rlv|plan(?:ul)? (?:apartament|nivel|parter|etaj)|suprafata utila)\b/.test(text);
  const levels:string[]=[];
  for(const key of ['subsol','demisol','parter','mansarda'])if(new RegExp('\\b'+key+'\\b').test(text))levels.push(key==='mansarda'?'mansardă':key);
  for(const match of text.matchAll(/\betaj(?:ul)?\s*(iii|ii|i|[123])\b/g))levels.push('etaj '+(Number(match[1])||match[1].length));
  if(/\b(?:apartament\w*|garsoniera)\b/.test(text))levels.push('apartament');
  const legible=quality>=60 && text.length>=35;
  const drawing=lines>=8;
  const dimensions=dims.length>=3 && /\b(?:mp|m2|suprafat\w*)\b/.test(text);
  const kind=!legible?'unreadable':drawing && (header || rooms.size>=3)?'plan':!drawing && !header && rooms.size===0?'other':'uncertain';
  const whole=rooms.size>=3 && !clipped && drawing && header;
  return {kind,whole,dimensions,levels:[...new Set(levels)],
    missing:clipped?'margini':!dimensions?'dimensiuni':!whole?'camere':'none',
    confidence:kind==='uncertain'?0.5:kind==='plan' && (!header || quality<75)?0.8:0.95};
}

function geometry(canvas:Canvas){
  const w=canvas.width,h=canvas.height;
  const rgba=canvas.getContext('2d').getImageData(0,0,w,h).data;
  let lines=0,border=0,axes=0;
  // Count separated long dark runs along both axes. Marginal ink flags possible cropping.
  for(const vertical of [false,true]){
    const rows=vertical?w:h,cols=vertical?h:w;
    let last=-20,axisLines=0;
    for(let i=0;i<rows;i++){
      let run=0,longest=0;
      for(let j=0;j<cols;j++){
        const k=(vertical?j*w+i:i*w+j)*4;
        const ink=rgba[k+3]>100 && rgba[k]+rgba[k+1]+rgba[k+2]<400;
        if(ink && (i<3 || i>=rows-3))border++;
        run=ink?run+1:0;
        if(run>longest)longest=run;
      }
      if(longest>Math.max(cols*0.10,Math.max(w,h)*0.065) && i-last>Math.max(4,rows*0.008)){lines++;axisLines++;last=i;}
    }
    if(axisLines>=2)axes++;
  }
  return {lines:axes===2?lines:0,clipped:border>(w+h)*0.03};
}

export async function readFloorPlan(bytes:Buffer,mime:string){
  let worker:Awaited<ReturnType<typeof createWorker>>|undefined;
  const pages:ReturnType<typeof classifyPlan>[]=[];
  const inspect=async(canvas:Canvas,embedded='')=>{
    const {lines,clipped}=geometry(canvas);
    let text=embedded,quality=100;
    if(text.length<70){
      worker??=await createWorker('ron',OEM.LSTM_ONLY,{
        langPath:path.join(process.cwd(),'node_modules','@tesseract.js-data','ron','4.0.0_best_int'),
        cacheMethod:'none',gzip:true,logger:()=>{},errorHandler:()=>{},
      });
      await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{
        const {data}=await Promise.race([worker.recognize(canvas.toBuffer('image/png')),new Promise<never>((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('OCR timeout')),20000);
        })]);
        text=data.text;quality=data.confidence;
      }finally{clearTimeout(timer);}
    }
    pages.push(classifyPlan(text,lines,clipped,quality));
  };
  try{
    if(mime==='application/pdf'){
      // PDF.js resolves its native canvas package from import.meta.url. The build directory
      // does not exist in App Hosting's runtime, so load the deployed module via Node.
      const moduleUrl=pathToFileURL(path.join(process.cwd(),'node_modules','pdfjs-dist','legacy','build','pdf.mjs')).href;
      const pdfjs:typeof import('pdfjs-dist/legacy/build/pdf.mjs')=await import(/* webpackIgnore: true */ /* @vite-ignore */ moduleUrl);
      pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(path.join(process.cwd(),'node_modules','pdfjs-dist','legacy','build','pdf.worker.mjs')).href;
      const task=pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:true,maxImageSize:25000000,standardFontDataUrl:path.join(process.cwd(),'node_modules','pdfjs-dist','standard_fonts')+'/'});
      try{
        const pdf=await task.promise;
        if(pdf.numPages>6)throw new Error('Prea multe pagini pentru analiza automată.');
        for(let i=1;i<=pdf.numPages;i++){
          const page=await pdf.getPage(i);
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:1800/Math.max(base.width,base.height)});
          const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
          await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport}).promise;
          const text=(await page.getTextContent()).items.map(v=>'str' in v?v.str:'').join(' ');
          await inspect(canvas,text.trim());page.cleanup();
        }
      }finally{await task.destroy();}
    }else{
      const image=await loadImage(bytes);
      if(!image.width||!image.height||image.width*image.height>25000000)throw new Error('Imagine prea mare.');
      const scale=Math.min(1,1800/Math.max(image.width,image.height));
      const canvas=createCanvas(Math.ceil(image.width*scale),Math.ceil(image.height*scale));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      await inspect(canvas);
    }
    const incomplete=pages.find(p=>p.kind!=='plan'||!p.whole||!p.dimensions||p.confidence<0.92);
    return incomplete || {...pages[0],levels:[...new Set(pages.flatMap(p=>p.levels))]};
  }finally{await worker?.terminate();}
}
