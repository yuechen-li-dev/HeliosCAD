using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace Helios.SolidWorks
{
    // Keep the Framework add-in independent of the .NET CLI runtime. All geometry admission
    // and Firmament source generation live on the far side of this file protocol.
    public static class Exchange
    {
        private static string Quote(string arg)
        {
            if (arg.Contains("\"")) throw new ArgumentException("Invalid argument.");
            return "\"" + arg + "\"";
        }

        private static string Run(string tool, params string[] args)
        {
            if (!File.Exists(tool)) throw new FileNotFoundException("Configure the shared exchange tools in helios-solidworks.json.", tool);
            var dll = tool.EndsWith(".dll", StringComparison.OrdinalIgnoreCase);
            var start = new ProcessStartInfo(dll ? "dotnet" : tool,
                (dll ? Quote(tool) + " " : "") + string.Join(" ", args.Select(Quote)))
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
                RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            using (var child = Process.Start(start))
            {
                var output = child.StandardOutput.ReadToEndAsync();
                var error = child.StandardError.ReadToEndAsync();
                if (!child.WaitForExit(120000))
                    throw new TimeoutException("Exchange still running. Check its job directory before retrying.");
                var response = output.GetAwaiter().GetResult();
                if (child.ExitCode != 0) throw new InvalidOperationException(response + " " + error.GetAwaiter().GetResult());
                return response;
            }
        }

        private sealed class Reply
        {
            public Job job { get; set; }
        }
        private sealed class Job
        {
            public Item[] items { get; set; }
        }
        private sealed class Item
        {
            public Artifact part { get; set; }
            public string source { get; set; }
        }
        private sealed class Artifact
        {
            public string path { get; set; }
            public string ap242Sha256 { get; set; }
        }

        public static void Receive(Settings settings, string directory, string original, string capture)
        {
            var response = Run(settings.AetherisCli, "exchange", "receive-solidworks",
                Path.Combine(directory, "exchange"), original, capture, "--json");
            File.WriteAllText(Path.Combine(directory, "import-result.json"), response, new UTF8Encoding(false));
            var row = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 }.Deserialize<Reply>(response).job.items.Single();
            var canonical = Path.Combine(directory, "part.step");
            File.Copy(row.part.path, canonical);
            if (PartSession.Hash(File.ReadAllBytes(canonical)) != row.part.ap242Sha256)
                throw new InvalidDataException("The checked STEP changed before packaging. Export again.");
            File.Copy(row.source, Path.Combine(directory, "part.firmament"));
        }

        public static string VerifyStep(Settings settings, string path)
        {
            var job = Path.Combine(settings.ExportDirectory, "verify-" + Guid.NewGuid().ToString("N"));
            Run(settings.AetherisCli, "exchange", "out", "solidworks", job, Path.GetFullPath(path), "--json");
            Run(settings.Connector, "translate-solidworks", job);
            Run(settings.AetherisCli, "exchange", "convert", job, "--json");
            var json = new JavaScriptSerializer();
            dynamic receipt = json.DeserializeObject(File.ReadAllText(Path.Combine(job, "solidworks.json")));
            var item = receipt["items"][0];
            return json.Serialize(new { success = true, bodyCount = 1, volumeMm3 = item["measured"]["volume"],
                warnings = item["saveWarnings"], consumer = "SolidWorks " + receipt["version"], job });
        }
    }
}
