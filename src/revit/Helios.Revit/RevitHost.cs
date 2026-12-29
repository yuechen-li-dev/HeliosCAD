using Aetheris.Interop;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace Helios.Revit;

/// <summary>
/// Makes and reads families. A family holds the solid of every type and shows the one that belongs to the current type. It decides
/// nothing about whether the result is right: <see cref="FamilyExchange.Check"/> does that from the points read back here.
/// </summary>
internal sealed class RevitHost(Application app, string template) : IFamilyHost
{
    private const string Fixed = "Set by Aetheris. Changing it does not change the shape; choose another type instead.";
    public string Version => $"{app.VersionNumber} ({app.VersionBuild})";
    public double MmPerUnit => 304.8;

    public void Write(string path, FamilyOrder order)
    {
        var doc = app.NewFamilyDocument(template);
        try
        {
            Change(doc, "Aetheris family", () =>
            {
                var family = doc.FamilyManager;
                var shows = new Dictionary<string, FamilyParameter>();
                using var importer = new ShapeImporter { InputFormat = ShapeImporterSourceFormat.STEP };
                foreach (var type in order.Types)
                {
                    var solids = Solids(importer.Convert(doc, type.StepPath)).ToArray();
                    if (solids.Length != 1) throw new InvalidOperationException($"Revit read {solids.Length} solids from {type.Name} instead of one.");
                    var form = FreeFormElement.Create(doc, solids[0]);
                    if (order.Types.Count == 1) continue;
                    var show = family.AddParameter(Free(family, "Show " + type.Name), GroupTypeId.Visibility, SpecTypeId.Boolean.YesNo, false);
                    family.SetDescription(show, Fixed);
                    family.AssociateElementParameterToFamilyParameter(form.get_Parameter(BuiltInParameter.IS_VISIBLE_PARAM), show);
                    shows.Add(type.Name, show);
                }
                var values = new Dictionary<string, FamilyParameter>();
                foreach (var value in order.Types.SelectMany(t => t.Values).DistinctBy(v => v.Name))
                {
                    var added = family.AddParameter(Free(family, value.Name), GroupTypeId.Data, Spec(value.Kind), false);
                    family.SetDescription(added, Fixed);
                    values.Add(value.Name, added);
                }
                foreach (var type in order.Types)
                {
                    family.NewType(type.Name);
                    foreach (var (name, show) in shows) family.Set(show, name == type.Name ? 1 : 0);
                    foreach (var value in type.Values)
                        switch (value.Kind)
                        {
                            case FamilyValueKind.Text: family.Set(values[value.Name], value.Text ?? ""); break;
                            case FamilyValueKind.Integer or FamilyValueKind.YesNo: family.Set(values[value.Name], (int)Math.Round(value.Number)); break;
                            case FamilyValueKind.Length: family.Set(values[value.Name], value.Number / MmPerUnit); break;
                            case FamilyValueKind.Angle: family.Set(values[value.Name], value.Number * Math.PI / 180); break;
                            default: family.Set(values[value.Name], value.Number); break;
                        }
                }
                // A template may bring a type of its own, which would show nothing.
                foreach (var spare in family.Types.Cast<FamilyType>().Where(t => order.Types.All(o => o.Name != t.Name)).ToArray())
                {
                    family.CurrentType = spare; family.DeleteCurrentType();
                }
                family.CurrentType = family.Types.Cast<FamilyType>().First(t => t.Name == order.Types[0].Name);
            });
            doc.SaveAs(path);
        }
        finally { doc.Close(false); }
    }

