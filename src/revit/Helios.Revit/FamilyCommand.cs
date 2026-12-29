using System.IO;
using Aetheris.Interop;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace Helios.Revit;

[Transaction(TransactionMode.Manual)]
public sealed class FamilyCommand : IExternalCommand
{
    private const string Title = "Aetheris family";

    public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
    {
        if (Choose("Choose the request.json of an Aetheris family job", "Aetheris job (*.json)|*.json") is not { } request) return Result.Cancelled;
        var app = data.Application.Application;
        // The name of this template is translated, and an office may keep its own, so only the usual English one is assumed.
        var template = Path.Combine(app.FamilyTemplatePath ?? "", "Metric Generic Model.rft");
        if (!File.Exists(template) && (Choose("Choose the family template to start from", "Family templates (*.rft)|*.rft") is not { } chosen || (template = chosen).Length == 0))
            return Result.Cancelled;
        try
        {
            FamilyExchange.Translate(request, new RevitHost(app, template));
            var check = FamilyExchange.Check(Path.GetDirectoryName(request)!);
            var wrong = check.Types.Where(t => t.Error != null).Select(t => $"\n{t.Name}: {t.Error}").ToArray();
            TaskDialog.Show(Title, wrong.Length == 0
                ? $"{check.Family} has {check.Types.Count} type{(check.Types.Count == 1 ? "" : "s")}, and each matches the part it came from.\n\n{check.Path}"
                : $"Do not use this family. {wrong.Length} of {check.Types.Count} types differ from their parts:{string.Concat(wrong)}\n\n{check.ReportPath}");
            return wrong.Length == 0 ? Result.Succeeded : Result.Failed;
        }
        catch (Exception error)
        {
            message = error.Message;
            return Result.Failed;
        }
    }

    private static string? Choose(string title, string filter)
    {
        using var dialog = new FileOpenDialog(filter) { Title = title };
        return dialog.Show() == ItemSelectionDialogResult.Confirmed ? ModelPathUtils.ConvertModelPathToUserVisiblePath(dialog.GetSelectedModelPath()) : null;
    }
}
