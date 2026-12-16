import {seal,unseal} from '../crypto';
import {adminStorage} from '@/firebase/admin';

const pathPattern=/^privateCommunications\/[^/]+\/(?:collaborationDrafts\/[a-f0-9-]{36}\.pdf|rlv\/[a-f0-9]{64})$/;
export function temporaryLink(path:string,ttl:number){
  const origin=new URL(process.env.APP_BASE_URL||'https://imodeus.ro');
  if(origin.protocol!=='https:'||!pathPattern.test(path))throw Error('Document indisponibil.');
  const token=seal(JSON.stringify({kind:'wc-private-file',path,expires:Date.now()+ttl}));
  return origin.origin+'/document-whatchimp#'+encodeURIComponent(token);
}
export function readTemporaryPath(token:string){
  const v=JSON.parse(unseal(token));
  if(v.kind!=='wc-private-file'||!Number.isSafeInteger(v.expires)||v.expires<=Date.now()||!pathPattern.test(v.path))throw Error('Link invalid.');
  return v.path as string;
}
export async function temporaryDownload(path:string,ttl:number) {
  if(!pathPattern.test(path))throw Error('Document indisponibil.');
  const file=adminStorage.bucket().file(path);
  try{
    const [url]=await file.getSignedUrl({action:'read',version:'v4',expires:Date.now()+ttl});
    return url;
  }catch{return temporaryLink(path,ttl);}
}
