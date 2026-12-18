import {phoneEndpoint} from '@/lib/owner-listings/phone-api';
export const runtime='nodejs';
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){
  return phoneEndpoint(request,(await params).id);
}
