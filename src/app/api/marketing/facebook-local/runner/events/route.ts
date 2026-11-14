import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// One device document listener. No queue polling and no job/customer data on the wire.
export async function GET(request: NextRequest) {
  const local = await import('@/lib/facebook-local-server');
  try {
    const authorization = request.headers.get('authorization');
    const context = await local.requireFacebookLocalDevice(authorization,
      request.headers.get('x-imodeus-agency-id'), request.headers.get('x-imodeus-device-id'));
    const tokenHash = local.hashDeviceToken(authorization!.slice('Device '.length).trim());
    let revision = request.headers.get('last-event-id') || '';
    let dispose = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        let closed = false;
        let unsubscribe: (() => void) | undefined;
        let keepalive: ReturnType<typeof setInterval> | undefined;
        let lifetime: ReturnType<typeof setTimeout> | undefined;
        const close = () => {
          if (closed) return;
          closed = true;
          unsubscribe?.(); clearInterval(keepalive); clearTimeout(lifetime);
          request.signal.removeEventListener('abort', close);
          try { controller.close(); } catch { /* Already cancelled by client. */ }
        };
        dispose = close;
        const send = (text: string) => { if (!closed) { try { controller.enqueue(encoder.encode(text)); } catch { close(); } } };
        request.signal.addEventListener('abort', close, { once: true });
        if (request.signal.aborted) { close(); return; }
        send(': connected\n\n');
        unsubscribe = context.deviceRef.onSnapshot(snapshot => {
          const device = snapshot.data();
          if (!device || device.revokedAt || device.tokenHash !== tokenHash || device.ownerUid !== context.ownerUid) {
            send('event: revoked\ndata: {}\n\n'); close(); return;
          }
          const next = typeof device.queueRevision === 'string' ? device.queueRevision : '';
          if (next && next !== revision && /^[A-Za-z0-9-]{1,100}$/.test(next)) {
            revision = next;
            send(`id: ${next}\nevent: queue\ndata: {}\n\n`);
          }
        }, close);
        if (closed) { unsubscribe(); return; }
        keepalive = setInterval(() => send(': keepalive\n\n'), 25_000);
        lifetime = setTimeout(close, 240_000); // Reauthenticate on every bounded reconnect.
      },
      cancel() { dispose(); },
    });
    return new Response(stream, { headers: {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    } });
  } catch (error) {
    const formatted = local.localServerError(error);
    return Response.json({ message: formatted.message }, { status: formatted.status });
  }
}
