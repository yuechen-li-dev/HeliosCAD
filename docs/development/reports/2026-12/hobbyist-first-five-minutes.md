# The first five minutes in Helios

15 December 2026 · Helios `4716bb0` · Aetheris `26006dbf`

**Lead with Simple bracket.** Ask someone how wide their shelf support
should be. Change the width in front of them. The hole follows the middle
of the part. They can see a reason to use parametric CAD before anyone has
to explain what a parameter is.

## Local development build after the walkthrough

**Home → Continue editing** reopens an edited local design in the same
browser. A draft contains the source and workspace files, even if the
last edit fails to build. Apply a pending form before leaving. Wait for
**Saved locally** before closing the tab. Clearing site data removes drafts.
Use **Save source** or **Save workspace** for a portable copy and **Open
design** on Home to open the download. Rename an untitled part from the
draft list before reopening it to give its source download a useful name.

I repeated these tasks in Chrome at 1366 × 768 on a local production WASM
build. The four checks in [hobbyist.spec.ts](../../../../tests/hobbyist.spec.ts)
cover the following paths.

- Start a Cylinder, click its top and use **Add bore from top**. A Ø20
  opening on Ø20 stock is refused. Change it to Ø6 and apply. Go Home,
  rename the draft, open a different example, reload, resume and open the
  downloaded source again. The spacer is 20 mm tall.
- Open a drilled 60 × 25 × 4 mm tag. In Front view, pick each upright
  edge in turn and apply a 5 mm fillet. Both remain editable.
- Open a portable workspace, leave a syntax error in Source, reload
  and download the recovered workspace. The asset text and root survive.
- Block draft storage, edit the bracket and cancel Home. Download a copy
  from the warning and verify the latest edit is present.

Both STEP downloads reimported as one enclosed solid. In each binary
STL every directed triangle edge has exactly one reverse. Mesh volume
was 0.65% below analytic for the spacer and 0.015% below for the tag.
Use STEP for exact curves. The observations below describe the original build.

## Live demo

1. On the home page, open **Simple bracket**. Dismiss the white tip if
   it covers the upright. Pick **Parameters** under the graph. Change
   **footLength** from 30 to 55 mm and press Enter.
2. Pick **Top** and wait for the view to settle. Click **Add hole** in
   the bottom Features toolbar. Click near the free end of the large face.
   Drag the gold ring. Set **Center X** to 40 mm and **Y placement** to
   **Centre across width**. Leave the 6 mm through hole. Click **Apply**.
3. Switch to **Iso**. Ask for a new width. Reopen **Parameters**, scroll
   down, change **width** from 20 to 36 mm and press Enter. Click **Top**
   to check the two margins. Drag the model to see through the hole.
4. **Save source** downloads the editable design. For a slicer, pick
   **Export**, check **STL**, uncheck **STEP AP242**, then download.
   To reopen a saved design, open the editor via any example and use
   **Open file**. The gallery has no obvious local file opener.

For a quick reset, open `bracket-20.firmament` from the demo pack and
start at step 3. Both versions have a 55 mm foot, 40 mm upright and 3 mm
wall. The number in each filename is the width in millimetres.

## What I tried

I used Skydive in Windows Chrome against the local production WASM build
on a fresh origin. I used the visible UI, mouse, keyboard and accessibility
tree. I kept Source closed. I checked the implementation after the tasks.
Times include automation and inspection overhead. This is one simulated
first-time session, with no measured human success rate.

| Task | Outcome |
| --- | --- |
| Make a key tag from New part | First STL download in about 3 min 32 s from opening the home page. 60 × 25 × 4 mm, Ø5 through, center 7 mm from the end, one R5 corner. Undo removed the hole, Redo restored it. |
| Correct an oversized fillet | R12 was refused. The panel gave the working range of 0.01 to 9.98 mm. R5 worked without restarting. This is the error experience to copy. |
| Match the other corner | Blocked. The opposite vertical edge was selectable. Both tools were disabled because this Box already had one single-edge finish. Editing the old radius cannot round the other corner. |
| Save and come back | Save source produced `untitled-part (3).firmament`. Open file restored the exact dimensions, hole and fillet as editable features. My projects was empty and showed HTTP 502 without a local account server. This result applies to this standalone run only. |
| Customize the bracket | About 77 seconds from opening the example through resizing, placing a centered hole, widening, inspecting and orbiting. Enter committed a parameter. Dragging over its value selected text. |
| Make a round spacer | New part → Cylinder → Preview → Apply worked. Selecting its top cap offered no direct hole action. Add hole in the inspector was available. Center (0, 0), +Z, Through all failed at both Ø6 and Ø3 on a Ø20 × 20 mm cylinder. Cancel recovered the solid. |

