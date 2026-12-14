# Developing Helios

For downloads and everyday use, start with the [README](README.md). This guide
covers source builds, application boundaries and checks for contributors.

## Build the local editor

Use Node.js 26, npm and .NET SDK 10.0.401 with the `wasm-tools` workload.
Clone Aetheris and HeliosCAD as sibling directories. Use the Aetheris revision
in `standalone-sources.json`; the default branch can contain newer, unqualified work.

```powershell
git clone https://github.com/yuechen-li-dev/Aetheris.git
git clone https://github.com/yuechen-li-dev/HeliosCAD.git
cd HeliosCAD
$pins = Get-Content standalone-sources.json | ConvertFrom-Json
git -C ../Aetheris checkout --detach $pins.aetheris
dotnet workload install wasm-tools
npm run sdk:link
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:4173/` for the gallery or `/local` for the editor.
Local modeling works without a backend or account. The optional development
terminal runs through Vite on loopback; it is absent from production packages.

`sdk:link` builds the sibling browser SDK and Telos renderer before installing
Helios's npm dependencies. Run it before the first `npm install`. The SDK is a
local directory link, so rebuilding it updates the runtime in place. Use the
fast interpreted SDK for iteration; `sdk:install:production` builds the AOT SDK.
Keep `package-lock.json` and the SDK directory dependencies intact.

## Compare the planetary preview paths

The experiment requires an Aetheris SDK with the prism planner. Build that
checkout before running the benchmark. The standalone release pin predates
the experiment. The editor keeps the standard mesh by default. Open
`/local?tessellation=cpu`, `/local?tessellation=webgpu` (worker readback),
or `/local?tessellation=resident` (direct Telos draw) and load the planetary
project. All three keep exports on the original kernel path.

```powershell
node scripts/benchmark-planetary.mjs 3
node scripts/benchmark-planetary.mjs 3 --aot
node scripts/benchmark-planetary.mjs 9 --aot --telos
node scripts/benchmark-planetary.mjs 9 --aot --telos --profile
```

To benchmark edits on one live model, use either of these commands.

```powershell
node scripts/benchmark-planetary.mjs 9 --aot --edits
node scripts/benchmark-planetary.mjs 9 --aot --edits --telos --profile
```

The first runs the default kernel. The second keeps a resident Telos scene
alive and checks compute dispatches and mesh preparation counts. Both
alternate the sun bore between 14 and 16 mm, rebuild identical inputs,
reject a phase error, recover, change carrier depth and resize the plate
in the included file. They fail on unexpected definition replacements.
The medians cover the bore edits and unchanged rebuilds separately.

For the fresh-session benchmarks, add `--profile` to log kernel time per definition, warm phase medians and
allocated bytes for assembly meshing. Phase times include child work.
The cold run hashes positions, normals, triangle indices, face ranges
and picking edges after drawing. Compare these hashes for the same
backend across revisions. Reading the arrays materializes CPU copies
in resident mode, so timed runs skip that step.

Use Chrome and the installed SDK. All AOT commands require the production
SDK build. Each fresh-session mode starts a separate worker, checks the first model for
closed seams and winding, then times fresh model sessions in rotating order.
Compare warm medians for total compile time and meshing. The GPU timestamp
covers the compute pass only. Dispatch and readback include data transfer.
For the GPU contribution compare the two prism modes with each other. Both
reuse the same cap triangulation, unlike the original kernel baseline.

The `--telos` comparison requires hardware WebGPU and a matching Telos build.
It compares the three prism modes through a shaded frame and a first pick.
The cold check copies the actual Telos storage buffers for comparison and
checks a grid of face picks. Timed resident frames never copy them back.
`firstFrame` includes compilation, worker transfer and the GPU queue fence.
`prepareAndDraw` sums SDK prism work and the time from scene submission to
that fence, excluding compiler work, worker transfer and scene conversion.

## Package a Claude artifact

After linking the sibling SDK, run `npm run build:artifact`. The command writes
the static site and `publish.json` under `artifacts/local/helios-artifact/`.
Use the manifest's arguments in the Claude Artifact publisher. They include
download support. When updating a published artifact, pass its existing URL.

The artifact uses the interpreted WASM runtime. Saving and exporting ask for
download confirmation, and formats the publisher cannot deliver directly
are wrapped in a ZIP.

`npm run build:artifact -- --claude` builds Helios Nightly, the Claude edition,
under `artifacts/local/helios-nightly/`. It differs from the artifact edition
in two ways:

- The AI Author uses the viewer's own Claude through the artifact's `sample`
  capability, with no key, provider choice or Helios server. Each request is
  one step of up to six. In each step Claude edits the candidate, builds it
  and fixes the diagnostics using the compiler tools the other providers use.
- Checkpoints are kept in the viewer's private `data/users/<id>/checkpoints`
  in the artifact's database. Writing there needs Contributor access or
  above. View-only visitors, and checkpoints over 250 KB, stay in the
  browser.

The brand and the description show the Aetheris and Helios commits the build
was made from. Publish it to its own artifact; updates pass that URL.

When you update a published build, send every file in `publish.json`, not
just the files whose names changed. `aetheris-runtime/_framework/dotnet.js`
keeps its name, but it lists the fingerprinted assemblies of its own build.
Without it, the published page asks for files that are gone, and the worker
never gets past "Initializing Aetheris Worker". Remove the previous build's
fingerprinted files in the same publish.

## Application boundaries

- **Aetheris owns CAD and language semantics.** Firmament source is the saved
  design. Its compiler owns validation, construction, geometry, source mapping
  and export. Use its existing services when adding editing capabilities.
