using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Autodesk.AutoCAD.GraphicsInterface;
using Aetheris.Kernel.Firmament.Drafting;
using Polyline = Autodesk.AutoCAD.DatabaseServices.Polyline;

namespace Helios.AutoCAD;

/// <summary>One part on screen. It watches its objects and rebuilds after the command that changed them has finished.</summary>
internal sealed class LivePart : IDisposable
{
    private const short White = 7, Red = 1;
    private readonly Document _doc;
    private readonly HashSet<ObjectId> _watched;
    private readonly List<Polyline> _picture = [];
    private string _said = "";
    public Recipe Recipe { get; }
    public DraftedPart? Part { get; private set; }
    public bool Changed { get; set; }

    public LivePart(Document doc, Recipe recipe)
    {
        _doc = doc; Recipe = recipe; _watched = [.. recipe.Objects];
        doc.Database.ObjectModified += Touched; doc.Database.ObjectErased += Erased;
    }
    private void Touched(object sender, ObjectEventArgs e) { if (_watched.Contains(e.DBObject.ObjectId)) Changed = true; }
    private void Erased(object sender, ObjectErasedEventArgs e) { if (_watched.Contains(e.DBObject.ObjectId)) Changed = true; }

    public void Build()
    {
        Changed = false;
        using var tr = _doc.Database.TransactionManager.StartOpenCloseTransaction();
        Part = DraftedPart.Build(Reader.Read(tr, Recipe.Objects, Recipe.Millimetres), Recipe.Part);
        if (Part.Built) Draw(tr);
        else foreach (var line in _picture) { line.ColorIndex = Red; TransientManager.CurrentTransientManager.UpdateTransient(line, []); }
        tr.Commit();
    }

    /// <summary>What to tell the user after a change; empty when it is what they were told last time.</summary>
    public string News()
    {
        var now = Report(); if (now == _said) return ""; _said = now; return now;
    }

    public string Report()
    {
        if (Part is not { } part) return "";
        var name = Recipe.Part.Name;
        if (!part.Built) return $"\n{name} was not built:" + string.Concat(part.Errors.Select(e => "\n  " + e));
        var open = part.Draft.Findings; if (open.Count == 0) return $"\n{name} is built. The drawing says everything it needs.";
        return $"\n{name} is built, with {open.Count} thing{(open.Count == 1 ? "" : "s")} to look at:" + string.Concat(open.Select(f => "\n  " + f.Message));
    }

    /// <summary>Lay the picture to the right of everything the part was read from.</summary>
    private void Draw(Transaction tr)
    {
        Erase();
        var room = new Extents3d();
        foreach (var id in Recipe.Objects)
            if (!id.IsErased && tr.GetObject(id, OpenMode.ForRead) is Entity { Bounds: { } bounds }) room.AddExtents(bounds);
        var lines = Part!.Picture(); if (lines.Count == 0) return;
        var scale = 1 / Part.Draft.MillimetresPerUnit; var all = lines.SelectMany(l => l).ToArray();
        var (left, bottom, wide) = (all.Min(p => p.X), all.Min(p => p.Y), all.Max(p => p.X) - all.Min(p => p.X));
        var at = new Point2d(room.MaxPoint.X + 0.25 * wide * scale - left * scale, room.MinPoint.Y - bottom * scale);
        foreach (var points in lines)
        {
            var line = new Polyline(points.Count) { ColorIndex = White };
            for (var i = 0; i < points.Count; i++) line.AddVertexAt(i, new(at.X + points[i].X * scale, at.Y + points[i].Y * scale), 0, 0, 0);
            _picture.Add(line); TransientManager.CurrentTransientManager.AddTransient(line, TransientDrawingMode.Main, 128, []);
        }
    }

    private void Erase()
    {
        foreach (var line in _picture) { TransientManager.CurrentTransientManager.EraseTransient(line, []); line.Dispose(); }
        _picture.Clear();
    }

    public void Dispose()
    {
        Erase(); _doc.Database.ObjectModified -= Touched; _doc.Database.ObjectErased -= Erased;
    }
}
