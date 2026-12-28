import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { kernel } from '../test/kernel';

const source = readFileSync(new URL('../../../Aetheris/fixtures/Regression/Fillet/full-round-rib.firmament', import.meta.url), 'utf8');

it('marks a finish that uses a face up, until mayConsume accepts it', async () => {
  const cad = await kernel();
  expect((await cad.compile(source, { sourceName: 'Main.firmament' })).diagnostics).toEqual([]);

  const unstated = source.replace('mayConsume: [Rib.Top]', '');
  const { model, diagnostics } = await cad.compile(unstated, { sourceName: 'Main.firmament' });
  expect(model).toBeTruthy(); expect(diagnostics).toHaveLength(1);
  const [found] = diagnostics;
  expect(found.severity).toBe('warning'); expect(found.message).toContain('Crest (R3) uses up Rib.Top');
  expect(unstated.slice(found.source!.start, found.source!.start + found.source!.length)).toBe('Crest');
}, 60_000);
