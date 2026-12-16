import { useLayoutEffect, useRef, useState } from 'react';
import { Checkpoints } from '../version-control/checkpoints';
import type { ProjectSnapshot } from './projectSnapshot';

const drafts = new Checkpoints();
const failed = 'Draft failed';
type Pending = { id: string; title: string; snapshot: ProjectSnapshot };

// Keep only the latest pending revision, serializing writes so an older transaction
// cannot finish over an edit made while it was saving. No successful build required.
export function useLocalDraft(enabled: boolean, initialId: string | undefined, title: string, revision: number,
  edited: boolean, snapshot: () => ProjectSnapshot, pendingFields: boolean) {
  const session = useRef({ id: initialId, started: false, revision: -1 });
  const pending = useRef<Pending | null>(null);
  const writing = useRef<Promise<boolean> | null>(null);
  const [status, setStatus] = useState(initialId ? 'Saved locally' : 'Local workspace');
  const flush = (): Promise<boolean> => {
    if (writing.current) return writing.current;
    if (!pending.current) return Promise.resolve(true);
    writing.current = (async () => {
      try {
        while (pending.current) {
          const item = pending.current;
          await drafts.saveDraft(item.id, item.title, item.snapshot);
          if (pending.current === item) pending.current = null;
        }
        setStatus('Saved locally');
        return true;
      } catch {
        setStatus(failed);
        return false;
      } finally { writing.current = null; }
    })();
    return writing.current;
  };

  useLayoutEffect(() => {
    const current = session.current;
    if (!enabled || (!edited && !current.started)) return;
    if (current.revision === revision) {
      if (pending.current) void flush();
      return;
    }
    current.started = true;
    current.revision = revision;
    current.id ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    pending.current = { id: current.id, title, snapshot: snapshot() };
    setStatus('Saving locally…');
    const timer = setTimeout(flush, 250);
    return () => clearTimeout(timer);
  }, [enabled, edited, revision, title]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const warn = (event: BeforeUnloadEvent) => {
      if ((!pending.current || !edited) && !pendingFields) return;
      void flush();
      event.preventDefault();
      event.returnValue = true;
    };
    const save = () => { if (document.hidden) void flush(); };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('visibilitychange', save);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', save);
    };
  }, [enabled, pendingFields, edited]);

  const leave = async (replace = false) => {
    if (!enabled) return true;
    if (!await flush() && edited && !confirm('Could not save this draft in your browser. Leave and lose your edits? Cancel to download a copy first.')) return false;
    if (replace) {
      pending.current = null;
      session.current = { id: undefined, started: false, revision: -1 };
      setStatus('Local workspace');
    }
    return true;
  };
  return { status, leave, failed: status === failed };
}
