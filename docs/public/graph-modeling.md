# Make a part through the graph

Use the graph to create a block, drill holes, finish edges and export exact
geometry without writing Firmament. No AI connection is needed.

Drag a card by its header to arrange the graph. Positions stay in the open workspace
when you select cards, edit fields, rebuild, or switch views. This changes the graph
layout only; it does not move a physical part or reorder source declarations.
**Auto arrange** restores the automatic layout for the current graph view.
Manual positions reset when the workspace is closed or the page is refreshed.

The **Parts** graph's links display source dependencies. Cards have no draggable
wire ports: use their fields and **+ Add** to author bodies and features. The
**Assembly** graph retains frame-to-frame dragging to create a mate, with the
mate type chosen before applying the compiler-checked edit.

Assembly ports represent named **mate frames**. Drag from the first, fixed frame
to the second, moving frame, then choose a mate type in **Create mate**. The dialog
shows both frame references; dropping on a part card lets you choose its moving
frame. **Preview → Apply** writes the compiler-checked Firmament `Interface<…>`
and mate definition. These connections have physical assembly meaning. Firmament
source remains authoritative for the graph, fields and resulting placement.

## Adjust a template instance

Open **Adjustable spacer** in the gallery and choose **Dimensions**. A 20 mm
outside diameter allows a bore up to 16 mm. Set the outside diameter to 32.5 mm
and the upper limit becomes 28.5 mm. The spacer's Concept requires at least 2 mm
of material on each side of the bore. This is a choice in the example.

Drag a slider or type an exact value beside it. A preview checks the whole model,
including requirements that cannot be expressed as a slider range. **Apply
dimensions** writes the changes together. **Undo** restores the prior values in
one step. **Cancel** leaves the source untouched.

The controls come from a named specialization of a Template in the same file.
Length, Angle, Int and Float literals are editable. Changing a literal default
adds an argument to that instance. Formulas, free-form records and definitions in other
files stay in **Source**. If a numeric input has no usable pair of limits,
you can still type a value.

### Switch a table preset

Open **Configurable risers** in Examples. In **Dimensions**, change Lower
from **Compact** to **Standard**. The depth limit grows from 40 to 60 mm.
**Only Lower** gives the lower riser its own selection. **All 2 linked**
updates the original Static for every consumer. The depth inputs remain
independent. Try 50 mm for Lower, then switch back to Compact. Reduce the
depth or pick a wider size before applying.

The menu lists typed table selectors. Values below it show what the part
uses after overrides. Hover over a value for its type and origin. A computed
key stays in Source. An independent edit requires a named template argument
bound to a local Static.

When you change a preset, expand **References checked** to inspect faces,
PMI and assembly relationships. **Machining checks** optionally replans one
part using the workspace's `shop.firmament` or the example shop. This checks
new operation targets. Verify any manufacturing output again in CAM.
Missing or retargeted references and failed fits block Apply. Cancel keeps
the original model. Reference comparison currently requires a self-contained
design root.

For sliders, give the parameter a lower and upper bound in a `Require` expression
or a predicate Concept. Helios recognizes comparisons joined by `&&`, named
requirements in Concept bundles, and simple offsets such as
`bore <= outer - 4mm`. A choice expressed with `||` still runs during preview.

## Commands and picking

The action bar under the viewport groups the modeling commands: **Draft**
(**New IntelliDraft part…**), **Features** (holes, **Pocket…**, **Extrude…**,
**Patterns…**), **Finish** (edge and rim fillets and chamfers), **Inspect**
(**Measure**), **Label**, and, with an assembly open, **Assembly**. It applies them to the body
selected in the graph or the viewport. A command that cannot run now is greyed
out; hover it to see why. When the viewport is too narrow for every label, the
bar shows icons; hover one for its name. The graph inspector, the **+ Add** menu and the command
palette (**Ctrl+Shift+P**) offer the same commands and show the same reasons.
The **▤** button at the top right, or **Ctrl+Shift+B**, shows or hides the bar.
Graph and Label show it by default; Source hides it. When even the icons do not
fit, the last groups move, whole, under **More**. In Label, the bar offers the
Label records instead (see [Labeling parts](label.md)).

Single keys run the common commands when no text field has focus. The tooltip shows each command's key.

