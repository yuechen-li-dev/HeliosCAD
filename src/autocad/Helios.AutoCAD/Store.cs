using Autodesk.AutoCAD.DatabaseServices;
using Aetheris.Kernel.Firmament.Drafting;

namespace Helios.AutoCAD;

/// <summary>What makes a part, kept inside the DWG: its objects and the answers the drawing could not give. The part itself is never
/// stored, because it always follows from the drawing.</summary>
internal sealed record Recipe(PartRequest Part, double Millimetres, ObjectId[] Objects)
{
    private const string Shelf = "AETHERIS_PARTS";

    public void Save(Transaction tr, Database db)
    {
        var names = (DBDictionary)tr.GetObject(db.NamedObjectsDictionaryId, OpenMode.ForWrite);
        DBDictionary shelf;
        if (names.Contains(Shelf)) shelf = (DBDictionary)tr.GetObject(names.GetAt(Shelf), OpenMode.ForWrite);
        else { shelf = new(); names.SetAt(Shelf, shelf); tr.AddNewlyCreatedDBObject(shelf, true); }
        using var data = new ResultBuffer(new TypedValue((int)DxfCode.Int16, (short)1), new((int)DxfCode.Real, Part.Thickness), new((int)DxfCode.Real, Millimetres),
            new((int)DxfCode.Text, Part.GeneralTolerance?.ToString() ?? "-"), new((int)DxfCode.Text, Part.BackDatum?.ToString() ?? "-"));
        // Soft pointers follow the objects when the drawing is copied or renumbered.
        foreach (var id in Objects) data.Add(new TypedValue((int)DxfCode.SoftPointerId, id));
        var record = new Xrecord { Data = data };
        shelf.SetAt(Part.Name, record); tr.AddNewlyCreatedDBObject(record, true);
    }

    public static List<Recipe> Load(Transaction tr, Database db)
    {
        var found = new List<Recipe>(); var names = (DBDictionary)tr.GetObject(db.NamedObjectsDictionaryId, OpenMode.ForRead);
        if (!names.Contains(Shelf)) return found;
        foreach (var entry in (DBDictionary)tr.GetObject(names.GetAt(Shelf), OpenMode.ForRead))
        {
            if (tr.GetObject(entry.Value, OpenMode.ForRead) is not Xrecord { Data: { } data }) continue;
            using (data)
            {
                var values = data.AsArray(); if (values.Length < 5 || values[0].Value is not short and not int || Convert.ToInt32(values[0].Value) != 1) continue;
                static char? Letter(object v) => v is string { Length: 1 } s && s != "-" ? s[0] : null;
                found.Add(new(new(entry.Key, (double)values[1].Value, Letter(values[3].Value), Letter(values[4].Value)), (double)values[2].Value,
                    [.. values.Skip(5).Where(v => v.TypeCode == (short)DxfCode.SoftPointerId).Select(v => (ObjectId)v.Value).Where(id => !id.IsNull)]));
            }
        }
        return found;
    }
}
