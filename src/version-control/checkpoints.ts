import { cloneProject, type ProjectSnapshot } from '../app/projectSnapshot';
import { capability, type ClaudeUser, type Database } from '../platform/claude';

export interface Checkpoint { id: string; workspace: string; title: string; createdAt: string; project: ProjectSnapshot; requirements?: string; restoredFrom?: string }
/** The largest checkpoint the artifact keeps for a viewer; a larger one stays in this browser. */
const accountBudget = 250_000;

/**
 * Where a viewer's checkpoints are kept with the artifact, in Helios Nightly: their own private
 * `data/users/<id>/checkpoints`, which nobody else reads, the artifact's owner included. Null where
 * this view has no database or cannot write there (a View-only visitor): checkpoints stay local.
 */
export interface AccountStore { collection(): Promise<ReturnType<Database['collection']> | null> }
export const artifactAccount: AccountStore = {
  async collection() {
    const [db, user] = await Promise.all([capability<Database>('db'), capability<ClaudeUser>('user')]);
    const id = user ? await user.id().catch(() => null) : null;
    return db && id ? db.collection(`data/users/${id}/checkpoints`) : null;
  },
};

/** Immutable project checkpoints. Saving a draft does not assert that it builds. */
export class Checkpoints {
  /** False once the artifact refused a write in this view; checkpoints then stay local. */
  private accountWritable = true;
  constructor(private account: AccountStore | null = null) {}
  private async database() {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('helios-checkpoints', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('checkpoints', { keyPath: 'id' }).createIndex('workspace', 'workspace'); };
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
  }
  async save(workspace: string, title: string, project: ProjectSnapshot, restoredFrom?: string, requirements?: string) {
    const checkpoint: Checkpoint = { id: crypto.randomUUID(), workspace, title, createdAt: new Date().toISOString(), project: cloneProject(project), restoredFrom, requirements };
    const remote = this.accountWritable && JSON.stringify(checkpoint).length <= accountBudget ? await this.account?.collection().catch(() => null) : null;
    if (remote) {
      // The project goes as one string: document names hold '/' and '.', which make poor field names.
      try { await remote.doc(checkpoint.id).set(JSON.parse(JSON.stringify({ ...checkpoint, project: JSON.stringify(checkpoint.project) })) as Record<string, unknown>); return checkpoint; }
      catch { this.accountWritable = false; }
    }
    return this.saveLocal(checkpoint);
  }
  private async saveLocal(checkpoint: Checkpoint) {
    const db = await this.database();
    try { await new Promise<void>((resolve, reject) => { const tx = db.transaction('checkpoints', 'readwrite'); tx.objectStore('checkpoints').add(checkpoint); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); }); }
    finally { db.close(); }
    return checkpoint;
  }
  /** Both stores, newest first: the artifact's for this viewer, and this browser's. */
  async list(workspace: string): Promise<Checkpoint[]> {
    const remote = await this.account?.collection().catch(() => null);
    const [kept, local] = await Promise.all([
      remote ? remote.where('workspace', '==', workspace).limit(500).get().then(r => r.docs.flatMap(d => {
        const data = d.data() as (Omit<Checkpoint, 'project'> & { project: string }) | undefined;
        try { return data ? [{ ...data, project: JSON.parse(data.project) as ProjectSnapshot }] : []; } catch { return []; }
      }), () => []) : [],
      this.listLocal(workspace)]);
    const seen = new Set(kept.map(c => c.id));
    return [...kept, ...local.filter(c => !seen.has(c.id))]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private async listLocal(workspace: string): Promise<Checkpoint[]> {
    const db = await this.database();
    try { return await new Promise((resolve, reject) => {
      const request = db.transaction('checkpoints').objectStore('checkpoints').index('workspace').getAll(workspace);
      request.onsuccess = () => resolve((request.result as Checkpoint[]).sort((a,b) => b.createdAt.localeCompare(a.createdAt)));
      request.onerror = () => reject(request.error);
    }); } finally { db.close(); }
  }
}
