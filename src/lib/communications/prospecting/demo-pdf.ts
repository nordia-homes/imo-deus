import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Only the two synthetic PDFs are materialized at build time. Never accept a path from a request.
export async function demoPdf(kind:'draft'|'rlv') {
  const name=kind==='draft'?'whatchimp-test-draft.pdf':'whatchimp-test-rlv.pdf';
  const bytes=await readFile(join(process.cwd(),'public',name));
  if(bytes.subarray(0,5).toString()!=='%PDF-')throw new Error('Invalid demonstration PDF');
  return new Response(new Uint8Array(bytes),{headers:{
    'Content-Type':'application/pdf',
    'Content-Disposition':'inline; filename="'+name+'"',
    'X-Content-Type-Options':'nosniff',
  }});
}
