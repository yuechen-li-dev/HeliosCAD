import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Checkpoints } from '../version-control/checkpoints';
import { useLocalDraft } from './useLocalDraft';

afterEach(() => vi.restoreAllMocks());
const storage = new Checkpoints();
const snapshot = (source: string) => ({ root: 'a.firmament', documents: { 'a.firmament': source, 'asset.step': 'raw STEP' } });

it('flushes even invalid multi-file edits on navigation and separates replacements from prior drafts and checkpoints', async () => {
  const checkpoint = await storage.save('local-workspace', 'Keep', snapshot('valid'));
  const hook = renderHook(({ revision, source }) =>
    useLocalDraft(true, undefined, 'Demo', revision, revision > 0, () => snapshot(source), false),
  { initialProps: { revision: 0, source: 'original' } });
  hook.rerender({ revision: 1, source: 'first' });
  hook.rerender({ revision: 2, source: 'unfinished {' });
  await act(async () => { expect(await hook.result.current.leave(true)).toBe(true); });
  hook.rerender({ revision: 3, source: 'second design' });
  await act(async () => { expect(await hook.result.current.leave()).toBe(true); });
  const items = await storage.list('local-drafts');
  expect(items.map(d => d.project)).toEqual(expect.arrayContaining([snapshot('unfinished {'), snapshot('second design')]));
  expect(items).toHaveLength(2);
  for (const item of items) await storage.removeDraft(item.id);
  await expect(storage.removeDraft(checkpoint.id)).rejects.toThrow();
  expect(await storage.list('local-workspace')).toContainEqual(checkpoint);
});

it('keeps the editor open on storage failure and retries the same revision', async () => {
  vi.spyOn(Checkpoints.prototype, 'saveDraft').mockRejectedValueOnce(new Error('quota'));
  const dialog = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const hook = renderHook(() => useLocalDraft(true, 'retry', 'Retry', 1, true, () => snapshot('new'), false));
  await act(async () => { expect(await hook.result.current.leave(true)).toBe(false); });
  expect(dialog).toHaveBeenCalledOnce();
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  await act(async () => { expect(await hook.result.current.leave()).toBe(true); });
  expect((await storage.list('local-drafts')).find(item => item.id === 'draft:retry')?.project).toEqual(snapshot('new'));
});

it('does not copy account projects to local drafts', async () => {
  const save = vi.spyOn(Checkpoints.prototype, 'saveDraft');
  const hook = renderHook(() => useLocalDraft(false, undefined, 'Private', 4, true, () => snapshot('private'), false));
  expect(await hook.result.current.leave()).toBe(true);
  expect(save).not.toHaveBeenCalled();
});
