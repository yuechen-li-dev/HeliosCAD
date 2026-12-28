using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Helios.Drafting;
using Drawing = Helios.Drafting.Drawing;
using Frame = Helios.Drafting.Frame;

namespace Helios.AutoCAD;

/// <summary>Copies AutoCAD objects into a <see cref="Drawing"/>. It decides nothing about the part; it only says what it could not copy.</summary>
internal static class Reader
{
    public static double? Millimetres(UnitsValue units) => units switch
    {
        UnitsValue.Millimeters => 1, UnitsValue.Centimeters => 10, UnitsValue.Decimeters => 100, UnitsValue.Meters => 1000,
        UnitsValue.Inches => 25.4, UnitsValue.Feet => 304.8, UnitsValue.Mils => 0.0254, UnitsValue.Microns => 0.001, _ => null,
    };

    public static Drawing Read(Transaction tr, IEnumerable<ObjectId> ids, double millimetres)
    {
        var strokes = new List<Stroke>(); var rings = new List<Ring>(); var sizes = new List<Size>(); var frames = new List<Frame>(); var noted = new List<Finding>();
        var tips = new Dictionary<ObjectId, P2>(); var signs = new List<FeatureControlFrame>(); var passed = new SortedDictionary<string, List<string>>();
        // Handles never change, so hole numbers stay with their holes whatever order the objects were picked in.
        var entities = ids.Where(id => !id.IsNull && !id.IsErased).OrderBy(id => id.Handle.Value).Select(id => tr.GetObject(id, OpenMode.ForRead)).OfType<Entity>().ToArray();
        foreach (var entity in entities)
        {
            var id = entity.Handle.ToString();
            void Refuse(string what) => noted.Add(new(FindingKind.Refused, $"{what} cannot be read as part of an outline yet.", id));
            if (entity is Line or Arc or Circle or Polyline or Polyline2d or Ellipse or Spline && Linetype(tr, entity) is { } type && !type.Equals("Continuous", StringComparison.OrdinalIgnoreCase))
            {
                if (!passed.TryGetValue(type, out var list)) passed.Add(type, list = []);
                list.Add(id); continue;
            }
            switch (entity)
            {
                case Line l when Math.Abs(l.EndPoint.Z - l.StartPoint.Z) * millimetres <= 1e-4: strokes.Add(new(id, At(l.StartPoint), At(l.EndPoint))); break;
                case Arc a when Level(a.Normal): strokes.Add(Copy(a, id)); break;
                case Circle c when Level(c.Normal): rings.Add(new(id, At(c.Center), c.Radius)); break;
                case Polyline p when Level(p.Normal):
                    for (var i = 0; i < p.NumberOfVertices - (p.Closed ? 0 : 1); i++)
                    {
                        var (from, to) = (At(p.GetPoint3dAt(i)), At(p.GetPoint3dAt((i + 1) % p.NumberOfVertices)));
                        // Polylines often repeat their first point at the end; that adds no edge.
                        if ((to - from).Length * millimetres > 1e-4) strokes.Add(new(id, from, to, Turn(p.GetBulgeAt(i), p.Normal)));
                    }
                    break;
                case Polyline2d heavy when Level(heavy.Normal):
                    using (var pieces = new DBObjectCollection())
                    {
                        heavy.Explode(pieces);
                        foreach (DBObject piece in pieces)
                            using (piece)
                                if (piece is Line l) strokes.Add(new(id, At(l.StartPoint), At(l.EndPoint))); else if (piece is Arc a) strokes.Add(Copy(a, id));
                    }
                    break;
                case RotatedDimension d: sizes.Add(Copy(d, id, SizeKind.Linear, At(d.XLine1Point), At(d.XLine2Point), d.Rotation)); break;
                case AlignedDimension d:
                    var run = At(d.XLine2Point) - At(d.XLine1Point);
                    sizes.Add(Copy(d, id, SizeKind.Linear, At(d.XLine1Point), At(d.XLine2Point), Math.Atan2(run.Y, run.X))); break;
                case DiametricDimension d: sizes.Add(Copy(d, id, SizeKind.Diameter, (At(d.ChordPoint) + At(d.FarChordPoint)) * 0.5, At(d.ChordPoint), 0)); break;
                case RadialDimension d: sizes.Add(Copy(d, id, SizeKind.Radius, At(d.Center), At(d.ChordPoint), 0)); break;
                case RadialDimensionLarge d: sizes.Add(Copy(d, id, SizeKind.Radius, At(d.Center), At(d.ChordPoint), 0)); break;
                case Dimension: noted.Add(new(FindingKind.LeftOut, $"A {Plain(entity)} is not used. Only linear, diameter and radius dimensions are read so far.", id)); break;
                case FeatureControlFrame f: signs.Add(f); break;
                case Leader { NumVertices: > 0 } l when !l.Annotation.IsNull: tips[l.Annotation] = At(l.FirstVertex); break;
                case BlockReference: noted.Add(new(FindingKind.LeftOut, "A block is not read. Explode it if it belongs to the part.", id)); break;
                case MLeader: noted.Add(new(FindingKind.LeftOut, "A multileader is not read. A tolerance frame needs a plain leader (QLEADER) so far.", id)); break;
                case Leader or Xline or Ray or DBText or MText or Hatch or Table or DBPoint or Viewport or Wipeout: break; // nothing about the outline
                case Curve or Mline or Region or Solid3d: Refuse($"A {(Tilted(entity) ? "tilted " : "")}{Plain(entity)}"); break;
                default: noted.Add(new(FindingKind.LeftOut, $"A {Plain(entity)} is not read.", id)); break;
            }
        }
        foreach (var f in signs) frames.Add(new(f.Handle.ToString(), f.Text, tips.TryGetValue(f.ObjectId, out var tip) ? tip : null));
        foreach (var (type, list) in passed)
            if (!type.StartsWith("CENTER", StringComparison.OrdinalIgnoreCase))
                noted.Add(new(FindingKind.LeftOut, $"{list.Count} {type} {(list.Count == 1 ? "object is" : "objects are")} not part of the outline. If they show a hidden feature, the part does not have it.", [.. list]));
        return new(strokes, rings, sizes, frames, millimetres, noted);
    }

