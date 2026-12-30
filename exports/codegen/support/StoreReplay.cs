// A recorded store scene (exports/store) played a step at a time on the generated runtime's storeScene with a native
// store, or with the world's own generated CPU kernels when none, its frames kept as replayStore keeps them: every
// engine's test harness calls this, and writes what it answers.
using System;
using System.IO;
using Aya.Gen;

namespace Aya.Js
{
  public static class StoreReplay
  {
    /** A scene from its files to play a step at a time (replay.js storeScene): Next steps once, false at its end. */
    public sealed class Stepper
    {
      readonly V played;

      public Stepper(string scene, NativeStore store)
      {
        var meta = Json.Parse(File.ReadAllText(scene + ".json"));
        played = R.Call(R.Get(M_exports_codegen_entry.Exports(), "storeScene"), default(V), new V[] { meta, NumbersOf(File.ReadAllBytes(scene + ".bin")), store?.Value() ?? V.Null });
      }

      public bool Next() => R.Truthy(R.Invoke(played, "next"));

      /** Steps so far, and their host time (ms). */
      public int Steps => (int)R.Num(R.Get(played, "steps"));
      public double Ms => R.Num(R.Get(played, "ms"));

      /** An owner's origin now (world.originOf): what its sets' positions and drawn vertices are about. */
      public double[] OriginOf(int owner) => NativeDraw.Numbers(R.Invoke(R.Get(played, "world"), "originOf", new V(owner)));

      /** Each live set's positions now (a step late on a GPU). */
      public float[][] Positions()
      {
        var sets = (JsArray)R.Invoke(played, "positions").O;
        var all = new float[sets.Length][];
        for (int s = 0; s < all.Length; s++) all[s] = ((F32)sets.Items[s].O).Span.ToArray();
        return all;
      }
    }

    /** A scene's numbers from its binary, f64 runs (scenes.mjs numbersOf). */
    static V NumbersOf(byte[] bin)
    {
      var doubles = new double[bin.Length / 8];
      Buffer.BlockCopy(bin, 0, doubles, 0, bin.Length);
      return new V(new F64(doubles, 0, doubles.Length));
    }

    static string N(double v) => v.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /** Plays a scene from its files, writes the kept frames to out (f32) and answers its summary line as JSON. */
    public static string Run(string scene, NativeStore store, int every, string outPath, string device)
    {
      var playing = new Playing(scene, store, every);
      while (playing.Next()) { }
      return playing.Finish(outPath, device);
    }

    /** A scene played a step at a time as Play plays it (a host may take a frame for each): every `every`th step's positions kept. */
    public sealed class Playing
    {
      readonly Stepper stepper;
      readonly NativeStore store;
      readonly int every;
      readonly System.Collections.Generic.List<float> kept = new();
      int frames;

      public Playing(string scene, NativeStore store, int every) => (stepper, this.store, this.every) = (new Stepper(scene, store), store, every);

      public bool Next()
      {
        if (!stepper.Next()) return false;
        if (stepper.Steps % every != 0) return true;
        store?.Sync();
        foreach (var set in stepper.Positions()) kept.AddRange(set);
        frames++;
        return true;
      }

      /** Writes the kept frames to out (f32) and answers the summary line as JSON. */
      public string Finish(string outPath, string device)
      {
        store?.Destroy();
        var bytes = new byte[kept.Count * 4];
        Buffer.BlockCopy(kept.ToArray(), 0, bytes, 0, bytes.Length);
        File.WriteAllBytes(outPath, bytes);
        return $"{{\"device\":\"{device}\",\"steps\":{stepper.Steps},\"kept\":{frames},\"ms\":{N(stepper.Ms)},\"gpuMs\":{N(store?.GpuMs ?? 0)}}}";
      }
    }
  }
}