    public IReadOnlyDictionary<string, HostSolid> Read(string path, IReadOnlyList<string> types)
    {
        var doc = app.OpenDocumentFile(path);
        try
        {
            var found = new Dictionary<string, HostSolid>();
            foreach (var type in doc.FamilyManager.Types.Cast<FamilyType>().Where(t => types.Contains(t.Name)).ToArray())
            {
                using var turn = new Transaction(doc, "Aetheris check");
                turn.Start();
                doc.FamilyManager.CurrentType = type;
                doc.Regenerate();
                using var forms = new FilteredElementCollector(doc).OfClass(typeof(FreeFormElement));
                using var fine = new Options { DetailLevel = ViewDetailLevel.Fine, IncludeNonVisibleObjects = true };
                var shown = forms.Cast<FreeFormElement>().Where(f => f.Visible).SelectMany(f => Solids(f.get_Geometry(fine))).ToArray();
                if (shown.Length != 1) throw new InvalidOperationException($"Type {type.Name} shows {shown.Length} solids instead of one.");
                found.Add(type.Name, Points(shown[0]));
                turn.RollBack();
            }
            return found;
        }
        finally { doc.Close(false); }
    }

    private static HostSolid Points(Solid solid)
    {
        static double[] At(XYZ p) => [p.X, p.Y, p.Z];
        var edges = solid.Edges.Cast<Edge>().ToArray();
        return new(solid.Volume,
            [.. edges.SelectMany(e => new[] { At(e.Evaluate(0)), At(e.Evaluate(1)) })],
            [.. edges.SelectMany(e => Enumerable.Range(1, 7).Select(i => At(e.Evaluate(i / 8d))))],
            [.. solid.Faces.Cast<Face>().Select(face =>
            {
                // Inside the face and not only on its edges, which a missing hole or a wrong radius would not disturb.
                var box = face.GetBoundingBox();
                var inside = new List<double[]>();
                foreach (var steps in new[] { 5, 17, 49 })
                {
                    for (var i = 1; i < steps; i++)
                        for (var j = 1; j < steps; j++)
                        {
                            var uv = new UV(box.Min.U + (box.Max.U - box.Min.U) * i / steps, box.Min.V + (box.Max.V - box.Min.V) * j / steps);
                            if (face.IsInside(uv)) inside.Add(At(face.Evaluate(uv)));
                        }
                    if (inside.Count >= 3) break;
                }
                return inside.ToArray();
            })]);
    }

    private static IEnumerable<Solid> Solids(IEnumerable<GeometryObject> shapes) => shapes.SelectMany(shape => shape switch
    {
        Solid solid when solid.Volume > 0 => [solid],
        GeometryInstance instance => Solids(instance.GetInstanceGeometry()),
        _ => Enumerable.Empty<Solid>(),
    });

    /// <summary>A template already has parameters, such as Cost or Description, and a family cannot have two of one name.</summary>
    private static string Free(FamilyManager family, string name) => family.get_Parameter(name) is null ? name : Free(family, name + " (Aetheris)");

    private static ForgeTypeId Spec(FamilyValueKind kind) => kind switch
    {
        FamilyValueKind.Length => SpecTypeId.Length, FamilyValueKind.Angle => SpecTypeId.Angle, FamilyValueKind.Integer => SpecTypeId.Int.Integer,
        FamilyValueKind.YesNo => SpecTypeId.Boolean.YesNo, FamilyValueKind.Text => SpecTypeId.String.Text, _ => SpecTypeId.Number,
    };

    private static void Change(Document doc, string name, Action change)
    {
        using var transaction = new Transaction(doc, name);
        var said = new Failures();
        transaction.Start();
        transaction.SetFailureHandlingOptions(transaction.GetFailureHandlingOptions().SetFailuresPreprocessor(said).SetClearAfterRollback(true));
        change();
        if (transaction.Commit() != TransactionStatus.Committed) throw new InvalidOperationException("Revit refused the family: " + string.Join(" ", said.Errors));
    }

    /// <summary>Turns Revit's error dialogs into the message of an exception, so that a job always ends with a receipt.</summary>
    private sealed class Failures : IFailuresPreprocessor
    {
        public List<string> Errors { get; } = [];
        public FailureProcessingResult PreprocessFailures(FailuresAccessor failures)
        {
            var errors = failures.GetFailureMessages().Where(f => f.GetSeverity() != FailureSeverity.Warning).Select(f => f.GetDescriptionText()).ToArray();
            Errors.AddRange(errors);
            failures.DeleteAllWarnings();
            return errors.Length == 0 ? FailureProcessingResult.Continue : FailureProcessingResult.ProceedWithRollBack;
        }
    }
}
