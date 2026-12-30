"""Run with FreeCAD's Python on the Playwright imported-profiles downloads."""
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


def mount_holes(body):
    for x in [-53, 53]:
        for y in [-33, 33]:
            body = body.cut(Part.makeCylinder(3.3, 14, V(x, y, 0)))
            body = body.cut(Part.makeCylinder(5.5, 6.5, V(x, y, 14), down))
    return body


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


def compare(path, ref):
    actual = Part.read(str(path.resolve()))
    for shape in (actual, ref):
        if not shape.isValid() or not shape.isClosed() or len(shape.Solids) != 1:
            raise ValueError(f'{path} expected one valid closed solid')
    extra = actual.cut(ref).Volume
    missing = ref.cut(actual).Volume
    print(f'{path.name} volume {actual.Volume:.6f}, extra {extra:g}, missing {missing:g} mm^3')
    if not max(abs(actual.Volume-ref.Volume), abs(extra), abs(missing)) < 1e-5:
        raise ValueError(f'{path} does not match the target')


if __name__ == '__main__':
    targets = [(part + '-' + action, removal(part, action))
               for part in ('block', 'mount') for action in ('no-pocket', 'Keep', 'Fill')]
    if '--removal-only' not in sys.argv:
        targets.extend([('edited-block', block()), ('edited-mount', mount(True)), ('mount-undo', mount(False))])
    for name, target in targets:
        path, = Path(sys.argv[1]).rglob(name + '.step')
        compare(path, target)
