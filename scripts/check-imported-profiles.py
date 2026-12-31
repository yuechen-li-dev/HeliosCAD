"""Run with FreeCAD's Python on the Playwright imported-profiles downloads.

Pass --external-cli path/to/aetheris.dll instead to test independent STEP
inputs and consume the compiler's inspection templates without the browser.
"""
import json
import subprocess
import tempfile
import sys
from pathlib import Path
import FreeCAD as App
import Part

V = App.Vector
down = V(0, 0, -1)


def plate(width, length, height):
    stock = Part.makeBox(width, length, height, V(-width/2, -length/2, 0))
    return stock.makeChamfer(1, [e for e in stock.Edges if e.BoundBox.ZMin == height])


def pocket(x, y, w, l, r, bottom, depth):
    tool = Part.makeBox(w, l, depth, V(x-w/2, y-l/2, bottom))
    return tool.makeFillet(r, [e for e in tool.Edges if e.BoundBox.ZLength > 0])


def block():
    body = plate(70, 44, 12).fuse(Part.makeBox(16, 18, 9, V(-26, -11, 12)))
    body = body.cut(pocket(8, 1, 22, 17, 3, 6, 6))
    body = body.cut(Part.makeCylinder(3, 21, V(-18, -2, 0)))
    return block_holes(body)


def block_holes(body):
    for y in [13, -13]:
        body = body.cut(Part.makeCylinder(3, 12, V(26, y, 0)))
    body = body.cut(Part.makeCylinder(5.5, 3, V(26, 13, 12), down))
    return body.cut(Part.makeCone(6, 3, 3, V(26, -13, 12), down))


def mount(edited):
    body = plate(130, 90, 14).fuse(Part.makeCylinder(24, 17, V(0, 2, 14)))
    body = body.cut(Part.makeCylinder(11, 31, V(0, 2, 0)))
    body = body.cut(pocket(35, 0, 16, 40, 4, 8, 6))
    body = body.cut(pocket(-36, 0, 17, 38, 5, 7, 7) if edited else pocket(-35, 0, 16, 40, 4, 8, 6))
    return mount_holes(body)


def mount_holes(body, pitch_x=106, pitch_y=66, shift=0, shaft=6.6, mouth=11, depth=6.5):
    for x in [-pitch_x/2, pitch_x/2]:
        for y in [shift-pitch_y/2, shift+pitch_y/2]:
            body = body.cut(Part.makeCylinder(shaft/2, 14, V(x, y, 0)))
            body = body.cut(Part.makeCylinder(mouth/2, depth, V(x, y, 14), down))
    return body


def patterned_mount(pocket_pitch=70, pocket_depth=6, **holes):
    body = plate(130, 90, 14).fuse(Part.makeCylinder(22, 14, V(0, 0, 14)))
    for x in (-pocket_pitch/2, pocket_pitch/2):
        body = body.cut(pocket(x, 0, 16, 40, 4, 14-pocket_depth, pocket_depth))
    return mount_holes(body.cut(Part.makeCylinder(11, 28, V(0, 0, 0))), **holes)


def removal(part, action):
    # Reconstruct the intended solid directly, without reading the input STEP.
    if part == 'block':
        body = block_holes(plate(70, 44, 12))
        if action == 'no-pocket':
            body = body.fuse(Part.makeBox(14, 14, 6, V(-23, -7, 12)))
        else:
            body = body.cut(pocket(10, 0, 20, 16, 4, 8, 4))
        if action != 'Fill':
            body = body.cut(Part.makeCylinder(3, 18, V(-16, 0, 0)))
        return body
    body = mount_holes(plate(130, 90, 14))
    body = body.cut(pocket(35, 0, 16, 40, 4, 8, 6))
    if action == 'no-pocket':
        body = body.fuse(Part.makeCylinder(22, 14, V(0, 0, 14)))
    else:
        body = body.cut(pocket(-35, 0, 16, 40, 4, 8, 6))
    if action != 'Fill':
        body = body.cut(Part.makeCylinder(11, 28, V(0, 0, 0)))
    return body


def finished(part, action):
    width, length, height = (70, 44, 12) if part == 'block' else (130, 90, 14)
    stock = Part.makeBox(width, length, height, V(-width/2, -length/2, 0))
    rim = [e for e in stock.Edges if e.BoundBox.ZMin == height]
    if action in ('round', 'smaller'):
        stock = stock.makeFillet(2 if action == 'round' else 1, rim)
    elif action == 'original':
        stock = stock.makeChamfer(1, rim)
    elif action == 'bevel':
        stock = stock.makeChamfer(1.5, rim)
    if part == 'block':
        body = block_holes(stock).fuse(Part.makeBox(14, 14, 6, V(-23, -7, 12)))
        body = body.cut(pocket(10, 0, 20, 16, 4, 8, 4))
        return body.cut(Part.makeCylinder(3, 18, V(-16, 0, 0)))
    body = mount_holes(stock).fuse(Part.makeCylinder(22, 14, V(0, 0, 14)))
    for x in (-35, 35):
        body = body.cut(pocket(x, 0, 16, 40, 4, 8, 6))
    return body.cut(Part.makeCylinder(11, 28, V(0, 0, 0)))


