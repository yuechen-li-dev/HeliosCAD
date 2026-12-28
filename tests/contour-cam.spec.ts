import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

test('mounted plate revision drops old programs and carries its recut decision into Quotes', async ({ page }) => {
  test.setTimeout(240_000);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const download = button('Download review ZIP');
  async function review() {
    await expect(download).toBeEnabled({ timeout: 100_000 });
    const next = page.waitForEvent('download');
    await download.click();
    const files = unzipSync(await readFile(await (await next).path()));
    const manifest = JSON.parse(strFromU8(files['manifest.json']));
    expect(Object.keys(manifest.sha256)).toHaveLength(Object.keys(files).length - 1);
    for (const [path, digest] of Object.entries(manifest.sha256))
      expect(createHash('sha256').update(files[path]).digest('hex'), path).toBe(digest);
    return files;
  }

  await page.goto('/');
  await button('CAM').click();
  await button('Contour jaws').click();
  await button('Example · Rounded plate').click();
  await button('Generate & verify').click();
  const original = await review();
  expect(Object.keys(original).filter(path => path.endsWith('.ngc')).sort())
    .toEqual(['mounted/program.ngc', 'turn/op10.ngc', 'turn/op20.ngc']);
  await button('Try R3.5 revision').click();
  await expect(button('Verify revision')).toBeEnabled();
  await expect(download).toBeDisabled();
  await expect(button('Quote this job')).toBeDisabled();
  await button('Verify revision').click();
  const revised = await review();
  expect(Object.keys(revised).some(path => path.endsWith('.ngc'))).toBe(false);
  expect(JSON.parse(strFromU8(revised['reuse.json'])).review.decision).toBe('Recut');
  expect(JSON.parse(strFromU8(revised['inspection/report.json'])).allReachable).toBe(true);
  await button('Quote this job').click();
  await page.getByLabel(/New blank pair/).fill('60');
  await expect(page.getByText('$60.00 saved before margin')).toBeVisible();
});
