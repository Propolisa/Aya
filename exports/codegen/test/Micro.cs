// Times one generated function on fixed arguments: Aya.Codegen.Test micro
using System;
using System.Diagnostics;
using Aya.Js;
using Aya.Gen;

namespace Aya.Test;

public static class Micro
{
  public static int Run(string[] args)
  {
    M_corpus_analysis.Init();
    V q = R.Arr(0.9, 0.1, 0.2, 0.3), v = R.Arr(1.0, 2.0, 3.0);
    for (int round = 0; round < 3; round++)
    {
      var sw = Stopwatch.StartNew(); double s = 0;
      for (int i = 0; i < 1_000_000; i++) s += R.GetNum(R.Call(M_corpus_analysis.qrot__fn, default(V), q, v), 0d);
      Console.WriteLine($"qrot {sw.Elapsed.TotalMilliseconds * 1000 / 1_000_000:F3} us ({s})");
      sw.Restart();
      for (int i = 0; i < 1_000_000; i++) s += R.GetNum(R.Call(M_corpus_analysis.qmul__fn, default(V), q, q), 0d);
      Console.WriteLine($"qmul {sw.Elapsed.TotalMilliseconds * 1000 / 1_000_000:F3} us");
      sw.Restart();
      for (int i = 0; i < 1_000_000; i++) { var a = new JsArray(); a.Push(1); a.Push(2); a.Push(3); a.Push(4); s += a.Length; }
      Console.WriteLine($"push4 {sw.Elapsed.TotalMilliseconds * 1000 / 1_000_000:F3} us");
    }
    return 0;
  }
}
