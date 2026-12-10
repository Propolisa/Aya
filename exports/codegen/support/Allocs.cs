// Objects made while counting, by kind and the JS line that made them (generated code carries #line): an
// estimate of the heap each site asks for, for finding per-frame garbage. A call through the value model counts the
// array of its arguments.
using System.Collections.Generic;
using System.Diagnostics;

namespace Aya.Js
{

  public static class Allocs
  {
    public static bool On;
    static readonly List<(string site, object o)> made = new();

    // bytes on a 64-bit runtime: the object, its slot or item array, a closure's delegate and display class
    static long SizeOf(object o) => o switch
    {
      V[] args => 24 + 16L * args.Length,
      JsArray a => 56 + 24 + 16L * a.Items.Length,
      JsFunction => 64 + 64 + 32,
      JsTypedArray t => 64 + 24 + 8L * t.Length,
      JsObject x => 40 + 24 + 16L * (x.P?.Vals.Length ?? 0),
      _ => 0,
    };
    public static void Note(V[] args) { if (args.Length > 0) Note((object)args); }
    public static void Note(object o)
    {
      var st = new StackTrace(2, true);
      string site = "?";
      for (int i = 0; i < st.FrameCount; i++) { var f = st.GetFrame(i)?.GetFileName(); if (f != null && f.EndsWith(".js")) { site = f.Replace('\\', '/') + ":" + st.GetFrame(i).GetFileLineNumber(); break; } }
      lock (made) made.Add((site, o));
    }
    // per site and kind: how many and how many bytes (sized once made, so arrays count what they grew to)
    public static Dictionary<(string site, string kind), (long n, long bytes)> Sites()
    {
      var r = new Dictionary<(string, string), (long, long)>();
      foreach (var (site, o) in made)
      {
        var kind = o switch { V[] => "arguments", JsArray => "array", JsFunction => "closure", JsTypedArray => "typed array", _ => "object" };
        r.TryGetValue((site, kind), out var c); r[(site, kind)] = (c.Item1 + 1, c.Item2 + SizeOf(o));
      }
      made.Clear();
      return r;
    }
  }
}