def circular(part, entry=None, outer=None):
    stock = finished(part, 'original')
    x, height, radius = (-16, 18, 3) if part == 'block' else (0, 28, 11)
    for r, edit in [(radius, entry), (22, outer)]:
        if edit:
            kind, size = edit
            edge, = [e for e in stock.Edges if isinstance(e.Curve, Part.Circle)
                     and abs(e.Curve.Radius - r) < 1e-7
                     and (e.Curve.Center - V(x, 0, height)).Length < 1e-7]
            stock = (stock.makeFillet if kind == 'Fillet' else stock.makeChamfer)(size, [edge])
    return stock


def compare(path, ref, *, mitred_fillet=False):
    actual = Part.read(str(path.resolve()))
    for shape in (actual, ref):
        if not shape.isValid() or not shape.isClosed() or len(shape.Solids) != 1:
            raise ValueError(f'{path} expected one valid closed solid')
    extra = actual.cut(ref).Volume
    missing = ref.cut(actual).Volume
    delta = abs(actual.Volume - ref.Volume)
    print(f'{path.name} volume {actual.Volume:.6f}, delta {delta:g}, extra {extra:g}, missing {missing:g} mm^3')
    # OCCT integrates elliptical mitres differently after STEP translation.
    # Keep both Boolean residual limits fixed, also check integrated volume.
    volume_tol = max(1e-5, 2e-9 * ref.Volume) if mitred_fillet else 1e-5
    if not (delta < volume_tol and max(abs(extra), abs(missing)) < 1e-5):
        raise ValueError(f'{path} does not match the target')


def row_part(kind, pitch):
    body = plate(80, 40, 14)
    for x in (-pitch, 0, pitch):
        pos = V(x, 0, 14)
        if kind == 'bosses':
            body = body.fuse(Part.makeCylinder(5, 6, pos))
        elif kind == 'blind':
            body = body.cut(Part.makeCylinder(3, 8, pos, down))
        else:
            body = body.cut(Part.makeCylinder(3, 14, pos, down))
            body = body.cut(Part.makeCone(5, 3, 2, pos, down))
    if kind == 'blind':
        body.rotate(V(), V(1, 0, 0), 90)
    return body


