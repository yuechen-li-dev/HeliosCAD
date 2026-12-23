import { describe, expect, it, vi } from 'vitest';
import { claudeSteps, readStatus, runClaudeAuthor, sampleFailure, toolResult } from './claudeAuthor';
import type { AgentWorkspace } from './agentWorkspace';
import type { Sample, SampleOptions } from '../platform/claude';

function workspace(documents: Record<string, string> = { 'main.firmament': 'Model Part { units: mm }' }) {
  const ws = { project: { root: 'main.firmament', documents }, built: false,
    execute: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'build') { ws.built = true; return { ok: true }; }
      if (name === 'edit_file') { ws.project.documents[String(args.path)] = String(args.after); ws.built = false; return { status: 'candidate-edited' }; }
      return { name };
    }) };
  return ws as unknown as AgentWorkspace & { execute: ReturnType<typeof vi.fn> };
}
/** A `sample` that answers each call from `replies`, running the tools each reply asks for first. */
function fakeSample(replies: { tools?: [string, Record<string, unknown>][]; text: string }[]) {
  const prompts: string[] = [];
  const sample = vi.fn(async (input: unknown, options?: SampleOptions) => {
    prompts.push(String(input));
    const reply = replies.shift();
    if (!reply) throw new Error('no more replies');
    for (const [name, args] of reply.tools ?? []) await options!.tools!.find(t => t.name === name)!.execute(args, { signal: new AbortController().signal });
    options?.onText?.({ text: reply.text, delta: reply.text });
    return { text: reply.text, truncated: false, modelTierApplied: 'default' };
  }) as unknown as Sample & ReturnType<typeof vi.fn>;
  return { sample, prompts };
}
const input = (task: string) => [{ role: 'user', content: task }];

describe('readStatus', () => {
  it('reads the closing status line and drops it from the reply', () => {
    expect(readStatus('Added the hole.\nSTATUS: done')).toEqual({ done: true, body: 'Added the hole.' });
    expect(readStatus('Half way.\n**STATUS: continue**\n')).toEqual({ done: false, body: 'Half way.' });
  });
  it('treats a reply without a status as done', () => expect(readStatus('Just an answer.')).toEqual({ done: true, body: 'Just an answer.' }));
  it('finds the status even when a next-step note follows it', () =>
    expect(readStatus('Not built yet.\n\nSTATUS: continue\nNext step: name the Side face and rebuild.'))
      .toEqual({ done: false, body: 'Not built yet.\n\nNext step: name the Side face and rebuild.' }));
});

describe('toolResult', () => {
  it('passes small results through and cuts large ones with a note', () => {
    expect(toolResult({ ok: true })).toEqual({ ok: true });
    const cut = toolResult({ text: 'x'.repeat(40_000) });
    expect(typeof cut).toBe('string');
    expect(String(cut)).toMatch(/\[cut: \d+ characters in all/);
    expect(String(cut).length).toBeLessThan(32_000);
  });
});

describe('runClaudeAuthor', () => {
  it('runs the compiler tools Claude calls against the candidate and stops when Claude is done', async () => {
    const ws = workspace(), { sample, prompts } = fakeSample([
      { tools: [['edit_file', { path: 'main.firmament', before: 'x', after: 'Model Part { units: mm } // edited' }], ['build', {}]], text: 'Edited and built.\nSTATUS: done' }]);
    const result = await runClaudeAuthor(sample, ws, '', input('Add a note'), new AbortController().signal, () => {}, () => {});
    expect(sample).toHaveBeenCalledTimes(1);
    expect(ws.execute.mock.calls.map(c => c[0])).toEqual(['edit_file', 'build']);
    expect(ws.project.documents['main.firmament']).toContain('// edited');
    expect(prompts[0]).toContain('The person asks:\nAdd a note');
    expect(prompts[0]).toContain('=== main.firmament ===');
    expect(prompts[0]).toContain('{"mode":"hole","feature":"<hole name>"}');
    expect(prompts[0]).toContain('Assert.Near Hole');
    expect(result.text).toBe('Edited and built.');
    expect(result.transcript.at(-1)).toEqual({ role: 'assistant', content: 'Edited and built.' });
  });

  it('continues across steps with the current source and its notes, and asks the last step to finish', async () => {
    const replies = Array.from({ length: claudeSteps }, (_, i) => ({ text: `Step ${i + 1} work.\nSTATUS: continue` }));
    const { sample, prompts } = fakeSample(replies);
    const result = await runClaudeAuthor(sample, workspace(), 'Envelope 60 mm', input('Make a bracket'), new AbortController().signal, () => {}, () => {});
    expect(sample).toHaveBeenCalledTimes(claudeSteps);
    expect(prompts[1]).toContain('Step 1: Step 1 work.');
    expect(prompts[1]).toContain('Envelope 60 mm');
    expect(prompts.at(-1)).toContain('This is the last step of the task');
    expect(result.text).toContain(`Step ${claudeSteps} work.`);
  });

  it('lists a project too large to show and leaves it to read_file', async () => {
    const { sample, prompts } = fakeSample([{ text: 'Read it.\nSTATUS: done' }]);
    await runClaudeAuthor(sample, workspace({ 'main.firmament': 'x'.repeat(130_000) }), '', input('Look'), new AbortController().signal, () => {}, () => {});
    expect(prompts[0]).toContain('too large to show; use read_file');
    expect(prompts[0]).not.toContain('=== main.firmament ===');
  });

  it('says what it cannot do with a Partdown part and leaves exported files out of the prompt', async () => {
    const { sample, prompts } = fakeSample([{ text: 'Done.\nSTATUS: done' }]);
    await runClaudeAuthor(sample, workspace({ 'main.firmament': 'Model M {}', 'p.part': 'partdown 2', 'p.step': 'ISO-SECRET', 'p.faces.json': '{"faces":1}' }), '', input('widen it'), new AbortController().signal, () => {}, () => {});
    expect(prompts[0]).toContain('ShapeKit builds them and you cannot run it');
    expect(prompts[0]).toContain('=== p.part ===');
    expect(prompts[0]).toContain('- p.step (');
    expect(prompts[0]).not.toContain('ISO-SECRET');
  });
  it('reports a refused call in the viewer’s terms', async () => {
    const sample = vi.fn(async () => { throw { code: 'rate_limited', message: 'limit' }; }) as unknown as Sample;
    await expect(runClaudeAuthor(sample, workspace(), '', input('Go'), new AbortController().signal, () => {}, () => {}))
      .rejects.toThrow('usage limit');
    expect(sampleFailure({ code: 'something_new', message: 'x' }).message).toContain('something_new');
  });
});
