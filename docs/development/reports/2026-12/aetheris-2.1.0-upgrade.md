# Helios with Aetheris 2.1.0

The previous Helios pin was `0a8b8f4d`. The candidate is
`d198077567509819fa3d378d0b4664d46895d404`. Both checks ran in Chrome
with the interpreted browser SDK. The status bar identified each build.

## Saved workspaces and keyed holes

1. On the old pin, open `fixtures/selection/keyed-mounts.firmament`.
   Name the left bore by picking its wall. Save the source and reopen it.
   Round the entry through `leftBore.Entry` with a 0.5 mm radius.
2. Save the rounded part with an additional STEP asset as a local
   `.helios.zip` workspace. Repeat with the two site rows reversed.
   Export STEP from both workspaces.
3. On the candidate, open both old ZIPs in the browser and download them
   again. Compare the manifest, source and STEP attachment after unzipping.
   All three were byte-identical to their respective originals.
4. Export STEP and inspect the four exports independently in FreeCAD 1.0.2.
   Every export contained one valid solid with nine faces, volume
   13,946.561722 mm³ and a single torus of minor radius 0.5 mm centered at
   (−15, 0, 7.5) mm. The round stayed on the left through the row swap.
5. Open the old named source on the candidate. The two wall picks report
   `mounts.right` and `mounts.left`. Only the left pick offers
   `Selection leftBore`. The graph regression now repeats the save, reload,
   wall picks, preview and apply on a single build.

The pin already supported the keyed pattern syntax. This checks persistence
of authored references across these revisions. Raw face numbers can change.
The check covers local files, without a cloud account or a native host.

## Reproduce the single-build checks

After building the pinned SDK and Release CLI as sibling projects, run
the following in HeliosCAD from PowerShell.

```powershell
npm run docs:check
npm run lint
npx tsc -b
$env:HELIOS_KERNEL_SLOW = '1'
npm test -- --maxWorkers=2
npx playwright test --config playwright.graph.config.ts -g "a keyed Pattern hole"
```

All 362 unit and kernel tests passed, including the slow gallery builds.
The Chrome graph check passed on both pins. The old test assumed LF on
download. The check now normalizes CRLF only for its text assertion and
reopens the original download. Both runs also logged a Monaco semantic
token range warning. Editor highlighting was outside this check.

Standalone packaging uses the SDK directory linked in `package.json`.
The frontend job caches its compiled runtime and passes the built application
and notices to the packaging jobs. They no longer copy an unused 2.0.0 tarball.
