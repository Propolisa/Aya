using System.Collections.Generic;
using System.Diagnostics;

namespace Aya.Js
{

  // Value-model operations by kind, counted only in a build with COUNT defined (dotnet build -p:CountOps=true): how much
  // per-frame work still goes through the value model, a number that does not depend on the machine's load
  public static class Counts
  {
    public enum Op { Get, Set, Call, Invoke, Spread, Copy, Box, Add }
    public static readonly long[] N = new long[8];
    // with Sites on, one operation in Every is traced to the JS line doing it (generated code carries #line)
    public static bool Sites;
    public const int Every = 17;
    public static readonly Dictionary<(Op op, string site), long> BySite = new();
    static long tick;

    [Conditional("COUNT")]
    public static void Hit(Op op)
    {
      N[(int)op]++;
      if (Sites && ++tick % Every == 0) Trace(op);
    }

    static void Trace(Op op)
    {
      var st = new StackTrace(2, true);
      string site = "?";
      for (int i = 0; i < st.FrameCount; i++) { var f = st.GetFrame(i)?.GetFileName(); if (f != null && f.EndsWith(".js")) { site = f.Replace('\\', '/') + ":" + st.GetFrame(i).GetFileLineNumber(); break; } }
      BySite.TryGetValue((op, site), out var n);
      BySite[(op, site)] = n + Every;
    }
  }
}
