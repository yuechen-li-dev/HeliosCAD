import { defineConfig, type Project } from '@playwright/test';
import { resolve } from 'node:path';

/**
 * Every browser test that runs against the development server, as one suite. Each area is a project with the window
 * its tests were written for; run one with `--project graph`, the quick set with `npm run test:e2e:smoke`.
 *
 * Kept apart, with their own servers: the local AI author (playwright.author.config.ts), the production bundle
 * (playwright.production.config.ts), a deployed release (playwright.release.config.ts) and a packaged graph
 * qualification (playwright.graph.config.ts, used by scripts/qualify-standalone.mjs).
 *
 * Checks that need the compiler but not a browser belong in the kernel tests (`*.kernel.test.ts`, run by `npm test`):
 * they boot the same runtime in about a second.
 */
const elsewhere = ['agent-review.spec.ts', 'author-local.spec.ts', 'worker-production-bundle.spec.ts'];
const area = (name: string, testMatch: string[], width: number, height: number, timeout = 120_000): Project =>
  ({ name, testMatch, timeout, use: { viewport: { width, height } } });

const areas: Project[] = [
  area('graph', ['graph-authoring.spec.ts', 'hole-playtest.spec.ts', 'viewport-fallback.spec.ts'], 1600, 1000, 180_000),
  area('intellidraft', ['intellidraft.spec.ts'], 1440, 1000),
  area('language', ['language-x2.spec.ts', 'language-experience.spec.ts', 'editor-presentation.spec.ts', 'learning.spec.ts', 'solidworks.spec.ts'], 1600, 1100),
  area('shell', ['ui-polish.spec.ts', 'branding.spec.ts', 'gallery.spec.ts'], 1440, 1000),
  area('mvp', ['mvp-ux-x0.spec.ts'], 2560, 1440),
];
// The canonical showcase models (ATLAS, guitar, house) and the Helix Worker benchmark take minutes on the interpreted
// development runtime; they qualify the production AOT bundle. HELIOS_E2E_SHOWCASE=1 adds them, against HELIOS_SHOWCASE_URL when set.
const showcase = ['showcase-x0.spec.ts', 'project-loading.spec.ts', 'wireframe-gallery.spec.ts', 'surface-inspection.spec.ts', 'worker-sdk.spec.ts', 'worker-helix-performance.spec.ts', 'planetary-motion.spec.ts', 'model-views.spec.ts'];
if (process.env.HELIOS_E2E_SHOWCASE === '1') areas.push({ ...area('showcase', showcase, 1920, 1080, 600_000),
  use: { viewport: { width: 1920, height: 1080 }, ...(process.env.HELIOS_SHOWCASE_URL ? { baseURL: process.env.HELIOS_SHOWCASE_URL } : {}) } });
const named = areas.flatMap(project => project.testMatch as string[]);
// The workspace hides its toolbar (the palette button among it) below 1350 px; these tests use it.
const rest: Project = { name: 'rest', testIgnore: [...named, ...showcase, ...elsewhere], use: { viewport: { width: 1600, height: 1000 } } };

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium', channel: 'chrome', trace: 'retain-on-failure' },
  projects: [...areas, rest],
  webServer: [
    {
      command: 'dotnet run --project ../Leviathan/src/Leviathan.Server/Leviathan.Server.csproj --no-launch-profile --urls http://127.0.0.1:5189',
      url: 'http://127.0.0.1:5189/api/auth/csrf',
      // A fresh server for every run: its data lives in test-results, which each run clears, and the discovery
      // tests count what earlier runs published.
      env: { ASPNETCORE_ENVIRONMENT: 'Development', LEVIATHAN_DATA_DIR: resolve('test-results', 'leviathan-data') },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    { command: 'npm run dev -- --host 127.0.0.1', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI, timeout: 120_000 },
  ],
});
