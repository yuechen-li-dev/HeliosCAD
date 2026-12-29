import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { kernel } from '../test/kernel';
import { studySections } from './StudyFields';
import { loudest, render, tap } from './sound';

const cad = await kernel();
const part = (name: string) => readFileSync(new URL('../../../Aetheris/fixtures/Canonical/FEA/Vibration/' + name + '.firmament', import.meta.url), 'utf8');

test('a struck bar sounds its own tones, and a tap where it is still is quiet', async () => {
  const bar = await cad.ring(part('plain-bar'));
  // The CLI's finer study gives 544.2 and 1495.7 Hz.
  expect(bar.tones[0].hertz / 544.2).toBeCloseTo(1, 2);
  expect(bar.tones[1].hertz / 1495.7).toBeCloseTo(1, 2);
  expect(bar.tones[0].note).toBe('CSharp5');
  expect(bar.support).toBe('free');
  const vertices = bar.positions.length / 3, scale = loudest(bar);
  expect(bar.shapes).toHaveLength(bar.tones.length);
  expect(bar.shapes.every(s => s.length === bar.positions.length)).toBe(true);
  expect(Math.max(...bar.indices)).toBe(vertices - 1);
  // Strike the top face along its middle, from one end to the other.
  const top = Array.from({ length: vertices }, (_, v) => v).filter(v => Math.abs(bar.positions[3 * v + 2] - 6) < 1e-6 && Math.abs(bar.positions[3 * v + 1] - 10) < 1.5);
  const first = top.map(v => ({ x: bar.positions[3 * v], l: Math.abs(tap(bar, [v], [1], [0, 0, -1]).loudness[0]) / scale }));
  const at = (x: number) => first.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).l;
  // Beam theory: a free bar is still at 22.4% of its length, and its middle moves 0.61 as much as its end.
  expect(at(0.224 * 240)).toBeLessThan(0.12 * at(0));
  expect(at(120) / at(0)).toBeCloseTo(0.61, 1);

  const rate = 48000, samples = render(bar, tap(bar, [top[0]], [1], [0, 0, -1]).loudness, scale, rate);
  expect(Math.max(...samples.slice(0, 4800))).toBeLessThanOrEqual(1);
  // A quarter second in, the first tone is what is left: count how often it crosses zero.
  let crossings = 0;
  for (let i = 2 * rate; i < 3 * rate; i++) if (samples[i - 1] < 0 && samples[i] >= 0) crossings++;
  expect(Math.abs(crossings - bar.tones[0].hertz)).toBeLessThan(2);
}, 180_000);

test('one bar of a set is solved by name, against its own note', async () => {
  const source = part('tuned-bars'), bar = await cad.ring(source, { part: 'A5' });
  expect(bar.parts).toHaveLength(8);
  expect(bar.part).toBe('A5');
  expect(bar.tones[0].hertz / 880).toBeCloseTo(1, 2);
  expect(bar.requirements.map(r => r.name)).toEqual(['pitch', 'twoOctaves']);
  await expect(cad.ring(source, { part: 'H5' })).rejects.toThrow(/no part named H5/);
  const outline = await cad.language.outline(part('plain-bar'), { sourceName: 'bar.firmament', sourceRevision: '1' });
  expect(studySections(outline)[0].fields.map(f => f.text)).toContain('Bar');
}, 180_000);
