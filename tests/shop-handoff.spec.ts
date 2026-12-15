import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import { Box3, Mesh, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Expectations transcribed from the two printed sheets. Read the actual GLB
// through a separate loader, without Helios picks or the kernel's mesh API.
async function checkGeometry(bytes: Uint8Array, depth: number) {
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const body = gltf.scene.getObjectByProperty('isMesh', true);
  if (!(body instanceof Mesh) || body.userData.definitionIdentity !== 'body') throw Error('Missing part mesh');
  gltf.scene.updateMatrixWorld();
  const bounds = new Box3().setFromObject(body);
  expect(bounds.getSize(new Vector3()).multiplyScalar(1000).toArray().map(Math.round)).toEqual([130, 28, 90]);

  // glTF world units are metres, Y up. Sheet coordinates start at B and C.
  function top(x: number, y: number) {
    const ray = new Raycaster(new Vector3((x - 65) / 1000, .05, (45 - y) / 1000), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(body!, false)[0];
    return hit && hit.point.y * 1000;
  }
  for (const x of [12, 118]) for (const y of [12, 78]) {
    expect(top(x + 3.2, y)).toBeUndefined();
    expect(top(x + 3.4, y)).toBeCloseTo(14 - depth);
    expect(top(x + 5.4, y)).toBeCloseTo(14 - depth);
    expect(top(x + 5.6, y)).toBeCloseTo(14);
  }
  expect(top(65 + 10.9, 45)).toBeUndefined();
  expect(top(65 + 11.1, 45)).toBeCloseTo(28);
  expect(top(65 + 21.9, 45)).toBeCloseTo(28);
  expect(top(65 + 22.1, 45)).toBeCloseTo(14);
  for (const x of [30, 100]) {
    expect(top(x + 7.9, 45)).toBeCloseTo(8);
    expect(top(x + 8.1, 45)).toBeCloseTo(14);
    expect(top(x, 64.9)).toBeCloseTo(8);
    expect(top(x, 65.1)).toBeCloseTo(14);
    expect(top(x + 6.7, 63.7)).toBeCloseTo(8);
    expect(top(x + 7, 64)).toBeCloseTo(14);
  }
  for (const [x, y] of [[.5,45],[129.5,45],[65,.5],[65,89.5]]) expect(top(x,y)).toBeCloseTo(13.5);

  // Weld positions across normal seams, then require exactly one directed
  // edge in each direction. Positive signed volume checks global orientation.
  const { index, attributes } = body.geometry;
  const points = Array.from({ length: attributes.position.count }, (_, i) =>
    new Vector3().fromBufferAttribute(attributes.position, i));
  const edges = new Set<string>();
  let volume = 0, seatArea = 0;
  for (let i = 0; i < index!.count; i += 3) {
    const [a,b,c] = [0,1,2].map(d => points[index!.getX(i+d)]);
    const normal = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    if (normal.lengthSq() < 1e-16) throw Error('Degenerate triangle');
    volume += a.dot(normal) / 6;
    // The swept area is bounded by polygonal rims. Measure their actual
    // annular floors so the depth check is independent of chord resolution.
    if ([a,b,c].every(v => Math.abs(v.z - (14 - depth)) < 1e-4)) seatArea += normal.z / 2;
    for (const [u,v] of [[a,b],[b,c],[c,a]]) {
      const key = u.toArray().join() + '/' + v.toArray().join();
      if (edges.has(key)) throw Error('Repeated directed edge ' + key);
      edges.add(key);
    }
  }
  expect([...edges].filter(key => !edges.has(key.split('/').reverse().join('/')))).toEqual([]);
  const nominal = 130*90*14 - (130+90-4/3) + Math.PI*(22**2*14 - 11**2*28)
    - 2*6*(16*40 - (4-Math.PI)*4**2) - 4*Math.PI*(3.3**2*(14-depth) + 5.5**2*depth);
  expect(Math.abs(volume - nominal) / nominal).toBeLessThan(.0005);
  const records = gltf.asset.extras!.pmi as { name: string; value: number; text: string; bundle: string }[];
  expect(records).toHaveLength(37);
  expect(records.find(r => r.name === 'MountSize.CounterboreDepth')).toMatchObject({ value: depth, text: '4X ↧' + depth, bundle: 'Mounting' });
  expect(records.find(r => r.name === 'MountSize.CounterboreDiameter')).toMatchObject({ value: 11, text: '4X Ø11' });
  expect(Math.abs(seatArea / (4 * Math.PI * (5.5**2 - 3.3**2)) - 1)).toBeLessThan(.007);
  return { volume, seatArea };
}

test('the bearing mount handoff keeps all drawing requirements when Design PMI is hidden', async ({ page }, info) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Bearing mount', exact: true }).click();
  await expect(page.locator('.status-ready')).toHaveText('Ready', { timeout: 90_000 });
  const bodies = [];
  for (const depth of [6.5, 7]) {
    if (depth === 7) {
      await page.getByRole('tab', { name: /^Parameters/ }).click();
      const input = page.getByLabel('Parameter headSeatDepth', { exact: true }).locator('input').first();
      await input.fill('7');
      await input.press('Enter');
      await expect(page.locator('.status-ready')).toHaveText('Ready');
    }
    const filters = page.getByRole('group', { name: 'Visible PMI bundles' });
    await filters.getByRole('button', { name: 'None', exact: true }).click();
    await page.getByRole('button', { name: 'Export ▾' }).click();
    for (const name of [/^glTF \/ GLB/, /SVG drawing/, /PDF drawing/, /PowerPoint drawing/])
      await page.getByRole('checkbox', { name }).check();
    const event = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: 'Download ZIP · 5 formats' }).click();
    const path = info.outputPath('mount-' + depth + '.zip');
    await (await event).saveAs(path);
    const files = unzipSync(await readFile(path));
    const file = (ext: string) => files[Object.keys(files).find(name => name.endsWith(ext))!];
    expect(strFromU8(file('.pdf').slice(0, 5))).toBe('%PDF-');
    const svg = strFromU8(file('.svg'));
    const pptx = unzipSync(file('.pptx'));
    const slides = ['1','2'].map(i => strFromU8(pptx['ppt/slides/slide' + i + '.xml']));
    expect(svg.match(/data-page=/g)).toHaveLength(2);
    for (const sheet of [svg, slides[1]]) {
      expect(sheet).toContain('BASIC AXIS LOCATIONS');
      expect(sheet).toContain('4X Ø11');
      expect(sheet).toContain('4X ' + depth + '<');
      expect(sheet).not.toContain('↧');
    }
    bodies.push(await checkGeometry(file('.glb'), depth));
  }
  // The only revision is an extra 0.5 mm of annular material removed at four seats.
  expect(bodies[1].seatArea).toBeCloseTo(bodies[0].seatArea, 4);
  expect(bodies[0].volume - bodies[1].volume).toBeCloseTo(bodies[0].seatArea * .5, 4);
});
