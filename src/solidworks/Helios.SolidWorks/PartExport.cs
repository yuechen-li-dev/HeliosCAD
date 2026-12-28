using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Web.Script.Serialization;
using SolidWorks.Interop.sldworks;
using SolidWorks.Interop.swconst;

namespace Helios.SolidWorks
{
    public sealed class PartExport
    {
        readonly ISldWorks sw;
        public PartExport(ISldWorks sw) { this.sw = sw; }
        public object Export(IModelDoc2 doc, Settings settings, bool open)
        {
            if (doc.GetType() != (int)swDocumentTypes_e.swDocPART) throw new InvalidOperationException("Only parts are supported.");
            var bodies = ((IPartDoc)doc).GetBodies2((int)swBodyType_e.swSolidBody, false) as object[];
            if (bodies == null || bodies.Length != 1) throw new InvalidOperationException("Export currently requires exactly one solid body.");
            if (((IPartDoc)doc).GetBodies2((int)swBodyType_e.swSheetBody, false) is object[] sheets && sheets.Length > 0)
                throw new InvalidOperationException("Remove sheet bodies before exporting a single solid.");
            if (doc.SketchManager.ActiveSketch != null) throw new InvalidOperationException("Finish the sketch before exporting the complete part.");
            if (!File.Exists(settings.AetherisCli)) throw new FileNotFoundException("Configure AetherisCli in helios-solidworks.json. The Aetheris importer is required for geometry qualification.", settings.AetherisCli);
            var directory = Path.Combine(settings.ExportDirectory, DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            var original = Path.Combine(directory, "solidworks-ap214.step"); var canonical = Path.Combine(directory, "part.step");
            var configuration = doc.ConfigurationManager.ActiveConfiguration.Name; var title = doc.GetTitle();
            var measured = Measure((IBody2)bodies[0]);
            int errors = 0, warnings = 0;
            var ap = sw.GetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepAP);
            var geometry = sw.GetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepExportPreference);
            var selections = (ISelectionMgr)doc.SelectionManager;
            selections.SuspendSelectionList(); // Export the complete part, then reinstate the user's selection.
            try
            {
                if (!sw.SetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepAP, 214)) throw new InvalidOperationException("SolidWorks refused AP214 export settings.");
                if (!sw.SetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepExportPreference, (int)swAcisOutputGeometryPreference_e.swAcisOutputAsSolidAndSurface)) throw new InvalidOperationException("SolidWorks refused solid/surface export settings.");
                if (!doc.Extension.SaveAs(original, 0, (int)swSaveAsOptions_e.swSaveAsOptions_Silent, null, ref errors, ref warnings) || errors != 0)
                    throw new InvalidOperationException("SolidWorks STEP export failed: errors=" + errors + ", warnings=" + warnings);
            }
            finally
            {
                selections.ResumeSelectionList();
                sw.SetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepExportPreference, geometry);
                sw.SetUserPreferenceIntegerValue((int)swUserPreferenceIntegerValue_e.swStepAP, ap);
            }
            var capture = Path.Combine(directory, "capture.json");
            File.WriteAllText(capture, new JavaScriptSerializer().Serialize(new {
                schema = "aetheris.solidworks-document/1", version = sw.RevisionNumber(),
                stepSha256 = PartSession.Hash(File.ReadAllBytes(original)), measured, saveWarnings = warnings
            }), new UTF8Encoding(false));
            Exchange.Receive(settings, directory, original, capture);
            var text = File.ReadAllText(canonical);
            var manifest = new JavaScriptSerializer().Serialize(new { schema = "helios/workspace/1", root = "part.firmament",
                source = new { application = "SolidWorks", version = sw.RevisionNumber(), configuration,
                    title, original = "solidworks-ap214.step", originalSha256 = PartSession.Hash(File.ReadAllBytes(original)), canonicalSha256 = PartSession.Hash(text), exportWarnings = warnings } });
            var archive = Path.Combine(directory, "part.helios.zip");
            using (var zip = ZipFile.Open(archive, ZipArchiveMode.Create))
            {
                using (var writer = new StreamWriter(zip.CreateEntry("helios-workspace.json").Open(), new UTF8Encoding(false))) writer.Write(manifest);
                foreach (var name in new[] { "part.firmament", "part.step", "solidworks-ap214.step" }) zip.CreateEntryFromFile(Path.Combine(directory, name), name);
            }
            string handoffUrl = null;
            if (open) { handoffUrl = LocalHandoff.Open(archive, settings.HeliosUrl); }
            return new { archive, original, canonical, exchange = Path.Combine(directory, "exchange"), source = Path.Combine(directory, "part.firmament"), handoffUrl, warnings, uploads = false };
        }
        static object Measure(IBody2 body)
        {
            var p = body.GetMassProperties(1.0) as double[];
            if (p == null || p.Length < 5) throw new InvalidDataException("Missing mass properties.");
            var bounds = new double[6];
            for (int i = 0; i < bounds.Length; ++i)
            {
                var sign = i < 3 ? -1.0 : 1.0;
                int axis = i % 3;
                if (!body.GetExtremePoint(axis == 0 ? sign : 0, axis == 1 ? sign : 0, axis == 2 ? sign : 0,
                    out double x, out double y, out double z))
                    throw new InvalidDataException("Cannot measure the selected part bounds.");
                bounds[i] = 1000 * (axis == 0 ? x : axis == 1 ? y : z);
            }
            return new { volume = p[3] * 1e9, area = p[4] * 1e6,
                centroid = new[] { p[0] * 1000, p[1] * 1000, p[2] * 1000 }, bounds, faces = body.GetFaceCount() };
        }
    }
}
