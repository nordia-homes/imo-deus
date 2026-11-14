import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const source = readFileSync('desktop/facebook-local-runner.cjs', 'utf8');

function fixture(initialJob = true, scheduledDelay = 0) {
  let hasJob = initialJob;
  const readyAt = Date.now() + scheduledDelay;
  let queueListener: any;
  const workers: any[] = [], kills: string[][] = [], updates: any[] = [];
  let heartbeatCount = 0, claimCount = 0, cancel = false, rejectSubmission = false, failKill = false, offline = false;
  const child = () => Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: 101 + workers.length, connected: true, send: vi.fn((_message, callback) => callback?.()), kill: vi.fn() });
  const spawn = vi.fn((command: string, args: string[]) => {
    const p = child();
    if (args.includes('--claim-file')) { workers.push(p); return p; }
    Promise.resolve().then(() => {
      if (command.endsWith('taskkill.exe')) {
        kills.push(args);
        if (failKill) { p.emit('exit', 1); return; }
        workers.find(w => String(w.pid) === args[1])?.emit('exit', 1);
      } else p.stdout.emit('data', command.endsWith('powercfg.exe') ? 'Current AC Power Setting Index: 0x00000001' : 'Online');
      p.emit('exit', 0);
    });
    return p;
  });
  const fetch = vi.fn(async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    if (url.endsWith('/heartbeat')) { heartbeatCount++; if (offline) throw Error('Network unavailable'); return { ok: true, json: async () => ({ commands: [], dueCount: hasJob && Date.now() >= readyAt ? 1 : 0, nextScheduledAt: hasJob && Date.now() < readyAt ? new Date(readyAt).toISOString() : null, stopActiveWorker: cancel && Boolean(body.activeJobId) }) }; }
    if (url.endsWith('/claim')) { claimCount++; const claim = hasJob && Date.now() >= readyAt ? { jobId: 'job', groupIndex: 0, connectionId: 'connection123', leaseToken: 'lease' } : null; if (claim) hasJob = false; return { ok: true, json: async () => ({ claim }) }; }
    if (url.endsWith('/progress')) {
      updates.push(body);
      const rejected = body.action === 'submitting' && rejectSubmission;
      return { ok: !rejected, status: 409, json: async () => rejected ? { message: 'Cancelled lease' } : {} };
    }
    throw Error('Unexpected request');
  });
  const harnessModule = { exports: {} as any };
  vm.runInNewContext(source, {
    module: harnessModule, __dirname: 'desktop', Buffer, AbortSignal, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    process: { platform: 'win32', env: {}, cwd: () => process.cwd(), execPath: 'electron.exe' },
    fetch,
    require: (name: string) => name === './facebook-queue-events.cjs' ? { watchFacebookQueue: (listener: any) => { queueListener = listener; return vi.fn(); } } : name === 'node:child_process' ? { spawn } : name === 'node:fs/promises' ? {
      readFile: async () => JSON.stringify({ encryptedToken: 'eA==', deviceId: 'device', agencyId: 'agency', apiBase: 'https://fixture' }),
      mkdir: async () => {}, writeFile: async () => {}, rm: vi.fn(async () => {}),
    } : require(name),
  });
  const runner = harnessModule.exports.createFacebookLocalRunner({
    app: { getPath: () => 'fixture', getVersion: () => 'test', isPackaged: false },
    safeStorage: { isEncryptionAvailable: () => true, decryptString: () => 'token' },
    powerMonitor: { on: vi.fn(), getSystemIdleTime: () => 0 },
    powerSaveBlocker: { start: () => 1, isStarted: () => true, stop: vi.fn() }, isDev: true,
  });
  const emit = (event: any) => workers[0].stdout.emit('data', JSON.stringify(event) + '\n');
  return { enqueue: () => { hasJob = true; queueListener.onQueue(); }, runner, workers, kills, updates, fetch, emit, cancel: () => { cancel = true; }, rejectSubmission: () => { rejectSubmission = true; }, failKill: (value: boolean) => { failKill = value; }, offline: () => { offline = true; }, heartbeats: () => heartbeatCount, claims: () => claimCount };
}
async function flush() { for (let i = 0; i < 100; i++) await Promise.resolve(); }
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('local Facebook runner supervision (no external publishing)', () => {
  it('heartbeats while a worker is stuck, kills its Windows process tree after five minutes and releases the queue', async () => {
    const f = fixture(); await f.runner.init(); await flush();
    expect(f.workers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(f.heartbeats()).toBeGreaterThanOrEqual(5); expect(f.kills).toHaveLength(0); expect(f.claims()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000); await flush();
    expect(f.kills[0]).toEqual(['/PID', '101', '/T', '/F']);
    expect(f.updates.some(u => u.action === 'failed' && u.code === 'WORKER_STOPPED')).toBe(true);
    expect(f.claims()).toBeGreaterThan(1); await f.runner.stop();
  });
  it('cancels the actual worker on an independent heartbeat without restarting the app', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.cancel();
    await vi.advanceTimersByTimeAsync(60_000); await flush();
    expect(f.kills).toHaveLength(1); expect(f.runner.getStatus().running).toBe(false); await f.runner.stop();
  });
  it('waits for a durable submitting fence before acknowledging the worker; timeout reports failure after that fence', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.emit({ type: 'submitting' }); await flush();
    expect(f.updates[0].action).toBe('submitting'); expect(f.workers[0].send).toHaveBeenCalledWith({ type: 'submission-authorized' }, expect.any(Function));
    await vi.advanceTimersByTimeAsync(300_000); await flush();
    expect(f.updates.map(u => u.action)).toEqual(['submitting', 'failed']); await f.runner.stop();
  });
  it('does not authorize a click when the server rejects the submitting fence', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.rejectSubmission(); f.emit({ type: 'submitting' }); await flush();
    expect(f.workers[0].send).not.toHaveBeenCalled(); expect(f.kills).toHaveLength(1);
    expect(f.updates.map(u => u.action)).toEqual(['submitting']); await f.runner.stop();
  });
  it('preserves a successful result if browser cleanup hangs, terminating cleanup after fifteen seconds', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.emit({ type: 'result', action: 'submitted' });
    await vi.advanceTimersByTimeAsync(15_000); await flush();
    expect(f.kills).toHaveLength(1); expect(f.updates.map(u => u.action)).toEqual(['submitted']); await f.runner.stop();
  });
  it('stops an active worker during application shutdown', async () => {
    const f = fixture(); await f.runner.init(); await flush(); await f.runner.stop(); await flush();
    expect(f.kills).toHaveLength(1); expect(f.claims()).toBe(1);
  });
  it('does not start overlapping work when Windows refuses termination, and retries termination', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.failKill(true); f.cancel();
    await vi.advanceTimersByTimeAsync(62_000); await flush();
    expect(f.kills.length).toBeGreaterThan(1); expect(f.claims()).toBe(1); expect(f.runner.getStatus().running).toBe(true);
    f.failKill(false); await vi.advanceTimersByTimeAsync(1_000); await flush();
    expect(f.claims()).toBeGreaterThan(1); await f.runner.stop();
  });
  it('still enforces the local deadline when independent heartbeats fail', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.offline();
    await vi.advanceTimersByTimeAsync(300_000); await flush();
    expect(f.kills).toHaveLength(1); expect(f.updates.some(u => u.action === 'failed')).toBe(true); await f.runner.stop();
  });
});


