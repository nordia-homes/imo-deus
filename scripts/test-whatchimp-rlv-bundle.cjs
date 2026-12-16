const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {webpack}=require('next/dist/compiled/webpack/webpack');
const dir=path.resolve('.tmp/nordia-rlv-bundle'),base='src/lib/communications/prospecting/';
fs.mkdirSync(dir,{recursive:true});
for(const f of ['guards','rlv-local']){
 const source=fs.readFileSync(base+f+'.ts','utf8');
 fs.writeFileSync(path.join(dir,f+'.js'),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
}
const config={mode:'production',target:'node',entry:path.join(dir,'rlv-local.js'),
 output:{path:path.join(dir,'server'),filename:'reader.cjs',chunkFilename:'[id].cjs',library:{type:'commonjs2'}},
 externals:{'@napi-rs/canvas':'commonjs @napi-rs/canvas','tesseract.js':'commonjs tesseract.js'},
 optimization:{minimize:false},devtool:false,plugins:[new webpack.DefinePlugin({'import.meta.url':JSON.stringify('file:///Z:/build-only/dependencies/pdf.mjs')})]};
webpack(config,async(err,stats)=>{
 if(err||stats.hasErrors()){console.error(err||stats.toString({all:false,errors:true}).slice(-900));process.exitCode=2;return}
 const {readFloorPlan}=require(path.join(dir,'server','reader.cjs'));
 try{
   const a=await readFloorPlan(fs.readFileSync('public/whatchimp-test-rlv.pdf'),'application/pdf');
   console.log('PDF',JSON.stringify(a));if(!a.whole||!a.dimensions||a.kind!=='plan'||a.confidence<0.92)process.exitCode=1;
 }catch(e){console.error('PDF error',e.message);process.exitCode=1;}
 try{
   const {createCanvas,GlobalFonts}=require('@napi-rs/canvas');
   GlobalFonts.registerFromPath(path.join(process.cwd(),'public','fonts','manrope','Manrope.ttf'),'ImoDeusOCR');
   const img=createCanvas(850,240),ctx=img.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,850,320);
   ctx.font='36px ImoDeusOCR, sans-serif';ctx.fillStyle='black';ctx.fillText('RELEVEU APARTAMENT',40,70);ctx.fillText('Hol 9,00 mp Camera 15,50 mp Bucatarie',40,165);
   const v=await readFloorPlan(img.toBuffer('image/png'),'image/png');console.log('OCR',JSON.stringify(v));
   if(!v.levels.includes('apartament')||v.kind==='plan')process.exitCode=1;
 }catch(e){console.error('OCR error',e.message);process.exitCode=1;}
});
