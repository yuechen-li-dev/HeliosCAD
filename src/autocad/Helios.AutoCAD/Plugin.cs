using System.IO;
using System.Runtime.Loader;
using System.Text.RegularExpressions;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Runtime;
using Aetheris.Kernel.Firmament.Drafting;
using Application = Autodesk.AutoCAD.ApplicationServices.Core.Application;

[assembly: ExtensionApplication(typeof(Helios.AutoCAD.Plugin))]
[assembly: CommandClass(typeof(Helios.AutoCAD.Plugin))]

namespace Helios.AutoCAD;

public sealed class Plugin : IExtensionApplication
{
    private static readonly Dictionary<Document, List<LivePart>> Parts = [];

    public void Initialize()
    {
        // The kernel's assemblies lie beside this one, which is not where AutoCAD looks.
        var home = Path.GetDirectoryName(typeof(Plugin).Assembly.Location)!;
        AssemblyLoadContext.GetLoadContext(typeof(Plugin).Assembly)!.Resolving += (context, name) =>
            Path.Combine(home, name.Name + ".dll") is var path && File.Exists(path) ? context.LoadFromAssemblyPath(path) : null;
        Application.Idle += Settle;
        Application.DocumentManager.DocumentToBeDestroyed += (_, e) => Clear(e.Document);
    }
    public void Terminate() => Application.Idle -= Settle;

    /// <summary>Rebuild once AutoCAD has nothing else to do, so that a drag or a script causes one rebuild and not hundreds.</summary>
    private static void Settle(object? sender, EventArgs e)
    {
        if (Application.DocumentManager.MdiActiveDocument is not { } doc || !doc.Editor.IsQuiescent || !Parts.TryGetValue(doc, out var parts)) return;
        foreach (var part in parts.Where(p => p.Changed))
        {
            // An exception here would take AutoCAD down with it.
            try { using (doc.LockDocument()) part.Build(); if (part.News() is { Length: > 0 } news) { doc.Editor.WriteMessage(news); doc.Editor.PostCommandPrompt(); } }
            catch (System.Exception error) { part.Changed = false; doc.Editor.WriteMessage($"\n{part.Recipe.Part.Name} could not be updated: {error.Message}"); }
        }
    }

    private static void Clear(Document doc) { if (Parts.Remove(doc, out var parts)) foreach (var p in parts) p.Dispose(); }

    [CommandMethod("AETHERIS", "AETHERIS", CommandFlags.UsePickSet | CommandFlags.Redraw)]
    public void Make()
    {
        var doc = Application.DocumentManager.MdiActiveDocument; var ed = doc.Editor;
        var picked = ed.GetSelection(new PromptSelectionOptions { MessageForAdding = "\nSelect one plan view with its dimensions" });
        if (picked.Status != PromptStatus.OK) return;
        if (Reader.Millimetres(doc.Database.Insunits) is not { } millimetres)
        {
            var units = new PromptKeywordOptions("\nThis drawing has no unit. It is drawn in") { AllowNone = false };
            units.Keywords.Add("Millimeters"); units.Keywords.Add("Inches");
            var unit = ed.GetKeywords(units); if (unit.Status != PromptStatus.OK) return;
            millimetres = unit.StringResult == "Inches" ? 25.4 : 1;
        }
        var named = ed.GetString(new PromptStringOptions("\nPart name") { AllowSpaces = true, DefaultValue = Path.GetFileNameWithoutExtension(doc.Name), UseDefaultValue = true });
        if (named.Status != PromptStatus.OK) return;
        // The name is also a key in the drawing's dictionary and part of a file name.
        var name = Regex.Replace(named.StringResult, @"[<>/\\"":;?*|,=`\x00-\x1f]", " ").Trim(); if (name.Length == 0) name = "Part";
        var thick = ed.GetDouble(new PromptDoubleOptions($"\nThickness in {(millimetres == 1 ? "mm" : "drawing units")}") { AllowNegative = false, AllowZero = false, AllowNone = false });
        if (thick.Status != PromptStatus.OK) return;
        var general = new PromptKeywordOptions("\nGeneral tolerance for sizes without their own, ISO 2768-1") { AllowNone = true };
        foreach (var k in new[] { "Fine", "Medium", "Coarse", "Verycoarse", "None" }) general.Keywords.Add(k); general.Keywords.Default = "None";
        var chosen = ed.GetKeywords(general); if (chosen.Status is not (PromptStatus.OK or PromptStatus.None)) return;
        var back = ed.GetString(new PromptStringOptions("\nDatum letter of the back face, or Enter for none") { AllowSpaces = false });
        if (back.Status is not (PromptStatus.OK or PromptStatus.None)) return;
        char? datum = back.StringResult?.Trim().ToUpperInvariant() is [>= 'A' and <= 'Z' and var letter] ? letter : null;
        char? grade = chosen.StringResult is { Length: > 0 } g && g != "None" ? char.ToLowerInvariant(g[0]) : null;

        var recipe = new Recipe(new(name, thick.Value * millimetres, grade, datum), millimetres, picked.Value.GetObjectIds());
        var live = new LivePart(doc, recipe);
        if (!Guard(ed, name, live.Build)) { live.Dispose(); return; }
        ed.WriteMessage(live.News() + "\n");
        if (live.Part is not { Built: true } part)
        {
            // Leave the objects that are wrong selected, so they can be found.
            var wrong = live.Part!.Draft.Findings.Where(f => f.Kind == FindingKind.Refused).SelectMany(f => f.Ids).ToHashSet(); live.Dispose();
            var ids = recipe.Objects.Where(id => wrong.Contains(id.Handle.ToString())).ToArray(); if (ids.Length > 0) ed.SetImpliedSelection(ids);
            return;
        }
        using (var tr = doc.Database.TransactionManager.StartTransaction()) { recipe.Save(tr, doc.Database); tr.Commit(); }
        if (!Parts.TryGetValue(doc, out var parts)) Parts.Add(doc, parts = []);
        foreach (var old in parts.Where(p => p.Recipe.Part.Name == name).ToArray()) { old.Dispose(); parts.Remove(old); }
        parts.Add(live);
        ed.WriteMessage("Change the drawing and the part follows. AETHERISEXPORT writes STEP.\n");
    }