## What to fix first

### 1. Protect a beginner's work

Clicking the logo after editing the bracket returned to the gallery with
no prompt. Back took me to a blank browser tab. Forward showed the gallery,
with no obvious resume action. The local workspace lives in component state
and Home clears it. A source download and an account project are different
actions, but the interface leaves the user to discover that.

Offer **Continue editing** and **Open design** on Home. Keep the current
local draft while browsing examples. Before replacing unsaved work, give
a choice to save, stay or discard. Give editable downloads a name and show
how to reopen them. Prove this with an edited part, Home, a second example
and a reload. Keep the account server optional for local work.

### 2. Make the first edit obvious

New part asks about replacing an existing body and preserving references.
It shows X, Y and Z, a disabled Apply button and a Preview button far below.
Enter did nothing in this form. The bracket's parameter editor committed on
Enter, while hole placement automatically previewed. In the bracket, small
graph cards own the most space and the last dimension needs nested scrolling.
At 1366 × 768 the white workflow tip also overlapped the upright.

Start a fresh part with shape pictures and **Length, Width, Thickness**
or **Diameter, Height**. Show the actual changing solid as the user types,
using the existing checked preview. Keep one explicit commit. For examples
with exposed dimensions, put those dimensions beside the model on open.
Make Graph, Source and the detailed Inspector available on demand.
A drag handle on each dimension should preview continuously and create
one undo step when released. Let Enter accept a valid value and Escape
restore it. Keep keyboard entry for exact sizes.

### 3. Honor the click and explain the remaining material

Clicking near the end of the tag and then **Add hole on selected face**
started the ring at (0, 0). Starting with the tool on the bracket preserved
the clicked point. The tag needed two exact coordinates after dragging.
Dragging to the end stopped at X = 27.48999 mm. With a 30 mm half-length
and 2.5 mm radius, the remaining wall was just 0.01001 mm. Preview was
ready, with no indication of the wall thickness.

Keep the pick position when entering the tool. Offer a visible centerline
snap and a distance to the nearest edge. Show the wall thickness as the
ring moves. Separate the geometric clearance check from process-specific
print advice. The smallest valid gap in the kernel has no universal meaning
for a printer. On the bracket, bring **Centre across width** out of the
placement menu. That is the most valuable interaction I found.

### 4. Close the two geometry gaps before advertising these projects

- **Round spacer.** The Add Hole panel asked me to click a flat face while
  the viewport said no face accepted a click. Reducing the size as directed
  repeated `firmament-v2-modify-target-not-solid`. In Aetheris,
  `FirmamentV2MechanicalBinding.cs` checks for Box on this path. Start with
  the centered axial through hole on Cylinder. Until supported, explain
  the limitation before placement and remove the size advice for this case.
- **Rounded tag.** Aetheris `SingleEdgeFinishSelection.UnavailableReason`
  rejects another single-edge operation on `BoxSingleEdgeFinish`. Show
  that limit upfront. Qualify independent matching parallel corner rounds
  on drilled stock, including collision checks, before offering **Round all
  corners**. A face rim changes different edges.

### 5. Make a finished object easy to take away

Offer **Download STL for 3D printing** alongside **Save editable design**.
Keep the full format chooser for multi-file exports. The first STL selection
silently kept STEP checked, changing the download to a ZIP. Replace terms
like SurfaceMeshIR in the initial choice with practical file uses and units.

## Independent checks

I checked the downloaded binary STL outside Helios. The key tag had 932
triangles, 466 distinct positions and one reverse partner for every directed
edge. Its extents were 60 × 25 × 4 mm. The hole spanned X = 20.5 to 25.5
in the centered box frame. Signed mesh volume was 5900.00001 mm³ against
5900 mm³ nominal. I did not slice or print it.

I separately replayed the bracket workflow with Playwright in Chrome at
1366 × 768, fixing the local X coordinate to 40 mm for repeatability.
A rapid click immediately after switching views and tools missed the part
once. Waiting for the view to settle worked. That is a timing observation,
not a diagnosis. The two saved sources both contained `width / 2`. Each
downloaded STL had 904 triangles and paired edges. Checking the actual bore
walls gave a 3 mm radius at X = 43 mm in model coordinates. Its Y center
moved from −10 to −18 mm as the width grew from 20 to 36 mm. Both bores
ran through the full 3 mm foot.
