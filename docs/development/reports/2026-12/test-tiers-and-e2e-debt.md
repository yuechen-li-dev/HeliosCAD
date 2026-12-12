# Test tiers and browser-test debt

The browser suite had no run that was expected to pass. Thirteen Playwright configs each covered an area at its own
window size, and the default config ran every spec at 1280 × 720, where the workspace hides its toolbar (below
1350 px): tests that opened the command palette from it waited out their two-minute timeout. Builds on the dev
server run on the interpreted .NET WebAssembly runtime, 20–150× slower than native, so geometry-heavy tests timed
out too.

## What changed

- **One config, a project per area** (`playwright.config.ts`): `graph`, `intellidraft`, `language`, `shell`, `mvp`,
  `rest`, each at the window its tests were written for. Eleven subset configs are gone. The local AI author,
  production bundle, deployed release and packaged graph qualification keep their configs (they need other
  servers). The canonical showcase models and the Helix Worker benchmark take minutes on the interpreted runtime and
  run with `HELIOS_E2E_SHOWCASE=1`. Leviathan starts fresh each run: its data is under `test-results`, which every
  run clears, and the discovery tests count what earlier runs published.
- **Kernel tests** (`*.kernel.test.ts`, the `kernel` Vitest project): the SDK's runtime booted in Node in about a
  second (`src/test/kernel.ts`). Every gallery example compiles (the five slow ones under `HELIOS_KERNEL_SLOW`,
  which CI sets, or when the AOT runtime is installed); the keyed-hole and Compose-top flows run against the compiler
  in about six seconds. The nine per-example gallery browser tests became one.
- **Smoke set**: `npm run test:e2e:smoke`, eight tagged tests across the areas.
- **Dev page loads**: Monaco is prebundled (`optimizeDeps`, with the same sanitizer patch as the build). A page
  load makes about 760 requests instead of 1,470; time to Ready went from about 7.7 s to 6.1 s on the 2-core
  sandbox.
- **Shift+Alt+F** formats on Linux: Monaco binds Format Document to Ctrl+Shift+I there.
- **Stale tests** rewritten for their intent rather than patched: the export menu replaced the Export STEP button;
  the AI Author's reference upload is a second file input; completions are filtered by a typed prefix; text that
  CSS capitalises is matched as authored; the discovery STEP is compared with the shipped file, not a pinned hash;
  statusbar items that no longer exist are dropped; the responsiveness test checks the page thread during one long
  Worker build instead of timing a second build and an export; the reopened project is picked by searching from
  the framed centre instead of at fixed pixels.

## Kernel slowdowns the tests exposed (Aetheris)

- Edge-bound refinement re-evaluated unused normals for every edge and triangle on every pass: 1.2M surface
  evaluations for the Helix entry, now 203k (bit-identical mesh). The Helix build in a browser Worker took 152 s;
  `helix-palette` now passes in about a minute.
- An extruded ellipse's side meshed with 102,592 triangles; it is now one band on the rims' samples (396 triangles
  for the part). The IntelliDraft ellipse test passes.

See Aetheris `docs/development/reports/2026-12/display-tessellation-slowdowns.md`.

## Result

Full dev-server suite, 2-core sandbox, one worker: 130 tests, 125 passed, 3 skipped (provider-key tests that
need credentials), 2 failed and then fixed and rerun alone (`telos-reopen`, `worker-responsiveness`); 57 minutes.

| Project | Tests | Minutes |
| --- | ---: | ---: |
| graph | 47 | 21.5 |
| rest | 29 | 16.1 |
| intellidraft | 22 | 9.4 |
| language | 19 | 5.0 |
| shell | 12 | 3.7 |
| mvp | 1 | 0.3 |

## Left

- The suite is still about an hour on two cores: page load plus a build per test. The next large cut is running the
  dev server's Workers on the AOT runtime (`AETHERIS_DEV_AOT=1`, needs `npm run sdk:install:production`), which
  could not be built here (the AOT clang step needs more than 5.4 GB).
- Each page boots two .NET runtimes (the geometry Worker and the language Worker).
- The 39 effect-dependency lint warnings that predate the lint config.
