import {adminStorage} from '@/firebase/admin';
import {readTemporaryPath} from '@/lib/communications/prospecting/document-access';
import {planMime} from '@/lib/communications/prospecting/rlv';
export const runtime='nodejs';
export async function POST(request:Request){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
  try{
    const token=request.headers.get('x-document-token');
    if(!token||token.length>3000)throw Error();
    const path=readTemporaryPath(token);
    const [bytes]=await adminStorage.bucket().file(path).download();
    const mime=planMime(bytes);
    return new Response(new Uint8Array(bytes),{headers:{...headers,'Content-Type':mime,'Content-Disposition':'attachment; filename="Nordia-document.'+mime.split('/')[1]+'"'}});
  }catch{return new Response(null,{status:403,headers});}
}