    private static P2 At(Point3d p) => new(p.X, p.Y);
    private static bool Level(Vector3d normal) => Math.Abs(Math.Abs(normal.Z) - 1) < 1e-9;
    private static bool Tilted(Entity e) => e is Line || e is Arc { Normal: var a } && !Level(a) || e is Circle { Normal: var c } && !Level(c) || e is Polyline { Normal: var p } && !Level(p);
    /// <summary>A mirrored object can face down, which turns its arcs round when seen from above.</summary>
    private static double Turn(double bulge, Vector3d normal) => normal.Z < 0 ? -bulge : bulge;

    private static Stroke Copy(Arc a, string id)
    {
        var sweep = a.EndAngle - a.StartAngle; if (sweep <= 0) sweep += 2 * Math.PI;
        return new(id, At(a.StartPoint), At(a.EndPoint), Turn(Math.Tan(sweep / 4), a.Normal));
    }

    private static Size Copy(Dimension d, string id, SizeKind kind, P2 from, P2 to, double angle) => new(id, kind, from, to, angle, d.DimensionText ?? "",
        d.Dimtol || d.Dimlim ? d.Dimtp : null, d.Dimtol || d.Dimlim ? d.Dimtm : null,
        // A negative factor only applies on a layout. A negative gap draws the box of a basic dimension.
        d.Dimlfac > 0 ? d.Dimlfac : 1, d.Dimgap < 0);

    private static string? Linetype(Transaction tr, Entity entity)
    {
        if (!entity.Linetype.Equals("ByLayer", StringComparison.OrdinalIgnoreCase)) return entity.Linetype.Equals("ByBlock", StringComparison.OrdinalIgnoreCase) ? null : entity.Linetype;
        return tr.GetObject(entity.LayerId, OpenMode.ForRead) is LayerTableRecord layer && tr.GetObject(layer.LinetypeObjectId, OpenMode.ForRead) is LinetypeTableRecord type ? type.Name : null;
    }
    private static string Plain(Entity e) => System.Text.RegularExpressions.Regex.Replace(e.GetType().Name, "(?<=[a-z0-9])(?=[A-Z])", " ").ToLowerInvariant();
}