def external(cli, folder):
    def run(*args):
        result = subprocess.run(['dotnet', str(cli), *args, '--json'], cwd=folder,
                                capture_output=True, text=True, encoding='utf-8')
        if result.returncode:
            raise RuntimeError(result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        if not payload['success']:
            raise ValueError(payload)
        return payload

    for kind in ('bosses', 'blind', 'countersinks'):
        row_part(kind, 20).exportStep(str(folder / 'row.step'))
        report = run('imported-features', 'inspect', 'row.step')['inspection']
        key = 'sectionPatternTemplates' if kind == 'bosses' else 'holePatternTemplates'
        template, = report[key]
        source = (f'Model Revised {{ units: mm InlineStep part {{ path: "row.step" '
                  f'textSha256: "{report["sourceHash"]}" }} '
                  f'Modify part {{ {template["edit"]} }} }}')
        (folder / 'row.firmament').write_text(source, encoding='utf-8')
        run('build', 'row.firmament', '--output', kind + '.step')
        compare(folder / (kind + '.step'), row_part(kind, 19.6 if kind == 'bosses' else 19))

    patterned_mount().exportStep(str(folder / 'grid.step'))
    report = run('imported-features', 'inspect', 'grid.step')['inspection']
    for key, reference in [('holePatternTemplates', patterned_mount(pitch_x=100.7)),
                           ('sectionPatternTemplates', patterned_mount(pocket_pitch=68.6))]:
        template, = report[key]
        source = (f'Model Revised {{ units: mm InlineStep part {{ path: "grid.step" '
                  f'textSha256: "{report["sourceHash"]}" geometryOnly: true }} '
                  f'Modify part {{ {template["edit"]} }} }}')
        (folder / 'grid.firmament').write_text(source, encoding='utf-8')
        run('build', 'grid.firmament', '--output', key + '.step')
        compare(folder / (key + '.step'), reference)
    for part, height in [('block', 12), ('mount', 14)]:
        # Start with a neutral OCCT solid and use only the published Firmament templates.
        for kind, target in [('Fillet', 'entry'), ('Chamfer', 'entry'), ('Fillet', 'outer'), ('Chamfer', 'outer')]:
            if target == 'outer' and part == 'block':
                continue
            def reference(edit):
                return circular(part, edit if target == 'entry' else None, edit if target == 'outer' else None)

            name = f'{part}-{target}-{kind}'
            reference((kind, 1)).exportStep(str(folder / (name + '.step')))
            report = run('imported-features', 'inspect', name + '.step')['inspection']
            ring, = [r for r in report['circularRims'] if r['hole'] == (target == 'entry')
                     and r['z'] == (18 if part == 'block' else 28)]
            if ring['kind'] != kind or abs(ring['size']-1) > 1e-7 or ring['edgeSelector']:
                raise ValueError(ring)
            t, = [t for t in report['circularRimTemplates'] if t['entity'] == ring['entity']]
            for action in ('remove', 'chamfer' if kind == 'Fillet' else 'fillet'):
                stem = name + '-' + action
                source = (f'Model Revised {{ units: mm InlineStep part {{ path: "{name}.step" '
                          f'textSha256: "{report["sourceHash"]}" geometryOnly: true }} '
                          f'Modify part {{ {t[action]} }} }}')
                (folder / (stem + '.firmament')).write_text(source, encoding='utf-8')
                run('build', stem + '.firmament', '--output', stem + '.step')
                compare(folder / (stem + '.step'), reference(None if action == 'remove' else (action.title(), .5)))
        sharp = finished(part, 'sharp')
        rim = [e for e in sharp.Edges if abs(e.BoundBox.ZMin-height) < 1e-7
               and isinstance(e.Curve, Part.Line) and e.Length > 40]
        if len(rim) != 4:
            raise ValueError(f'{part}: expected four exterior edges')
        for initial, kind, size in [('round', 'Fillet', 2), ('bevel', 'Chamfer', 1.5)]:
            name = f'{part}-{initial}'
            finished(part, initial).exportStep(str(folder / (name + '.step')))
            report = run('imported-features', 'inspect', name + '.step')['inspection']
            finish, = report['finishes']
            template, = report['finishTemplates']
            if (finish['kind'] != kind or not finish['rim'] or len(finish['faces']) != 4
                    or abs(finish['size']-size) > 1e-7 or template['entity'] != finish['entity']):
                raise ValueError(finish)
            for action in ('remove', 'replace'):
                stem = name + '-' + action
                source = f'''Model Edited {{
  units: mm
  InlineStep part {{ path: "{name}.step" textSha256: "{report['sourceHash']}" geometryOnly: true }}
  Modify part {{
    {template[action]}
  }}
}}
'''
                (folder / (stem + '.firmament')).write_text(source, encoding='utf-8')
                run('build', stem + '.firmament', '--output', stem + '.step')
                ref = sharp
                if action == 'replace':
                    ref = sharp.makeChamfer(size, rim) if kind == 'Fillet' else sharp.makeFillet(size, rim)
                compare(folder / (stem + '.step'), ref, mitred_fillet=action == 'replace' and kind == 'Chamfer')


if __name__ == '__main__':
    if sys.argv[1] == '--external-cli':
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
            external(Path(sys.argv[2]).resolve(), Path(tmp))
        sys.exit(0)
    if '--patterns-only' in sys.argv or len(sys.argv) == 2:
        grid = dict(pitch_x=104, pitch_y=64, shaft=7, mouth=12, depth=6)
        for stem, shape in [('mount-pattern', patterned_mount(**grid)), ('mount-shift', patterned_mount(shift=1, **grid)),
                            ('mount-pattern-undo', patterned_mount(**grid)), ('pocket-pattern', patterned_mount(72,7))]:
            path, = Path(sys.argv[1]).rglob(stem + '.step')
            compare(path, shape)
        if '--patterns-only' in sys.argv:
            sys.exit(0)
    if '--circular-only' in sys.argv or len(sys.argv) == 2:
        for part in ('block','mount'):
            for action, entry in [('entry', ('Fillet', 1)), ('entry-bevel', ('Chamfer', .75)), ('entry-restored', None)]:
                path, = Path(sys.argv[1]).rglob(part + '-' + action + '.step')
                compare(path, circular(part, entry))
        path, = Path(sys.argv[1]).rglob('mount-both.step')
        compare(path, circular('mount', ('Chamfer', .75), ('Fillet', 1.5)))
        if '--circular-only' in sys.argv:
            sys.exit(0)
    if '--removal-only' not in sys.argv:
        for part in ('block', 'mount'):
            for action in ('sharp', 'round', 'smaller', 'unround', 'bevel'):
                path, = Path(sys.argv[1]).rglob(part + '-' + action + '.step')
                compare(path, finished(part, action), mitred_fillet=action in ('round', 'smaller'))
    if '--finishes-only' in sys.argv:
        sys.exit(0)
    targets = [(part + '-' + action, removal(part, action))
               for part in ('block', 'mount') for action in ('no-pocket', 'Keep', 'Fill')]
    if '--removal-only' not in sys.argv:
        targets.extend([('edited-block', block()), ('edited-mount', mount(True)), ('mount-undo', mount(False))])
    for name, target in targets:
        path, = Path(sys.argv[1]).rglob(name + '.step')
        compare(path, target)
