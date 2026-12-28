using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Aetheris.Kernel.Firmament.Drafting;

namespace Helios.AutoCAD;

/// <summary>Copies AutoCAD objects into a <see cref="Sheet"/>. It decides nothing about the part; it only says what it could not copy.</summary>
internal static class Reader
{
    public static double? Millimetres(UnitsValue units) => units switch
    {
        UnitsValue.Millimeters => 1, UnitsValue.Centimeters => 10, UnitsValue.Decimeters => 100, UnitsValue.Meters => 1000,
        UnitsValue.Inches => 25.4, UnitsValue.Feet => 304.8, UnitsValue.Mils => 0.0254, UnitsValue.Microns => 0.001, _ => null,
    };

    public static Sheet Read(Transaction tr, IEnumerable<ObjectId> ids, double millimetres)
    {
        var sheet = new SheetBuilder();
        // Handles never change, so hole numbers stay with their holes whatever order the objects were picked in.
        var entities = ids.Where(id => !id.IsNull && !id.IsErased).OrderBy(id => id.Handle.Value).Select(id => tr.GetObject(id, OpenMode.ForRead)).OfType<Entity>().ToArray();
        foreach (var entity in entities)
        {
            var id = entity.Handle.ToString();
            if (entity is Line or Arc or Circle or Polyline or Polyline2d or Ellipse or Spline && !sheet.Solid(Linetype(tr, entity), id)) continue;
            switch (entity)
            {
                case Line l when Math.Abs(l.EndPoint.Z - l.StartPoint.Z) * millimetres <= 1e-4: sheet.Add(new Stroke(id, At(l.StartPoint), At(l.EndPoint))); break;
                case Arc a when Level(a.Normal): sheet.Add(Copy(a, id)); break;
                case Circle c when Level(c.Normal): sheet.Add(new Ring(id, At(c.Center), c.Radius)); break;
                case Polyline p when Level(p.Normal):
                    sheet.AddRun(id, [.. Enumerable.Range(0, p.NumberOfVertices).Select(i => (At(p.GetPoint3dAt(i)), Turn(p.GetBulgeAt(i), p.Normal)))], p.Closed, millimetres); break;
                case Polyline2d heavy when Level(heavy.Normal):
                    using (var pieces = new DBObjectCollection())
                    {
                        heavy.Explode(pieces);
                        foreach (DBObject piece in pieces)
                            using (piece)
                                if (piece is Line l) sheet.Add(new Stroke(id, At(l.StartPoint), At(l.EndPoint))); else if (piece is Arc a) sheet.Add(Copy(a, id));
                    }
                    break;
                case RotatedDimension d: sheet.Add(Copy(d, id, SizeKind.Linear, At(d.XLine1Point), At(d.XLine2Point), d.Rotation)); break;
                case AlignedDimension d:
                    var run = At(d.XLine2Point) - At(d.XLine1Point);
                    sheet.Add(Copy(d, id, SizeKind.Linear, At(d.XLine1Point), At(d.XLine2Point), Math.Atan2(run.Y, run.X))); break;
                case DiametricDimension d: sheet.Add(Copy(d, id, SizeKind.Diameter, (At(d.ChordPoint) + At(d.FarChordPoint)) * 0.5, At(d.ChordPoint), 0)); break;
                case RadialDimension d: sheet.Add(Copy(d, id, SizeKind.Radius, At(d.Center), At(d.ChordPoint), 0)); break;
                case RadialDimensionLarge d: sheet.Add(Copy(d, id, SizeKind.Radius, At(d.Center), At(d.ChordPoint), 0)); break;
                case Dimension: sheet.OtherDimension(Plain(entity), id); break;
                case FeatureControlFrame f: sheet.AddFrame(id, f.Text); break;
                case Leader { NumVertices: > 0 } l when !l.Annotation.IsNull: sheet.AddLeader(l.Annotation.Handle.ToString(), At(l.FirstVertex)); break;
                case BlockReference: sheet.Block(id); break;
                case MLeader: sheet.PassOver("A multileader is not read. A tolerance frame needs a plain leader (QLEADER) so far.", id); break;
                case Leader or Xline or Ray or DBText or MText or Hatch or Table or DBPoint or Viewport or Wipeout: break; // nothing about the outline
                case Curve or Mline or Region or Solid3d: sheet.Unread($"A {(Tilted(entity) ? "tilted " : "")}{Plain(entity)}", id); break;
                default: sheet.PassOver($"A {Plain(entity)} is not read.", id); break;
            }
        }
        return sheet.Build(millimetres);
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
