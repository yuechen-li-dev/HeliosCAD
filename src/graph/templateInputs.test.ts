import type { TemplateInput } from '@aetheris/cad';
import { expect, it } from 'vitest';
import { sliderRange, templateChange, type Groups } from './templateInputs';

const count: TemplateInput = { name: 'Count', type: 'Int', unit: '', value: 4,
  text: '4', valueSpan: { start: 0, length: 1 },
  minimum: { value: 2, exclusive: true, requirement: 'size' },
  maximum: { value: 10, exclusive: true, requirement: 'size' } };

it('keeps integral steps within the declared limits and needs two finite endpoints', () => {
  expect(sliderRange(count)).toEqual({ min: 3, max: 9, step: 1 });
  expect(sliderRange({ ...count, minimum: null })).toBeNull();
  expect(sliderRange({ ...count, maximum: null })).toBeNull();
});

it('inserts simultaneous overrides into empty angle brackets, keeping the other instance untouched', () => {
  const source = 'Panel<> Panel<>';
  const inputs = ['Width', 'Depth'].map(key => ({ ...count, key, name: key, unit: 'mm', type: 'Length' as const,
    insertPrefix: key + ': ', text: '', valueSpan: { start: source.lastIndexOf('>'), length: 0 } }));
  const groups: Groups = [{ id: 'b', name: 'B', template: 'Panel', inputs, scope: 'part', presets: [], issues: [], values: [] }];
  expect(templateChange(source, groups, { Width: '12.125', Depth: '6' }))
    .toMatchObject({ next: 'Panel<> Panel<Width: 12.125mm, Depth: 6mm>' });
  expect(templateChange(source, groups, { Width: '4' })).toBeNull();
});

it('refuses partial numbers, fractional counts and stale literal spans', () => {
  const groups: Groups = [{ id: 'p', name: 'P', template: 'Panel', scope: 'part', presets: [], issues: [], values: [], inputs: [{ ...count, key: 'n' }] }];
  expect(templateChange('4', groups, { n: '' })).toHaveProperty('error');
  expect(templateChange('4', groups, { n: '5.5' })).toHaveProperty('error');
  expect(templateChange('3', groups, { n: '5' })).toHaveProperty('error');
});
