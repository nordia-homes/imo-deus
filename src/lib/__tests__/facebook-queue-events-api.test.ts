import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ notify: null as any, unsubscribe: vi.fn(), denied: false }));
vi.mock('@/lib/facebook-local-server', () => ({
  hashDeviceToken: () => 'hash',
  localServerError: () => ({ status: 401, message: 'Unauthorized' }),
  requireFacebookLocalDevice: async () => {
    if (mocks.denied) throw Error('Unauthorized');
    return { ownerUid: 'owner', deviceRef: { onSnapshot: (callback: any) => { mocks.notify = callback; return mocks.unsubscribe; } } };
  },
}));
import { GET } from '@/app/api/marketing/facebook-local/runner/events/route';
const notify = (data: any) => mocks.notify({ data: () => data });
const valid = { ownerUid: 'owner', tokenHash: 'hash', queueRevision: 'revision1' };
function request(signal?: AbortSignal, revision?: string) { return new NextRequest('http://localhost/events', { headers: { authorization: 'Device fixture', ...(revision ? { 'last-event-id': revision } : {}) }, signal }); }
beforeEach(() => { vi.useFakeTimers(); mocks.denied = false; mocks.unsubscribe.mockReset(); });
afterEach(() => vi.useRealTimers());
describe('authenticated queue event stream', () => {
  it('rejects unauthenticated access before opening a listener', async () => {
    mocks.denied = true; const r = await GET(request()); expect(r.status).toBe(401);
  });
  it('sends only a revision, deduplicates device heartbeats and releases the listener on abort', async () => {
    const abort = new AbortController(); const r = await GET(request(abort.signal)); const reader = r.body!.getReader();
    await reader.read(); notify(valid);
    const text = new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain('event: queue'); expect(text).not.toContain('hash'); expect(text).not.toContain('owner');
    notify({ ...valid, lastSeenAt: 'updated' }); abort.abort();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1); expect((await reader.read()).done).toBe(true);
  });
  it.each([{ revokedAt: 'now' }, { tokenHash: 'rotated' }, { ownerUid: 'other' }])('closes on authorization changes: %j', async patch => {
    const r = await GET(request()); const reader = r.body!.getReader(); await reader.read(); notify({ ...valid, ...patch });
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('event: revoked');
    expect((await reader.read()).done).toBe(true); expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('does not re-notify an unchanged revision when reconnecting and closes after four minutes', async () => {
    const r = await GET(request(undefined, 'revision1')); const reader = r.body!.getReader(); await reader.read(); notify(valid);
    await vi.advanceTimersByTimeAsync(240_000);
    let all = ''; for (;;) { const next = await reader.read(); if (next.done) break; all += new TextDecoder().decode(next.value); }
    expect(all).not.toContain('event: queue'); expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('cleans up on stream cancellation', async () => {
    const r = await GET(request()); await r.body!.cancel(); expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
