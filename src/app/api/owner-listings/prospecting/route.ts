import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAgencyUserFromBearerToken } from '@/lib/firebase-app-hosting';
import { updateProspect } from '@/lib/owner-listings/update-prospect';

export const runtime = 'nodejs';

const requestSchema = z.object({
  listingId: z.string().min(1).max(200),
  action: z.enum(['add', 'remove', 'retry','whatsapp']),
  directCall:z.boolean().optional(),
  stage:z.enum(['prospecting','collaborates','does_not_collaborate','taken']).optional(),
  expectedUpdatedAt:z.string().max(64).nullable().optional(),
});

function formatError(error: unknown) {
  if (error instanceof z.ZodError) {
    return { status: 400, message: error.issues[0]?.message || 'Payload invalid.' };
  }
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    typeof (error as { status?: unknown }).status === 'number'
  ) {
    return {
      status: (error as { status: number }).status,
      message: error instanceof Error ? error.message : 'Cererea a esuat.',
    };
  }
  return {
    status: 500,
    message: error instanceof Error ? error.message : 'Nu am putut actualiza Prospectarea.',
  };
}

export async function POST(request: NextRequest) {
  try {
    const context = await requireAgencyUserFromBearerToken(
      request.headers.get('authorization')
    );
    const body = requestSchema.parse(await request.json().catch(() => ({})));
    return NextResponse.json(await updateProspect(context, body));
  } catch (error) {
    const formatted = formatError(error);
    return NextResponse.json({ message: formatted.message }, { status: formatted.status });
  }
}
