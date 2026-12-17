const test=require('node:test');
const assert=require('node:assert/strict');
const {link,sameListing,inspect}=require('./phone-local.cjs');
const olx='https://www.olx.ro/d/oferta/test-IDAb21.html';
test('exact portal and identity across redirects',()=>{
  assert.equal(link(olx+'?tracking=1','olx'),olx);
  assert(sameListing(olx,olx.replace('test','other'),'olx'));
  for(const url of [olx.replace('Ab21','ab21'),olx.replace('.ro/','.ro.evil.com/'),olx.replace('https','http'),olx.replace('www','bad@www'),'https://www.olx.ro/'])assert(!sameListing(olx,url,'olx'));
  assert(!link(olx,'publi24'));assert(!link(olx,'anuntul'));
  assert(link('https://www.anuntul.ro/anunt-vanzare-apartament-A1b2c3','anuntul'));
  assert(link('https://www.publi24.ro/anunturi/imobiliare/anunt/test/1234.html','publi24'));
});
function page({numbers=[],btn,modal=false,content='',challenge=false}){
  let clicks=0;
  global.getComputedStyle=()=>({visibility:'visible',opacity:'1'});
  const el=innerText=>({innerText,closest:()=>false,getClientRects:()=>[{width:20,height:30}],scrollIntoView:()=>{},getBoundingClientRect:()=>({left:0,top:0,width:20,height:30}),contains:()=>true,getAttribute:()=>null,matches:s=>s.includes('show-phone'),click:()=>clicks++});
  global.document={elementFromPoint:()=>({}),body:{innerText:content},querySelectorAll:s=>{
    if(s.startsWith('iframe'))return challenge?[el('')]:[];
    if(s.startsWith('[role="dialog"]'))return modal?[el('')]:[];
    if(s.startsWith('input'))return [];
    if(s.startsWith('button'))return btn?[el(btn)]:[];
    return numbers.map(el);
  }};
  return ()=>clicks;
}
test('visible contact only, ignores unrelated phone in body and multiple numbers',()=>{
  for(const p of ['olx','publi24','anuntul']){
    page({numbers:['+40 722 000 111','0722.000.111']});
    assert.deepEqual(inspect(p,true),{status:'available',phone:'0722000111'});
    page({numbers:['0722000111','0733000111']});
    assert.equal(inspect(p,true).status,'ambiguous');
    page({numbers:['0722.000.XXX'],content:'0722000111'});
    assert.equal(inspect(p,true).status,'missing');
  }
});
test('reveal only, never contacts owners or answers dialogs',()=>{
  for(const opts of [{btn:'Sună'},{btn:'Trimite mesaj'},{btn:'WhatsApp'},{btn:'Arată numărul',modal:true},{btn:'Arată numărul',challenge:true}]){
    const clicks=page(opts);inspect('olx',true);assert.equal(clicks(),0);
  }
  const clicks=page({btn:'Arată numărul'});assert.equal(inspect('olx',true).status,'clicked');inspect('olx',false);assert.equal(clicks(),1);
});
test('OLX contact text keeps only a single unmasked number',()=>{
  for(const display of ['Telefon\n0722 000 111\nCopiază', 'Tel: +40 (0) 722–000–111', '0040 722 000 111', '0722\n000\n111']){
    page({numbers:[display]});
    assert.deepEqual(inspect('olx',false),{status:'available',phone:'0722000111'});
  }
  for(const display of ['xxx xxx xxx\nArata','0722000111X','1230722000111','07220001112','+390722000111','0722 xxx 111']){
    page({numbers:[display]});
    assert.equal(inspect('olx',false).status,'missing',display);
  }
  page({numbers:['0722000111\n0733000111']});
  assert.equal(inspect('olx',false).status,'ambiguous');
  const clicks=page({btn:'Arata'});
  assert.equal(inspect('olx',false).status,'missing');
  assert.equal(inspect('olx',true).status,'clicked');
  assert.equal(clicks(),1);
});
