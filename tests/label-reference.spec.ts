import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { clickWorld } from './clickWorld';
import { replaceEditorSource } from './editor';

const output = 'artifacts/local/label';
const plate = `Model Plate {
  units: mm
  Profile outline = Rect2 { center: [0mm, 0mm]; size: [80mm, 40mm] }
  Compose part {
    Base stock { profile: outline; from: 0mm; to: 10mm }
    Hole<Shaft> bore { on: +Z; center: [0mm, 0mm]; diameter: 12mm; end: ThroughAll }
  }
}
`;
const records = (page: Page) => page.getByLabel('PMI records', { exact: true });
const annotations = (page: Page) => page.getByLabel('PMI annotations', { exact: true });
const ready = (page: Page) => expect(page.locator('.status-ready')).toContainText('Ready');

async function open(page: Page) {
  await mkdir(output, { recursive: true });
  await page.goto('/local'); await ready(page);
  await replaceEditorSource(page, plate);
  await page.keyboard.press('ControlOrMeta+Enter');
  await ready(page);
  await page.getByRole('button', { name: 'Top', exact: true }).click();
}
test('an edge takes a reference dimension in one click, and a tolerance once a datum gives it a place to start', { tag: '@smoke' }, async ({ page }) => {
  await open(page);
  // The long top edge, outside the Label tab: one click writes the reference. No datum exists.
  await clickWorld(page, [20, -20, 10]);
  const actions = page.getByRole('group', { name: 'Selected edge actions' });
  await actions.getByRole('button', { name: 'Reference (80.000)', exact: true }).click();
  await ready(page);
  await page.getByRole('tab', { name: 'Label', exact: true }).click();
  await expect(records(page)).toContainText('RefLength');
  await expect(records(page)).toContainText('(80)');
  await expect(annotations(page)).toContainText('(80)');
  await expect(records(page)).not.toContainText('Measured from datum');

  // In the Label tab the bore's rim offers the reference first and the toleranced size second.
  await clickWorld(page, [6, 0, 10]);
  await expect(page.getByRole('radio', { name: 'Reference (Ø12.000)', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Diameter Ø12.000', exact: true })).toBeEnabled();
  const reference = page.getByRole('form', { name: 'Add Reference', exact: true });
  await expect(reference.getByLabel('Source to write', { exact: true })).toHaveText('Reference RefDiameter { target: face(bore.Wall) }');
  await reference.getByRole('button', { name: 'Apply', exact: true }).click();
  await ready(page);
  await expect(annotations(page)).toContainText('(Ø12)');

  // One end becomes a datum: the reference that ends on it says so, and nothing else changes.
  await page.getByRole('button', { name: 'Right', exact: true }).click();
  await clickWorld(page, [40, 8, 5]);
  await page.getByRole('form', { name: 'Add Datum', exact: true }).getByRole('button', { name: 'Apply', exact: true }).click();
  await ready(page);
  await expect(records(page)).toContainText('Measured from datum A.');
  await expect(records(page)).toContainText('(80)');
  await page.screenshot({ path: `${output}/reference-with-datum.png` });

  // It becomes a requirement only with a tolerance, keeps its name, and starts at the datum.
  await records(page).getByRole('button', { name: 'Tolerance RefLength…', exact: true }).click();
  const size = page.getByRole('form', { name: 'Add Distance', exact: true });
  await expect(size.getByLabel('Name', { exact: true })).toHaveValue('RefLength');
  await expect(size.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await size.getByLabel('Upper + (mm)', { exact: true }).fill('0.1');
  await size.getByLabel('Lower − (mm)', { exact: true }).fill('0.2');
  await size.getByRole('button', { name: 'Apply', exact: true }).click();
  await ready(page);
  await expect(records(page)).toContainText('PlusMinus(0.1mm, 0.2mm)');
  await expect(annotations(page)).toContainText('80 +0.1/-0.2');
  await expect(annotations(page)).not.toContainText('(80)');
  await expect(annotations(page)).toContainText('(Ø12)');
  await page.screenshot({ path: `${output}/reference-promoted.png` });
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('Distance RefLength');
});
