// Plays an equivalence scenario on the generated runtime: Aya.Codegen.Test scenario <package dir/> <name> <out.json> [repeats]
// [recording.json] (a scene's scenario played on its World's recorded answers, equivalence/record.mjs)
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Aya.Js;
using Aya.Gen;

namespace Aya.Test;

public static class Scenario
{
  public static int Run(string[] args)
  {
    string dir = args[1], name = args[2], outPath = args[3];
    int repeats = args.Length > 4 ? int.Parse(args[4]) : 1;
    var sw = Stopwatch.StartNew();
    var aya = M_exports_codegen_entry.Exports();
    var load = sw.Elapsed.TotalMilliseconds;
    var baseUrl = new Uri(Path.GetFullPath(dir) + Path.DirectorySeparatorChar).ToString();
    var scenario = R.Get(R.Get(aya, "SCENARIOS"), name);
    if (scenario.IsUndefined) throw new Exception("no scenario " + name + " in " + R.Str(Json.Stringify(R.Get(aya, "SCENARIOS"), default)));
    var world = args.Length > 5 ? R.Call(R.Get(aya, "recordedWorld"), default(V), Json.Parse(File.ReadAllText(args[5])))
      : R.Call(R.Get(aya, "levelWorld"), default(V), R.Get(R.Get(aya, "LEVELS"), R.Get(scenario, "level")));
    using var net = Environment.GetEnvironmentVariable("AYA_NET_ALLOCS") == "1" ? new NetAllocs() : null;
    V frames = default; double best = double.PositiveInfinity, total = 0, prepare = 0; int n = 0;
    // (the package read once, so its move data is made once, before the first timed play, as a game's load step makes it)
    var pkg = R.Await(R.Call(R.Get(aya, "readPackage"), default(V), baseUrl));
    for (int r = 0; r < repeats; r++)
    {
      var character = R.New(R.Get(aya, "GameCharacter"), pkg);
      var p = sw.Elapsed.TotalMilliseconds;
      R.Call(R.Get(aya, "ready"), default(V), character);
      if (r == 0) prepare = sw.Elapsed.TotalMilliseconds - p;
      var p0 = GC.GetTotalPauseDuration(); long b0 = GC.GetTotalAllocatedBytes(); int g0 = GC.CollectionCount(0), g1 = GC.CollectionCount(1), g2 = GC.CollectionCount(2);
      var t0 = sw.Elapsed.TotalMilliseconds;
      Array.Clear(Counts.N);
      Counts.Sites = r == repeats - 1 && Environment.GetEnvironmentVariable("AYA_COUNT_SITES") == "1";
      if (net != null) net.On = true;
      Allocs.On = r == repeats - 1 && Environment.GetEnvironmentVariable("AYA_ALLOCS") is string allocsPath;
      frames = R.Call(R.Get(aya, "play"), default(V), character, world, scenario);
      if (Allocs.On) { Allocs.On = false; WriteAllocs(Environment.GetEnvironmentVariable("AYA_ALLOCS"), name, (int)R.Len(frames)); }
      if (net != null) net.On = false;
#if COUNT
      if (r == repeats - 1 && Counts.Sites)
        foreach (var kv in Counts.BySite.OrderByDescending((k) => k.Value).Take(60)) Console.WriteLine($"site {kv.Key.op} {kv.Value / R.Len(frames):F0} {kv.Key.site}");
      if (r == repeats - 1) Console.WriteLine("ops/frame "+ string.Join(" ", Enum.GetValues<Counts.Op>().Select((op) => $"{op} {Counts.N[(int)op] / R.Len(frames):F0}")) + $" total {Counts.N.Sum() / R.Len(frames):F0}");
#endif
      var ms = (sw.Elapsed.TotalMilliseconds - t0) / R.Len(frames);
      best = Math.Min(best, ms); total += ms; n++;
      if (r == repeats - 1) Console.WriteLine($"alloc {(GC.GetTotalAllocatedBytes() - b0) / R.Len(frames) / 1024:F0} KB/frame, gc0 {GC.CollectionCount(0) - g0} gc1 {GC.CollectionCount(1) - g1} gc2 {GC.CollectionCount(2) - g2}, heap {GC.GetTotalMemory(false) >> 20} MB, gc pause {(GC.GetTotalPauseDuration() - p0).TotalMilliseconds / R.Len(frames):F3} ms/frame");
    }
    net?.Print((int)R.Len(frames) * repeats);
    var result = R.Obj(new[] { "name", "ms", "frames" }, new V[] { name, best, frames });
    File.WriteAllText(outPath, R.Str(Json.Stringify(result, default)));
    Console.WriteLine($"{name}: {R.Len(frames)} frames, best {best:F3} ms/frame, mean {total / n:F3} over {n} runs (load {load:F0} ms, prepare {prepare:F0} ms)");
    return 0;
  }

  // the sites that make objects each frame, heaviest first, as JSON lines: site, kind, per frame count and bytes
  static void WriteAllocs(string path, string name, int frames)
  {
    var rows = new System.Collections.Generic.List<string>();
    foreach (var kv in System.Linq.Enumerable.OrderByDescending(Allocs.Sites(), k => k.Value.bytes))
      rows.Add($"{{\"site\":{R.Str(Json.Stringify(kv.Key.site, default))},\"kind\":\"{kv.Key.kind}\",\"perFrame\":{(double)kv.Value.n / frames:F2},\"bytesPerFrame\":{kv.Value.bytes / frames}}}");
    File.WriteAllText(path, $"{{\"scenario\":\"{name}\",\"sites\":[\n" + string.Join(",\n", rows) + "\n]}\n");
  }
}
