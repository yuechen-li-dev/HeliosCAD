import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Checkpoints } from './checkpoints';

describe('whole project checkpoints', () => {
  it('survives a new store instance, keeps modules and invalid drafts, and restores without removing future states', async () => {
    const workspace = crypto.randomUUID(), history = new Checkpoints();
    const project = { root: 'root.firmament', documents: { 'root.firmament': 'invalid draft', 'parts/rod.firmament': 'first part' } };
    const a = await history.save(workspace, 'A', project, undefined, 'Preserve shaft diameter');
    project.documents['parts/rod.firmament'] = 'second part';
    const b = await history.save(workspace, 'B', project);
    const reopened = new Checkpoints(); const list = await reopened.list(workspace);
    expect(list.find(c => c.id === a.id)?.project.documents['parts/rod.firmament']).toBe('first part');
    expect(list.find(c => c.id === a.id)?.requirements).toBe('Preserve shaft diameter');
    const restored = await reopened.save(workspace, 'Restore A', a.project, a.id, a.requirements);
    const final = await history.list(workspace); expect(final).toHaveLength(3);
    expect(final.find(c => c.id === b.id)?.project.documents['parts/rod.firmament']).toBe('second part');
    expect(final.find(c => c.id === restored.id)?.restoredFrom).toBe(a.id);
    expect(await history.list('another-workspace')).toEqual([]);
  });
});

/** An in-memory stand-in for a viewer's `data/users/<id>/checkpoints` collection. */
function account(refuse = false) {
  const docs = new Map<string, Record<string, unknown>>();
  const query = (filter?: [string, unknown]) => ({
    where: (field: string, _op: string, value: unknown) => query([field, value]),
    orderBy: () => query(filter), limit: () => query(filter),
    get: async () => ({ docs: [...docs.entries()].filter(([, d]) => !filter || d[filter[0]] === filter[1]).map(([id, d]) => ({ id, exists: true, data: () => d })) }),
  });
  const collection = { ...query(), doc: (id: string) => ({
    get: async () => ({ id, exists: docs.has(id), data: () => docs.get(id) }),
    set: async (data: Record<string, unknown>) => { if (refuse) throw { code: 'not_granted', message: 'view only' }; docs.set(id, data); },
    delete: async () => { docs.delete(id); },
  }) };
  return { docs, store: { collection: async () => collection as never } };
}

describe('checkpoints kept with the artifact', () => {
  it('keeps a viewer’s checkpoints in their account, with the project as one string, and lists them back', async () => {
    const workspace = crypto.randomUUID(), { docs, store } = account();
    const history = new Checkpoints(store);
    const saved = await history.save(workspace, 'A', { root: 'root.firmament', documents: { 'root.firmament': 'x', 'parts/rod.firmament': 'rod' } });
    expect(typeof docs.get(saved.id)?.project).toBe('string');
    expect(await new Checkpoints().list(workspace)).toEqual([]); // not in this browser
    const [listed] = await history.list(workspace);
    expect(listed.project.documents['parts/rod.firmament']).toBe('rod');
  });

  it('keeps checkpoints in this browser where the artifact refuses the write, and lists both', async () => {
    const workspace = crypto.randomUUID(), refused = account(true);
    const history = new Checkpoints(refused.store);
    await history.save(workspace, 'Local', { root: 'r.firmament', documents: { 'r.firmament': 'a' } });
    expect(refused.docs.size).toBe(0);
    expect((await history.list(workspace)).map(c => c.title)).toEqual(['Local']);
  });

  it('keeps a checkpoint too large for the account in this browser', async () => {
    const workspace = crypto.randomUUID(), { docs, store } = account();
    await new Checkpoints(store).save(workspace, 'Big', { root: 'r.firmament', documents: { 'r.firmament': 'x'.repeat(300_000) } });
    expect(docs.size).toBe(0);
    expect((await new Checkpoints(store).list(workspace)).map(c => c.title)).toEqual(['Big']);
  });
});