describe('adaptive queue monitoring', () => {
  it('does not overlap workers when another job is notified during publication', async () => {
    const f = fixture(); await f.runner.init(); await flush(); f.enqueue(); await flush();
    expect(f.workers).toHaveLength(1);
    f.emit({ type: 'result', action: 'submitted' }); f.workers[0].emit('exit', 0); await flush();
    expect(f.workers).toHaveLength(2); await f.runner.stop();
  });
  it('checks an empty queue only after thirty minutes', async () => {
    const f = fixture(false); await f.runner.init(); await flush();
    const before = f.heartbeats();
    await vi.advanceTimersByTimeAsync(1_799_000); expect(f.heartbeats()).toBe(before);
    await vi.advanceTimersByTimeAsync(1_000); await flush(); expect(f.heartbeats()).toBeGreaterThan(before);
    await f.runner.stop();
  });
  it('wakes immediately for a queue notification while idle, without a window', async () => {
    const f = fixture(false); await f.runner.init(); await flush();
    expect(f.workers).toHaveLength(0); f.enqueue(); await flush(); expect(f.workers).toHaveLength(1);
    await f.runner.stop();
  });
  it('uses a local timer for known future jobs rather than waiting thirty minutes', async () => {
    const f = fixture(true, 600_000); await f.runner.init(); await flush();
    expect(f.workers).toHaveLength(0); await vi.advanceTimersByTimeAsync(600_250); await flush();
    expect(f.workers).toHaveLength(1); await f.runner.stop();
  });
  it('checks a running job every sixty seconds, not thirty', async () => {
    const f = fixture(); await f.runner.init(); await flush(); const before = f.heartbeats();
    await vi.advanceTimersByTimeAsync(59_000); expect(f.heartbeats()).toBe(before);
    await vi.advanceTimersByTimeAsync(1_000); expect(f.heartbeats()).toBe(before + 1); await f.runner.stop();
  });
});
