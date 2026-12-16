import {createConnection} from 'node:net';
import {CommunicationError} from '../server';

export async function planScannerReady(){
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
// ClamAV INSTREAM, loopback only. No egress of owners' files to a remote scanner.
export async function scanPlan(bytes:Buffer,mime:string){
  if(mime==='application/pdf' && /\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|OpenAction|Encrypt|XFA)\b/i.test(bytes.toString('latin1')))
    throw new CommunicationError('Alegeți un PDF simplu, fără protecție sau elemente interactive.');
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
