import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync('desktop/facebook-queue-events.cjs', 'utf8');
function fixture() {
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const calls: any[] = [];
  const onQueue = vi.fn(), onRevoked = vi.fn(), onError = vi.fn();
  const harness = { exports: {} as any };
  const fetch = vi.fn(async (_url, init) => {
    calls.push(init);
    const body = new ReadableStream<Uint8Array>({ start(c) { streams.push(c); init.signal.addEventListener('abort', () => { try { c.close(); } catch {} }); } });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
  vm.runInNewContext(source, { module: harness, fetch, AbortController, TextDecoder, setTimeout, clearTimeout });
  const stop = harness.exports.watchFacebookQueue({ url: 'https://fixture/events', headers: () => ({ Authorization: 'Device fixture' }), onQueue, onRevoked, onError });
  const send = (text: string) => streams.at(-1)!.enqueue(new TextEncoder().encode(text));
  return { stop, calls, streams, send, onQueue, onRevoked, onError };
}
async function flush() { for (let i = 0; i < 25; i++) await Promise.resolve(); }
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
describe('desktop queue notification channel', () => {
  it('handles split frames and ignores keepalives and duplicate revisions', async () => {
    const f = fixture(); await flush();
    f.send(': keepalive\n\nid: first\nevent: que'); await flush(); expect(f.onQueue).not.toHaveBeenCalled();
    f.send('ue\ndata: {}\n\n'); await flush(); expect(f.onQueue).toHaveBeenCalledTimes(1);
    f.send('id: first\nevent: queue\ndata: {}\n\n'); await flush(); expect(f.onQueue).toHaveBeenCalledTimes(1);
    f.stop(); await flush();
  });
  it('reconnects with its cursor so unchanged queues do not cause new full scans', async () => {
    const f = fixture(); await flush(); f.send('id: abc\nevent: queue\ndata: {}\n\n'); await flush();
    f.streams[0].close(); await flush(); await vi.advanceTimersByTimeAsync(1_000); await flush();
    expect(f.calls[1].headers['Last-Event-ID']).toBe('abc');
    f.send('id: abc\nevent: queue\ndata: {}\n\n'); await flush(); expect(f.onQueue).toHaveBeenCalledTimes(1);
    f.send('id: newer\nevent: queue\ndata: {}\n\n'); await flush(); expect(f.onQueue).toHaveBeenCalledTimes(2); f.stop();
  });
  it('aborts a silent channel, reconnects, and stops reconnecting on shutdown', async () => {
    const f = fixture(); await flush(); await vi.advanceTimersByTimeAsync(76_000); await flush();
    expect(f.calls[0].signal.aborted).toBe(true); expect(f.calls.length).toBe(2);
    f.stop(); await vi.advanceTimersByTimeAsync(120_000); expect(f.calls.length).toBe(2);
  });
  it('stops reconnecting when the device is revoked', async () => {
    const f = fixture(); await flush(); f.send('event: revoked\ndata: {}\n\n'); await flush();
    expect(f.onRevoked).toHaveBeenCalledTimes(1); await vi.advanceTimersByTimeAsync(120_000); expect(f.calls.length).toBe(1); f.stop();
  });
});
