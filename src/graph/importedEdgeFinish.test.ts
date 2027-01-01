import { expect, it } from 'vitest';
import { stepTextSha256 } from '../app/localProject';
import { importedFinishPrerequisites } from './importedEdgeFinish';

const body = { id: 'Edit/part', fields: [] };
const target = { assetPath: '../assets/stock.step' };

it('pins the relative source asset, and leaves annotations out only when asked', async () => {
  const step = 'ISO-10303-21;\r\nDATA;\r\nENDSEC;\r\n';
  const pin = { kind: 'setField', node: body.id, field: 'textSha256', value: JSON.stringify(await stepTextSha256(step)) };
  expect(await importedFinishPrerequisites(body, target, 'parts/edit.firmament', { 'assets/stock.step': step })).toEqual([pin]);
  expect(await importedFinishPrerequisites(body, target, 'parts/edit.firmament', { 'assets/stock.step': step }, { all: true, release: [] })).toEqual([
    pin,
    { kind: 'setField', node: body.id, field: 'geometryOnly', value: 'true' },
  ]);
  expect(await importedFinishPrerequisites(body, target, 'parts/edit.firmament', { 'assets/stock.step': step }, { all: false, release: ['#270'] })).toEqual([
    pin, { kind: 'setField', node: body.id, field: 'releasePmi', value: '["#270"]' },
  ]);
});

it('preserves an existing pin and consent, and explains how to recover a missing asset', async () => {
  const pinned = { ...body, fields: [{ name: 'Sha256', text: '"pin"' }, { name: 'GeometryOnly', text: 'true' }] };
  expect(await importedFinishPrerequisites(pinned, target, 'parts/edit.firmament', {})).toEqual([]);
  await expect(importedFinishPrerequisites(body, target, 'parts/edit.firmament', {})).rejects.toThrow('Reopen the workspace with its original STEP file');
});
