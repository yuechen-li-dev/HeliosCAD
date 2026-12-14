# Can an agent tell whether these gears mesh?

Open **Advanced → Planetary gearset** in Helios. The [assembly](../../../../fixtures/showcase/planetary/stage.firmasm)
has a 24-tooth sun, three 18-tooth planets and a 60-tooth internal ring. All use
module 2 mm and a 20° pressure angle. Both meshes put the planet axes 42 mm
from the center. With the ring fixed, the ideal sun to carrier reduction is
1 + 60/24 = 3.5. This example shows one pose. It omits the drive, housing
and bearing design. Material choices illustrate the parts on screen.

## Try the edit

Change `depth: 6mm` to `depth: 8mm` in the root and rebuild. The [carrier and pin templates](../../../../fixtures/showcase/planetary/carrier.firmament)
share that input. The bottom of the plate and the three tenons move from
−6.25 to −8.25 mm. The wheels still span Z = 0 to 10 mm, with 0.25 mm of
end clearance at either face. Each planet bore has a nominal 0.10 mm
radial gap to its journal. No fit class or load capacity is implied.

I reopened the saved workspace in Chrome, made this edit in Source and
checked both STEP exports in FreeCAD. Both had nine valid solids and all
36 pairs were clear of volumetric interference. The three pins touched
the plate and stayed coaxial with their wheels. Helios reports 14 tree
occurrences because the assembly nodes count too.

## Reproduce independently

From HeliosCAD with Aetheris 2.1.0 on PATH and FreeCAD's Python interpreter
available, run the following in PowerShell. The last command also accepts
a STEP downloaded from Helios. Add `--depth 8` for the thicker variant.

```powershell
$model = 'fixtures/showcase/planetary/stage.firmasm'
$out = 'artifacts/local/planetary'
New-Item -ItemType Directory -Force $out | Out-Null
aetheris asm inspect $model --json
aetheris asm export-ap242 $model --out "$out/stage.step" --json
& 'C:/Program Files/FreeCAD 1.0/bin/python.exe' scripts/check-planetary.py "$out/stage.step" --samples 24
```

The CLI export cleared both meshes of the east planet at 24 evenly spaced
positions over one pitch. In carrier coordinates the sun turns +15°, the
planet −20° and the ring −6°. All three stations are equivalent by whole
tooth pitches at 120°. The checker uses a 0.000001 mm³ overlap threshold.
Sampling can miss interference between positions and cannot establish
continuous motion, backlash under load or manufacturability.

## Engagement assertions

The six gallery interfaces now declare `EngagementPhase: 0deg`. On the updated
Aetheris compiler this makes the half-tooth fault below a build error on
every mesh. The original 2.1.0 runtime accepts the field but does not enforce
it for spur gears. Use the independent STEP checker on that version.
The updated compiler also includes the full pin and ring in the instance
bounds and labels their conservative envelopes.

I checked both variants in the CLI and Chrome using a local production
WASM build. With the planets at 0°, all six meshes reported a 10° correction
to the planet. STEP export failed without creating a file. At 10°, each
mesh had zero residual. Both STEP exports matched their respective original
files byte for byte. The east pin spans X = 34…50 and Y = −8…8 mm. The
ring spans −69…69 mm in both directions.

The valid assembly can still hit the five-second display budget under
CPU load. One Chrome run reached annulus face 217 during trim sampling
before timing out. A repeat on the idle machine opened in 7.1 seconds
overall. The engagement check runs before display tessellation.

## Original fault observations

Copy both source documents together and edit the copy. These observations
use Aetheris 2.1.0 at `4e94334a`.

| Change | What happened | What the agent needs |
| --- | --- | --- |
| Set the satellite phase from 10° to 0° | All six interfaces still passed inspection. FreeCAD measured 161.72 mm³ of overlap with the sun and 255.40 mm³ with the ring **per planet**. | Report compatibility and tooth engagement separately. Return the phase residual in degrees and a suggested correction modulo a tooth pitch. Here half a pitch is 10°. |
| Change the orbit from 42 to 43 mm | Inspection rejected the assembly with `center-distance-mismatch`. | Keep this check and include the measured and required distances. |
| Exchange A and B on SunEast alone | The compiler reported `assembly-placement-authority-conflict` on East, already placed on the carrier. | Separate validation of placed gears from deciding which occurrence to move. Preserve the direction of the reported ratio. |

## Two other issues for agents

1. **Bounds can miss material.** In `asm inspect`, the east pin's instance
   metrics give X = 46…50 and Y = 0…0 mm. The Ø16 head actually spans
   X = 34…50 and Y = −8…8. The ring also misses its full ±69 mm envelope.
   `AssemblyDefinitionMaterializer.Metrics` in `AssemblyM1Execution.cs`
   uses vertices, which can all sit on the seam of a revolved face.
   Test translated and rotated circular parts. Supply conservative bounds
   or mark them unavailable before an agent uses them for clearance.
2. **The useful runtime error is buried.** Running the gallery test with
   `HELIOS_KERNEL_SLOW=1` on the interpreted SDK exceeded the 5 s display
   budget on annulus face 2 during `PlanarTriangulationWithHoles` (5,543 ms).
   The outer error only said the operation failed. Gallery tests now include
   the SDK details. Profile that face before increasing the budget.

The production AOT suite passed all 363 tests. One Chrome workspace load
reported a worker failure. A retry and five more fresh browser contexts
opened successfully, with the five builds taking 6.4–7.1 s each. The cause
of that one failure remains unknown. The local static preview also logged a
missing AI Author endpoint and an editor semantic token range warning on
successful opens.