| Key | Command |
| --- | --- |
| H | Add hole… |
| E | Extrude… |
| K | New IntelliDraft part… |
| R / C | Fillet / Chamfer an edge… |
| M | Measure |
| L | Label… |
| F | Fit the view |

**Measure** makes each viewport click add one face or edge. With two picked, the
selection card shows the distance, angle or diameter between them. A third
click starts a new measurement. **Esc** or **Done** ends measuring.

In Graph, an operation opens in the graph's side panel. In Source or Label, it
opens beside the viewport, so you keep your place in the code or the labels. The
viewport says what the operation waits for, such as the face to place a hole
on; while a hole waits for its face, the faces that take one are tinted. **Esc** backs out one step: it stops picking edges for a finish, then
cancels the operation being authored, then clears the selection.

The viewport toolbar's **Pick** control sets what a click selects. **Auto**, the
default, takes the edge under the pointer and the face otherwise; hold **Alt** to
take the face. **Faces** and **Edges** pick only that kind. **Ctrl** or **Shift**
adds to the selection. Actions for the selection, such as **Add hole on selected
face** or **Fillet selected edge**, appear at the bottom left of the viewport.

For a custom outline, use [IntelliDraft](intellidraft.md): named points and
guides or distance-driven Paths, then Trace and Extrude. **Sketch** retains the
closed-shape dimension workspace for rectangles, circles and slots.

1. Choose **New part**. In **Choose base shape**, keep **Box**, enter Size X = 60,
   Y = 40 and Z = 12 mm, then **Preview → Apply**. The block is centred in X/Y;
   its bottom is at Z = 0.
2. Choose **Top**, click the broad face, then choose **Add hole on selected
   face**. Set **Center X** to 8 mm, **Center Y** to 4 mm, and **Diameter** to
   8 mm. Keep **Through all**. The gold preview updates after edits. Choose
   **Apply** when it succeeds.
3. Click the hole's row in the Modify card to edit it. Change X, Y and diameter,
   then click **Apply changes** once. **Discard edits** resets unapplied values.
   Changing focus between fields does not rebuild the part.
4. In Graph, choose **Chamfer face rim…** to break the whole top rim. Keep the
   top face and Boundary target, enter 0.5 mm, then **Preview → Apply**.

   A Box also supports a whole-face rim finish on the bottom or any side: change
   **Face** before Preview. Rim previews draw the candidate's BRep boundaries
   as gold polylines over the current solid. The solid, source and export remain
   unchanged until **Apply**. **Cancel** removes the gold guides. For a refused
   preview, the message next to **Apply** tells you what to change.
5. Use **Export → STEP AP242 → Download selected format**. **Save source**
   downloads the editable design. Save before closing or refreshing a local tab.

**Counterbored hole…**, **Countersunk hole…** and **Blind hole…** use the same
placement steps on the top face of a block. Open the tool, click the face,
then drag the gold ring or enter **Center X/Y** to position the hole. On a
block, (0, 0) is the center of the top. **Apply** becomes available once
the preview succeeds.

For a blind hole, set **Blind depth** with room for the drill tip. Use
**End → Through all** when the hole should exit the other side. A flat
bracket face supports through holes, including recessed holes. **Other
expression…** retains access to parameter references and other compiler-admitted
expressions.

