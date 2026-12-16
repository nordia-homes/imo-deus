import {createConnection} from 'node:net';
import {CommunicationError} from '../server';

function privateScanner(){
  const url=process.env.SALES_DOCUMENT_SCAN_URL, token=process.env.SALES_DOCUMENT_SCAN_TOKEN;
  if(!url && !token)return null;
  if(!url?.startsWith('https://') || !token)throw new CommunicationError('Configurare antivirus incompletă.',503);
  return {url,token};
}
export function scannerConfigured(){
  return Boolean(process.env.SALES_DOCUMENT_SCAN_URL?.startsWith('https://') && process.env.SALES_DOCUMENT_SCAN_TOKEN ||
    process.env.COMMUNICATIONS_SCAN_URL?.startsWith('https://'));
}
let lastHealth=0;
export async function planScannerReady(){
  try{
    const service=privateScanner();
    if(service){
      if(Date.now()-lastHealth<60000)return true;
      const response=await fetch(new URL('/health',service.url),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(35000)});
      const state=response.ok && await response.json();
      if(state?.ready!==true || state?.provider!=='clamav-private')return false;
      lastHealth=Date.now();return true;
    }
  }catch{return false;}
  return new Promise<boolean>(resolve=>{
    const socket=createConnection({host:'127.0.0.1',port:3310});
    const finish=(ok=false)=>{socket.destroy();resolve(ok);};
    socket.setTimeout(1500,()=>finish());
    socket.once('error',()=>finish());
    socket.once('end',()=>finish());
    socket.once('connect',()=>socket.write('zPING\0'));
    socket.once('data',data=>finish(data.toString().startsWith('PONG')));
  });
}
// Use the authenticated ImoDeus ClamAV service or a local daemon in standalone installations.
export async function scanPlan(bytes:Buffer,mime:string){
  if(mime==='application/pdf' && /\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|OpenAction|Encrypt|XFA)\b/i.test(bytes.toString('latin1')))
    throw new CommunicationError('Alegeți un PDF simplu, fără protecție sau elemente interactive.');
  const service=privateScanner();
  if(service){
    const body=new FormData();
    body.set('file',new Blob([new Uint8Array(bytes)],{type:mime}),'document.'+(mime.split('/')[1]||'bin'));
    const res=await fetch(service.url,{method:'POST',headers:{Authorization:'Bearer '+service.token},body,
      signal:AbortSignal.timeout(55000),cache:'no-store',redirect:'error'}).catch(()=>null);
    const verdict=res?.ok?await res.json().catch(()=>null):null;
    if(verdict?.infected===true)throw new CommunicationError('Fișierul nu a trecut verificarea antivirus.',422);
    if(verdict?.provider!=='clamav-private'||verdict.safe!==true||verdict.infected!==false)
      throw new CommunicationError('Scannerul ImoDeus nu a confirmat siguranța documentului. Reîncearcă.',503);
    return;
  }
  await new Promise<void>((resolve,reject)=>{
    const socket=createConnection({host:'127.0.0.1',port:3310});
    const fail=()=>{socket.destroy();reject(new CommunicationError('Scannerul local pentru relevee nu a confirmat siguranța fișierului.',503));};
    socket.setTimeout(15000,fail);
    socket.once('error',fail);
    let response='';
    socket.on('data',data=>{
      response+=data.toString();
      if(response.includes('\0')){
        socket.destroy();
        if(response.split('\0')[0]==='stream: OK')resolve();else fail();
      }
      if(response.length>2048)fail();
    });
    socket.once('end',()=>{if(!response.includes('\0'))fail();});
    socket.once('connect',()=>{
      socket.write('zINSTREAM\0');
      for(let i=0;i<bytes.length;i+=65536){
        const chunk=bytes.subarray(i,i+65536),size=Buffer.alloc(4);
        size.writeUInt32BE(chunk.length);
        socket.write(size);socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  });
}
