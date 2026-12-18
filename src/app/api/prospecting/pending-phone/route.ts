import {phoneEndpoint} from '@/lib/owner-listings/phone-api';
export const runtime='nodejs';
export function GET(request:Request){return phoneEndpoint(request);}
