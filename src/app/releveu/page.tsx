'use client';
import {useEffect,useRef,useState} from 'react';

export default function UploadPlan(){
  const token=useRef('');
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  useEffect(()=>{
    if(location.hash){
      try{token.current=decodeURIComponent(location.hash.slice(1));}catch{}
      history.replaceState(null,'',location.pathname);
    }
    if(!token.current)setMessage('Deschideți linkul primit în conversația WhatsApp.');
  },[]);
  return <main className="min-h-screen bg-slate-50 p-5 pt-16 text-slate-900">
    <article className="mx-auto max-w-lg space-y-5 rounded-2xl border bg-white p-7 shadow-sm">
      <p className="font-semibold text-teal-800">ImoDeus</p>
      <h1 className="text-2xl font-semibold">Releveul proprietății</h1>
      <p>Trimiteți planul întreg, cu dimensiunile vizibile. Dacă aveți mai multe niveluri, puteți încărca fișierele pe rând.</p>
      <p className="text-sm text-slate-600">PDF, JPG sau PNG de cel mult 10 MB. Nu includeți acte de identitate. Fișierul ajunge în dosarul proprietății și poate fi verificat automat pe serverul ImoDeus.</p>
      <form className="space-y-4" onSubmit={async e=>{
        e.preventDefault();
        const form=e.currentTarget,file=new FormData(form).get('file');
        if(!(file instanceof File)||!token.current||busy)return;
        setDone(false);
        if(!file.size||file.size>10485760){setMessage('Alegeți un fișier de cel mult 10 MB.');return;}
        setBusy(true);setMessage('');
        try{
          const r=await fetch('/api/communications/rlv',{method:'POST',headers:{'x-plan-token':token.current},body:file,credentials:'omit'});
          const result=await r.json();
          if(!r.ok){setMessage(result.message);return;}
          form.reset();setDone(true);setMessage('Fișier primit. Puteți adăuga alt nivel sau puteți închide pagina.');
        }catch{setMessage('Conexiune întreruptă. Încercați din nou.');}
        finally{setBusy(false);}
      }}>
        <input aria-label="Fișier cu releveu" className="block w-full text-sm" required name="file" type="file" accept="image/jpeg,image/png,application/pdf"/>
        <button disabled={busy} className="w-full rounded-lg bg-teal-800 p-3 font-semibold text-white disabled:opacity-60">{busy?'Verificăm fișierul…':'Trimite releveul'}</button>
      </form>
      <p role="status" className={done?'text-teal-800':'text-red-700'}>{message}</p>
    </article>
  </main>;
}