    [CommandMethod("AETHERIS", "AETHERISSHOW", CommandFlags.Modal)]
    public void Show()
    {
        var doc = Application.DocumentManager.MdiActiveDocument; List<Recipe> recipes;
        using (var tr = doc.Database.TransactionManager.StartTransaction()) { recipes = Recipe.Load(tr, doc.Database); tr.Commit(); }
        if (recipes.Count == 0) { doc.Editor.WriteMessage("\nThis drawing has no parts yet. AETHERIS makes one.\n"); return; }
        Clear(doc); var parts = Parts[doc] = [];
        foreach (var recipe in recipes)
        {
            var live = new LivePart(doc, recipe); parts.Add(live);
            Guard(doc.Editor, recipe.Part.Name, live.Build); doc.Editor.WriteMessage(live.News() + "\n");
        }
    }

    [CommandMethod("AETHERIS", "AETHERISHIDE", CommandFlags.Modal)]
    public void Hide() => Clear(Application.DocumentManager.MdiActiveDocument);

    [CommandMethod("AETHERIS", "AETHERISREPORT", CommandFlags.Modal)]
    public void Report()
    {
        var doc = Application.DocumentManager.MdiActiveDocument;
        if (Choose(doc) is { } live) doc.Editor.WriteMessage(live.Report() + "\n");
    }

    [CommandMethod("AETHERIS", "AETHERISEXPORT", CommandFlags.Modal)]
    public void Export()
    {
        var doc = Application.DocumentManager.MdiActiveDocument; var ed = doc.Editor;
        if (Choose(doc) is not { } live) return;
        if (live.Changed && !Guard(ed, live.Recipe.Part.Name, live.Build)) return;
        // Never hand out the last good part when the drawing has since moved on.
        if (live.Part is not { Built: true } part) { ed.WriteMessage(live.Report() + "\n"); return; }
        var file = ed.GetFileNameForSave(new PromptSaveFileOptions("\nSave the part") { Filter = "STEP AP242 (*.step)|*.step|Firmament source (*.firmament)|*.firmament", InitialFileName = live.Recipe.Part.Name + ".step" });
        if (file.Status != PromptStatus.OK) return;
        var source = Path.GetExtension(file.StringResult).Equals(".firmament", StringComparison.OrdinalIgnoreCase);
        try { File.WriteAllText(file.StringResult, source ? part.Draft.Source : part.Step); ed.WriteMessage($"\nSaved {file.StringResult}\n"); }
        catch (System.Exception e) when (e is IOException or UnauthorizedAccessException) { ed.WriteMessage($"\nNot saved: {e.Message}\n"); }
    }

    private static LivePart? Choose(Document doc)
    {
        var parts = Parts.GetValueOrDefault(doc) ?? [];
        if (parts.Count < 2) { if (parts.Count == 0) doc.Editor.WriteMessage("\nNo part is shown. AETHERIS makes one and AETHERISSHOW brings back the ones in this drawing.\n"); return parts.FirstOrDefault(); }
        doc.Editor.WriteMessage(string.Concat(parts.Select((p, i) => $"\n  {i + 1}  {p.Recipe.Part.Name}")));
        var which = doc.Editor.GetInteger(new PromptIntegerOptions("\nWhich part") { LowerLimit = 1, UpperLimit = parts.Count, DefaultValue = 1, UseDefaultValue = true });
        return which.Status == PromptStatus.OK ? parts[which.Value - 1] : null;
    }

    private static bool Guard(Editor ed, string name, Action build)
    {
        try { build(); return true; }
        catch (System.Exception e) { ed.WriteMessage($"\n{name} could not be built: {e.Message}\n"); return false; }
    }
}
