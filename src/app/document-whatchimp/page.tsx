'use client';
import {useEffect,useState} from 'react';
export default function PrivateDocument(){
  const [status,setStatus]=useState('Se verifică accesul la document…');
  const [file,setFile]=useState<{url:string;extension:string}>();
  useEffect(()=>{
    let url='',active=true;
    async function open(){
      try{
        const token=decodeURIComponent(location.hash.slice(1));
        if(!token)throw Error();
        const response=await fetch('/api/communications/whatchimp-document',{method:'POST',headers:{'x-document-token':token},cache:'no-store',redirect:'error'});
        if(!response.ok)throw Error();
        const blob=await response.blob();
        if(!active)return;
        history.replaceState(null,'',location.pathname);
        url=URL.createObjectURL(blob);
        setFile({url,extension:blob.type.split('/')[1]});setStatus('Documentul este disponibil pentru descărcare.');
      }catch{if(active)setStatus('Linkul a expirat sau nu mai este disponibil. Cereți un link nou în conversație.');}
    }
    void open();
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[]);
  return <main className="mx-auto max-w-lg space-y-5 px-5 pt-20"><h1 className="text-2xl font-semibold">Document privat · ImoDeus</h1>
    <p role="status">{status}</p>{file&&<a className="inline-block rounded-xl bg-emerald-700 px-5 py-3 text-white" href={file.url} download={'Document.'+file.extension}>Descarcă documentul</a>}</main>;
}
