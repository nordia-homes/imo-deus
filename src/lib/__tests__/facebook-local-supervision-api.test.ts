import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ job: {} as any, writes: [] as any[], deviceWrites: [] as any[], queries: 0 }));
vi.mock('@/lib/facebook-local-server', () => ({
  FACEBOOK_JOB_COLLECTION: 'jobs', FACEBOOK_CONNECTION_COLLECTION: 'connections', FACEBOOK_LOCAL_LEASE_MS: 480000,
  randomCooldownIso: () => new Date(Date.now() + 90000).toISOString(), localJobReadyAt: () => 0,
  localServerError: (e: Error) => ({ status: 500, message: e.message }),
  requireFacebookLocalDevice: async () => {
    const doc = { id: 'job', ref: { id: 'job' }, exists: true, data: () => mocks.job };
    const collection = (name: string): any => ({
      doc: (id: string) => ({ id, collection, get: async () => doc }),
      where: () => ({ get: async () => { mocks.queries++; return { docs: name === 'jobs' ? [doc] : [] }; } }),
    });
    return { agencyId: 'agency', ownerUid: 'owner', deviceId: 'device', deviceRef: { set: async (patch: any) => { mocks.deviceWrites.push(patch); } }, adminDb: {
      collection,
      runTransaction: async (work: any) => work({ get: async () => doc, set: (ref: any, patch: any) => { mocks.writes.push({ id: ref.id, patch }); } }),
    } };
  },
}));
import { POST as heartbeat } from '@/app/api/marketing/facebook-local/runner/heartbeat/route';
import { POST as progress } from '@/app/api/marketing/facebook-local/runner/progress/route';
function request(body: any) { return new NextRequest('http://localhost/fixture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
beforeEach(() => {
  mocks.writes = [];
  mocks.deviceWrites = []; mocks.queries = 0;
  mocks.job = { id: 'job', ownerUid: 'owner', deviceId: 'device', connectionId: 'connection', runnerMode: 'local', status: 'running', leaseToken: 'lease', leaseExpiresAt: new Date(Date.now() + 480000).toISOString(), currentGroupIndex: 0, groups: [{ status: 'publishing', submissionPhase: 'submitting' }, { status: 'queued' }] };
});
describe('heartbeat worker control', () => {
  it('checks only the current job during publication instead of scanning queue history', async () => {
    const r = await heartbeat(request({ heartbeatIntervalMs: 60_000, activeJobId: 'job', activeLeaseToken: 'lease' }));
    expect((await r.json()).stopActiveWorker).toBe(false); expect(mocks.queries).toBe(0);
    expect(mocks.deviceWrites[0].heartbeatIntervalMs).toBe(60_000);
  });
  it('advertises thirty-minute idle liveness and retains legacy client intervals', async () => {
    mocks.job.status = 'completed';
    await heartbeat(request({ heartbeatIntervalMs: 1_800_000 }));
    expect(mocks.deviceWrites[0].heartbeatIntervalMs).toBe(1_800_000);
    await heartbeat(request({})); expect(mocks.deviceWrites[1].heartbeatIntervalMs).toBe(30_000);
  });
  it('keeps the authenticated running lease alive without changing publication state', async () => {
    const r = await heartbeat(request({ activeJobId: 'job', activeLeaseToken: 'lease' }));
    expect(r.status).toBe(200); expect((await r.json()).stopActiveWorker).toBe(false); expect(mocks.writes).toEqual([]);
  });
  it.each([
    { status: 'cancelled' }, { status: 'completed' }, { leaseToken: 'replacement' },
    { ownerUid: 'other' }, { deviceId: 'other' }, { runnerMode: 'cloud' },
    { deletedAt: 'now' }, { leaseExpiresAt: '2020-01-01T00:00:00Z' },
  ])('stops invalid/terminal worker: %j', async patch => {
    Object.assign(mocks.job, patch);
    const r = await heartbeat(request({ activeJobId: 'job', activeLeaseToken: 'lease' }));
    expect((await r.json()).stopActiveWorker).toBe(true); expect(mocks.writes).toEqual([]);
  });
  it('stops missing jobs', async () => {
    const r = await heartbeat(request({ activeJobId: 'missing', activeLeaseToken: 'lease' }));
    expect((await r.json()).stopActiveWorker).toBe(true);
  });
  it('remains compatible with older desktops that send no active worker', async () => {
    expect((await (await heartbeat(request({}))).json()).stopActiveWorker).toBe(false);
  });
});
describe('terminated worker outcomes', () => {
  it('marks a timeout after the submission fence uncertain and advances without retrying that group', async () => {
    const r = await progress(request({ jobId: 'job', leaseToken: 'lease', action: 'failed', code: 'WORKER_STOPPED' }));
    expect(r.status).toBe(200);
    const job = (await r.json()).job;
    expect(job.groups[0].status).toBe('uncertain'); expect(job.currentGroupIndex).toBe(1); expect(job.status).toBe('cooldown'); expect(job.leaseToken).toBeNull();
  });
  it('marks a timeout before submission as an error and releases the queue', async () => {
    mocks.job.groups[0].submissionPhase = 'preparing';
    const job = (await (await progress(request({ jobId: 'job', leaseToken: 'lease', action: 'failed', code: 'WORKER_STOPPED' }))).json()).job;
    expect(job.groups[0].status).toBe('error'); expect(job.status).toBe('cooldown');
  });
  it('cannot overwrite cancellation with a late result', async () => {
    mocks.job.status = 'cancelled'; mocks.job.leaseToken = null;
    const r = await progress(request({ jobId: 'job', leaseToken: 'lease', action: 'submitted' }));
    expect(r.status).toBe(409); expect(mocks.writes).toEqual([]);
  });
});
