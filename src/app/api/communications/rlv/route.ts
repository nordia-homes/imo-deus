import {adminDb} from '@/firebase/admin';
import {CommunicationError} from '@/lib/communications/server';
import {boundedBytes,readPlanToken,savePlan} from '@/lib/communications/prospecting/rlv';

export const runtime='nodejs';
export async function POST(request:Request) {
  const headers={'Cache-Control':'no-store'};
  try{
    const token=request.headers.get('x-plan-token') || '';
    if(!token || token.length>3000)throw new CommunicationError('Link invalid.',403);
    const binding=readPlanToken(token);
    const bytes=await boundedBytes(request.body);
    const result=await savePlan(adminDb,binding,bytes);
    return Response.json(result,{headers});
  }catch(error){
    return Response.json({message:error instanceof CommunicationError ? error.message:'Nu am putut salva fișierul. Încercați din nou sau scrieți-ne în WhatsApp.'},
      {headers,status:error instanceof CommunicationError?error.status:500});
  }
}