For a mounting hole on **Simple Bracket**, click its broad horizontal face and
choose **Add hole on selected face**. Alternatively choose **Add hole…** first,
then click the face. Drag the gold ring to position the hole. The complete disk
stays inside the face with positive edge clearance. Shift-drag or right-drag
keeps camera control available. **Center X/Y** refine the position in the face's
construction frame; a 6 mm hole at X = 13, Y = 10 mm is centered at world
(16, −10, 3) mm. The preview checks automatically after an edit settles.
**Apply** writes one undoable source edit; **Cancel** leaves the source intact.
See the [complete bracket example](https://github.com/yuechen-li-dev/Aetheris/blob/master/fixtures/Regression/OrientedComposeHoles/bracket-foot-hole.firmament).

The top of a Compose plate takes a hole the same way. Click it and choose
**Add hole on selected face**. Helios writes the hole into the Compose with
`On: face(Stock.Top)`, named after the plate's Base. On this face **Center X/Y**
are world X and Y.

One bracket face can contain multiple separated **Hole**, **Counterbored hole**
and **Countersunk hole** features. A block supports several plain through holes
or one recessed hole. A blind hole with a drill point must be the only hole on
its block. To add multiple through holes, change the existing blind hole's
**End** to **Through all** first. Counterbores and countersinks show the shaft
and outer recess circles. Dragging reserves at least 0.01 mm between the opening and face
edges or existing openings. If an exact coordinate violates clearance, move
the center or reduce the diameter before applying.

On this 3 mm thick bracket, a counterbore with a 4 mm shaft, 7 mm outer diameter
and 1 mm depth fits; a countersink with a 4 mm shaft, 7 mm outer diameter and
90° angle also fits. Recesses must leave at least 0.01 mm of shaft depth before
the exit. See the [multiple-hole example](https://github.com/yuechen-li-dev/Aetheris/blob/master/fixtures/Regression/OrientedComposeHoles/bracket-multiple-face-holes.firmament).

The gold arrow points inward, into the selected face; the larger recess opens
on that face. New counterbores start at 1 mm depth. New countersinks start with
a 6 mm shaft, 8 mm outer diameter and 90° angle (a 1 mm recess). A recess as
deep as the wall cannot leave a smaller through shaft: for a 3 mm wall, the
maximum recess depth is 2.99 mm. A refused preview reports the actual available
thickness and tells you which parameter to reduce. The accepted solid remains
visible until Apply.

**Clear face** returns to the manual **Face** and **Center** controls. On an
extrusion, choosing **+Z** directly follows the profile's extrusion axis
(world −Y for this bracket's XZ sketch). Click the physical face in the
viewport when you want to drill perpendicular to it. **Field help** explains
the available fields.

For a field of round vents, choose **+ Add → Perforation** on a block without
holes or edge finishes. Keep **Face** at **+Z**, choose **Grid** or **Hex**,
and set **Pitch** greater than **Diameter** to leave material between openings.
**Margin** sets the clearance to the edges. Choose **Preview → Apply**.

Use **Pocket…** for a finite recess; **+ Add** opens the full catalog. A part has
one material body. Choosing another base replaces that base and checks its
existing downstream features. Use an Assembly for separate parts.

## Finish one selected edge

Choose **Fillet an edge…** or **Chamfer an edge…** from the action bar or the Graph actions. Every
edge that takes that finish lights up in gold; Helios knows because it builds the
finish on each edge before showing it. Click a gold edge to start. An edge that
stays unlit cannot take the finish on this model yet: click it to see why. Choose
**Done** to stop picking; picking returns to the **Pick** mode you were in.

You can also click any edge with **Pick** on **Auto** or **Edges**. **Fillet
selected edge** and **Chamfer selected edge** at the bottom left of the viewport
are available only when that finish builds on the edge; otherwise the reason is
shown beside them.

The dialog locks the target to the selected edge and shows the sizes the edge
takes, such as "Builds with Radius 0.01 mm to 4.2 mm". Set **Radius** or
**Distance** inside that range, inspect the automatic gold preview, then **Apply**.
Cancel leaves source unchanged; Apply writes one EdgeFinish declaration and can be
undone in one step.

For Simple Bracket, use **Iso** and select the inside crease where the foot
meets the upright. The selection reads **Inside bend · full length**. A 2 mm
radius creates a concave fillet across the entire 20 mm width. Outside corners
running across the extrusion also support fillets and chamfers. The selected
edge alone is thick gold; an edge under the pointer is cyan. The body keeps its
ordinary shading so the target stays clear.

These longitudinal finishes modify one straight-sided profile corner and sweep
it through the extrusion. Preview requires at least 0.01 mm of remaining
material at adjacent legs and other boundaries. You can finish multiple
different original corners, mixing fillets and chamfers. A second finish on
the same corner, or finishes that consume their shared edge, are refused.
Radius and Distance must be at least 0.01 mm.

Extrusion end-face edges currently offer chamfer only. Full-edge fillets on
those edges are not yet supported; the earlier inset cap-fillet demo is no
longer offered as a standard UI fillet. The Box's shared +X/+Z edge retains its
qualified route. Curved profile corners and other unqualified selections show
why the operation is unavailable and what to try. Use
**Fillet face rim…** or **Chamfer face rim…** to finish the full boundary of a face.
On an extrusion, choose **Top** or **Bottom** for the rim. Select an end face
before opening the form to use **Use picked face**.

On a single profile extrusion, these corner finishes combine with separated
picked-side through holes, counterbores and countersinks on either bracket leg.
Add the holes before or after the finishes. Hole coordinates stay anchored to
the original construction face. The remaining face boundary clips placement.
The complete shaft/recess envelope must retain at least 0.01 mm clearance from
finished boundaries and other holes. A colliding preview disables Apply and
leaves accepted source and geometry intact. Move the hole, reduce the finish,
or cancel the draft. End-face finishes combined with picked-side holes and
general Compose histories are not supported by this route.

## Name a keyed hole

A hole made by a keyed Pattern, such as `Pattern mounts over sites`, can be named
with a Firmament `Selection`. Click the hole's rim, or its wall with **Faces**,
and the viewport shows **Hole mounts.left**. The inspector gives the Pattern that made
the hole as its source. Keep or change the proposed name, then
choose **Name selection**. Helios declares `Selection leftBore = mounts.left`
right after the body that makes the hole.

With the hole named, click its wall again and choose **Round hole entry…**.
The button stays disabled until a trial build of the round succeeds. If the
round cannot be built, the button shows why. The panel shows the radii that
build. Set the radius, then **Preview → Apply**. The round targets `leftBore.Entry`, so
pointing the Selection at another key moves the round with it. See the
[keyed hole fixture](../../fixtures/selection/keyed-mounts.firmament) and the
Firmament reference for `Selection` values.

**Label diameter…**, beside the hole actions, opens Label with the hole selected
and its diameter record chosen.

Only holes from a keyed Pattern on a Compose body can be named.

## Finish an imported STEP edge or rim

Open a STEP part and wait for the build. Choose **Edges** to pick one edge,
or **Faces** and click the cap whose outer rim you want to finish. The
viewport shows **Fillet selected edge/rim** and **Chamfer selected edge/rim**
for the original STEP selection.

Set **Radius** for a fillet or **Distance** for a chamfer, then choose
**Preview**. The gold wireframe shows the candidate boundary. A refusal
gives the next adjustment, such as reducing the radius or picking a convex
rim. The accepted solid, exports and source remain intact while you preview.

When prompted, allow this revision to exclude annotations carried by the
original STEP. **Apply** records that choice, any needed source pin, and
the finish as one undoable Firmament edit. **Save workspace** keeps the
original STEP asset alongside the edit.

The current kernel admits straight outside edges between planar faces with
perpendicular ends, unsplit circular outer rims, and convex polygon rims on
planar caps with perpendicular sides. This workflow needs one qualified
solid and an Aetheris runtime with imported edge finishing.

## Drafts, failures and history

A placement preview does not change working source. **Cancel** leaves the
accepted design intact. **Preview** and **Apply** stay below the editable fields.
If a preview is refused, use its recovery message to correct the size or selection.
Open **Technical details** for the compiler's full reason. Editing an existing
node and choosing **Apply changes**
changes source and builds it. If that build fails, the last good geometry stays
visible and is marked out of date. The inspector reports the diagnostic and
offers **Revert to last good**. This also resets the displayed fields.

Toolbar **Undo/Redo** reverses complete source transactions and rebuilds. Escape
discards the focused field's pending text; it does not commit it on blur.
During a build or graph refresh, edit controls are temporarily disabled so that
another operation cannot target an older source revision. Apply or discard
unapplied field edits before switching selections.

Unapplied graph fields keep Source, Parameters and other editing operations
unavailable until **Apply changes** or **Discard edits**. Selecting another card
or navigating to its source keeps the current field draft in place. Saving is
also unavailable while these edits are pending, so a download cannot silently
omit the values still shown in the inspector.

The compiler admits supported feature combinations; the graph does not broaden
kernel capabilities. Angular mold Draft is currently a legacy V1 operation and
is not exposed as a V2 graph feature. A saved or failed editing draft is a
different concept. Arbitrary-body fillets and every face/feature combination
are not supported. A rejected preview reports the actual failure.

See [exports](exports.md), [standalone setup](standalone.md) and the
[Firmament language reference](https://github.com/yuechen-li-dev/Aetheris/blob/master/docs/public/reference/language/README.md).
