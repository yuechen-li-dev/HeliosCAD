import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const folder = 'fixtures/project-mail', emails = readdirSync(folder).filter(f => f.endsWith('.eml')).map(f => join(folder, f));

test('a buried change becomes a deliverable, and only the right person approves @smoke', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Project' }).click();
  await page.getByRole('button', { name: 'Power header', exact: true }).click();
  const project = page.getByRole('dialog', { name: 'Project' });
  await expect(project.getByRole('region', { name: 'Needs attention' })).toContainText('8 days late', { timeout: 60_000 });

  // One message for everything Dana owes. Nothing is sent.
  await project.getByRole('button', { name: 'Draft reminder' }).first().click();
  await expect(project.getByLabel('Message')).toHaveValue(/1\. Yearly volume[^]*2\. Drawing set/);
  await expect(project.getByRole('link', { name: 'Open in mail app' })).toHaveAttribute('href', /^mailto:dana\.whit/);
  await project.getByRole('button', { name: 'Close' }).click();

  await project.getByRole('button', { name: /^Mail/ }).click();
  await project.getByLabel('Add emails').setInputFiles(emails);
  const letter = project.getByRole('article');
  await expect(letter).toHaveAttribute('aria-label', /Shipping address/);
  await expect(letter.getByAltText('Attached picture image003.png')).toBeVisible();
  for (const box of await letter.getByLabel('Add a change request').all()) await box.check();
  await letter.getByRole('button', { name: 'File it' }).click();

  // Purchasing says approved: no box to record it.
  await expect(letter).toContainText('Sam Ortiz is not someone who can approve');
  await expect(letter.getByLabel(/Record approval/)).toHaveCount(0);
  for (let i = 0; i < 6; i++) { await letter.getByRole('button', { name: 'Skip' }).click(); }
  await letter.getByLabel('Record approval of Drawing set rev A').check();
  await letter.getByRole('button', { name: 'File it' }).click();
  await expect(letter).toHaveCount(0);

  await project.getByRole('button', { name: 'Documents' }).click();
  await expect(project.getByRole('row', { name: /Drawing set/ })).toContainText('Dana Whit10 Feb');
  await project.getByRole('button', { name: 'Board', exact: true }).click();
  const work = project.getByRole('region', { name: 'In work' });
  await expect(work).toContainText('Can we also make the pins 0.5 mm longer?');
  await project.getByRole('button', { name: /Yearly volume.*Waiting for/ }).dragTo(project.getByRole('region', { name: 'Done' }));
  await expect(project.getByRole('region', { name: 'Done' })).toContainText('Yearly volume');
  await project.getByRole('button', { name: 'Undo' }).click();
  await expect(project.getByRole('region', { name: 'Waiting' })).toContainText('Yearly volume');

  // It is text in the workspace, and it is still there after a reload.
  await project.getByRole('button', { name: 'Edit as text' }).click();
  await expect(page.locator('.monaco-editor').first()).toContainText('Project PowerHeader', { timeout: 60_000 });
  await expect(page.locator('.workspace-identity')).toContainText('Saved locally', { timeout: 20_000 });
  await page.reload();
  await page.getByRole('region', { name: 'Local drafts' }).getByRole('button', { name: /^Power header/ }).click();
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Project' })).toContainText('pins 0.5 mm longer', { timeout: 60_000 });
});

test('a new design starts a plan, and waiting asks for whom', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New assembly' }).click();
  await page.getByRole('button', { name: 'Project', exact: true }).click({ timeout: 60_000 });
  const project = page.getByRole('dialog', { name: 'Project' });
  await project.getByRole('button', { name: 'Start with the usual deliverables' }).click();
  await expect(project.getByRole('region', { name: 'To do' })).toContainText('PPAP');
  await project.getByRole('button', { name: /^Drawing.*Drawings/ }).click();
  await project.getByLabel('Status').selectOption('Waiting');
  await expect(project.getByRole('region', { name: 'Needs attention' })).toContainText('it does not say for whom');
});
