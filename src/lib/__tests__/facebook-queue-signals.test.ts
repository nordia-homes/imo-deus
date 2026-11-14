import { describe, expect, it, vi } from 'vitest';
import { createFacebookJob } from '../facebook-job-create';
import { commitFacebookControl } from '../facebook-job-control';
function fixture() {
  const group = { name: 'Sale', url: 'https://www.facebook.com/groups/sale', purpose: 'sale' };
  const records = new Map<string, any>([
    ['users/owner', { agencyId: 'agency', role: 'agent' }],
    ['agencies/agency', { facebookGroups: [group] }],
    ['agencies/agency/properties/property', { title: 'Fixture', transactionType: 'Vanzare' }],
    ['agencies/agency/facebookCloudConnections/connection', { ownerUid: 'owner', agencyId: 'agency', status: 'connected', runnerMode: 'local', deviceId: 'device' }],
    ['agencies/agency/facebookLocalRunnerDevices/device', { ownerUid: 'owner', tokenHash: 'preserved' }],
  ]);
  const ref = (path: string): any => ({ path, id: path.split('/').at(-1), collection: (name: string) => collection(path + '/' + name) });
  const collection = (path: string): any => ({ doc: (id: string) => ref(path + '/' + id), where: () => ({ queryPath: path }) });
  const snapshot = (r: any) => ({ ref: r, id: r.id, exists: records.has(r.path), data: () => records.get(r.path), updateTime: { isEqual: () => true } });
  const commits: any[][] = [];
  const db: any = { collection, runTransaction: async (work: any) => {
    const writes: any[] = [];
    const result = await work({
      get: async (r: any) => r.queryPath ? { docs: [...records].filter(([p]) => p.startsWith(r.queryPath + '/')).map(([p]) => snapshot(ref(p))) } : snapshot(r),
      create: (r: any, data: any) => writes.push({ path: r.path, data }),
      set: (r: any, data: any) => writes.push({ path: r.path, data }),
      update: (r: any, data: any) => writes.push({ path: r.path, data }),
    });
    for (const w of writes) records.set(w.path, { ...records.get(w.path), ...w.data });
    commits.push(writes); return result;
  } };
  const input = { propertyId: 'property', connectionId: 'connection', groupUrls: [group.url], requestId: '11111111-1111-4111-8111-111111111111' };
  return { db, input, records, commits, snapshot, ref };
}
describe('atomic Facebook queue notifications', () => {
  it('creates the local job and revision atomically; idempotent retries do not notify again', async () => {
    const f = fixture(), runner = vi.fn();
    const first = await createFacebookJob(f.db, 'agency', 'owner', f.input, runner);
    const device = f.records.get('agencies/agency/facebookLocalRunnerDevices/device');
    expect(device.queueRevision).toMatch(/^[a-f0-9-]{36}$/); expect(device.tokenHash).toBe('preserved');
    expect(f.commits[0]).toHaveLength(2); expect(first.created).toBe(true);
    const second = await createFacebookJob(f.db, 'agency', 'owner', f.input, runner);
    expect(second.created).toBe(false); expect(f.commits[1]).toHaveLength(0); expect(runner).not.toHaveBeenCalled();
  });
  it('does not signal when job reservation is rejected', async () => {
    const f = fixture(); f.records.get('agencies/agency/facebookCloudConnections/connection').status = 'disconnected';
    await expect(createFacebookJob(f.db, 'agency', 'owner', f.input, vi.fn())).rejects.toThrow();
    expect(f.commits).toHaveLength(0); expect(f.records.get('agencies/agency/facebookLocalRunnerDevices/device').queueRevision).toBeUndefined();
  });
  it('cancellation changes the revision in the same transaction without erasing the device token', async () => {
    const f = fixture(); const { job } = await createFacebookJob(f.db, 'agency', 'owner', f.input, vi.fn());
    const devicePath = 'agencies/agency/facebookLocalRunnerDevices/device'; const previous = f.records.get(devicePath).queueRevision;
    await commitFacebookControl(f.db, 'agency', 'owner', f.snapshot(f.ref('agencies/agency/facebookCloudPublishingJobs/' + job.id)) as any, { status: 'cancelled', leaseToken: null }, true);
    expect(f.records.get(devicePath).queueRevision).not.toBe(previous); expect(f.records.get(devicePath).tokenHash).toBe('preserved');
    expect(f.commits[1]).toHaveLength(2);
  });
});