- **Helios owns the workspace UI.** The graph and IntelliDraft perform source
  edits through the public SDK. Preview/apply, source revisions and recovery
  protect the accepted model when an edit is invalid or a build finishes late.
- **The browser SDK owns the runtime bridge.**
  [AetherisWorkerClient](src/sdk/AetherisWorkerClient.ts) serializes geometry
  work through a dedicated Worker. A separate language Worker serves the editor.
  [FirmamentLanguageClient](src/source/FirmamentLanguageClient.ts) adapts the
  language service to [SourcePanel](src/source/SourcePanel.tsx) and Monaco.
- **Leviathan owns the optional backend and native host.** It handles local
  identity, project storage, native AI connections and host lifetime. The
  standalone package uses the local profile. Hosted community/account features
  have separate deployment and authentication requirements.

See [graph editing](docs/public/graph-modeling.md), [IntelliDraft](docs/public/intellidraft.md),
[AI connections](docs/public/ai-connections.md) and [export contracts](docs/public/exports.md)
for behavior contributors should preserve. Historical implementation and
qualification reports live under `docs/development/reports` and `docs/release`.

## Run the optional backend

Leviathan and Dominatus must also be sibling checkouts. From HeliosCAD, use
the same source pins loaded above:

```powershell
git clone https://github.com/yuechen-li-dev/Leviathan.git ../Leviathan
git clone https://github.com/yuechen-li-dev/Dominatus.git ../Dominatus
git -C ../Leviathan checkout --detach $pins.leviathan
git -C ../Dominatus checkout --detach $pins.dominatus
cd ../Leviathan
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:LEVIATHAN_DATA_DIR = Join-Path $PWD 'data-local'
dotnet run --project src/Leviathan.Server --no-launch-profile --urls http://127.0.0.1:5189
```

In a second terminal, run `npm run dev` from HeliosCAD. Vite proxies `/api` to
port 5189. `/discover` and `/projects` exercise the backend. Development uses
isolated local data; hosted PostgreSQL/S3 deployment is a separate path.

## Documentation and assets

- `npm run docs:sync` refreshes the offline manual from the pinned Aetheris public
  guides, linked fixtures and Helios's `docs/public`. `docs:check` detects drift.
- `node scripts/sync-showcase.mts` refreshes canonical model sources; the manifest
  records origins and hashes. Requalify a changed example in the browser.
- `npm run branding:export` rebuilds the knot GLB from its Firmament source.
- `dotnet run --project scripts/wireframes -c Release -- .` regenerates gallery
  wireframes. See [showcase provenance](fixtures/showcase/README.md).
- Keep generated captures, downloads, logs and test outputs under ignored
  `artifacts/local/`. Curated documentation images belong under `docs/images/`.

## Checks

```powershell
npm test                  # unit tests (jsdom) and kernel tests (the real runtime in Node)
npm run lint
npm run docs:check
npm run build:fast
npm run test:e2e:smoke    # eight browser tests across the workspace, a few minutes
npm run test:e2e          # every browser test that runs on the dev server
npm run test:learning
```

Tests come in three tiers. Prefer the cheapest one that can see the behaviour:

- **Unit** (`*.test.ts(x)`): components and pure logic in jsdom, with the runtime mocked.
- **Kernel** (`*.kernel.test.ts`): the SDK's runtime in Node, booted in about a second
  (`src/test/kernel.ts`). Use it for anything that is about what the compiler builds, offers or refuses: compiling
  examples, source edits Helios sends, admissions, selectors and supports on the mesh.
- **Browser** (`tests/*.spec.ts`, Playwright): clicks, layout, focus, the viewport. Each test pays a page load and
  a build. The config's projects give each area the window its tests were written for: `--project graph`,
  `intellidraft`, `language`, `shell`, `mvp`, `rest`.

Builds on the development runtime are interpreted .NET WebAssembly, many times slower than production. With the
AOT package installed (`npm run sdk:install:production`), `AETHERIS_DEV_AOT=1` runs the dev server's geometry on
it, and kernel tests use it on their own. The canonical showcase models and the Helix Worker benchmark take minutes
on the interpreted runtime; they run with `HELIOS_E2E_SHOWCASE=1 npx playwright test --project showcase`.

Use browser tests appropriate to the changed workflow. A native .NET test pass
alone does not qualify a change to the production WASM runtime.

## Package and qualify the desktop app

Packaging needs clean source checkouts at the revisions in `standalone-sources.json`.
Run from HeliosCAD with Aetheris, Leviathan and Dominatus beside it:

```powershell
npm run sdk:install:production
npm run build
npm run package:standalone -- win-x64
$env:HELIOS_BROWSER_CHANNEL = 'chrome'
node scripts/qualify-standalone.mjs --usage
```

Set `HELIOS_LEVIATHAN_SOURCE` to an isolated checkout of the pinned host when the
active sibling checkout is on another branch. The production build uses AOT for
geometry work and the standard runtime for page-thread language services. The
qualifier extracts the actual archive, checks its inventory, and exercises startup,
authentication, CAD exports, persistence, shutdown and the full UI usage suite.
Without `--usage`, it still requires the curved AOT trace regression. Credentials
and test data remain in ignored local artifacts. The standalone GitHub workflow
also exercises native platform packaging.

`compose.production.yaml` is the separate hosted deployment candidate, using
PostgreSQL, S3-compatible storage and Caddy. Its configuration has been parsed;
the desktop qualification does not establish a live hosted deployment.
See [deployment boundaries](docs/release/HELIOS-TELOS-X0.md) before using it.
