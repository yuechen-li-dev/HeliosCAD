# Production runtime regressions

`door-draft.firmament` is the construction-only draft captured from the IntelliDraft
door workflow. It intentionally has no material yet. The AOT worker regression
uses the public `languageSketchEdit` trace operation to add a closed Profile;
the UI regression then extrudes that Profile and exports the resulting part.
This is not a standalone finished-part build fixture.

Run `node scripts/qualify-standalone.mjs <archive>` to exercise the packaged
worker. The first clockwise trace forces winding correction, which once
aborted the AOT runtime. The second uses the opposite order. Both run again
on fresh revisions to check that the worker still returns the right draft.
Add `--usage` for 128 alternating traces and the full browser usage suite.
