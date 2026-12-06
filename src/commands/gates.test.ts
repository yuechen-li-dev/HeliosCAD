import { describe, expect, it } from 'vitest';
import { blocked, NEED_REASON, type WorkspaceGate } from './gates';

const ready: WorkspaceGate = { busy: null, building: false, authoring: false, fieldsPending: false, modelCurrent: true, outlineCurrent: true };

describe('workspace gates', () => {
  it('lets a command run when every need is met', () => {
    expect(blocked(ready, ['calm', 'fields', 'idle', 'built', 'outline'])).toBeNull();
  });
  it('only checks what a command needs', () => {
    expect(blocked({ ...ready, modelCurrent: false }, ['idle'])).toBeNull();
    expect(blocked({ ...ready, modelCurrent: false }, ['built'])).toBe(NEED_REASON.built);
  });
  it('reports the first unmet need in a fixed order', () => {
    const everything = { ...ready, authoring: true, fieldsPending: true, building: true, modelCurrent: false, outlineCurrent: false };
    expect(blocked(everything, ['outline', 'built', 'idle', 'fields', 'calm'])).toBe(NEED_REASON.calm);
    expect(blocked({ ...everything, authoring: false }, ['outline', 'built', 'idle', 'fields', 'calm'])).toBe(NEED_REASON.fields);
    expect(blocked({ ...ready, building: true, outlineCurrent: false }, ['outline', 'idle'])).toBe(NEED_REASON.idle);
  });
  it('points at the restart when the worker stopped', () => {
    expect(blocked({ ...ready, busy: 'Worker failed' }, ['idle'])).toMatch(/Restart it/);
  });
});
