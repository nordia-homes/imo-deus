import { demoPdf } from '@/lib/communications/prospecting/demo-pdf';

export const dynamic='force-static';
export const runtime='nodejs';
export async function GET(){return demoPdf('draft');}
