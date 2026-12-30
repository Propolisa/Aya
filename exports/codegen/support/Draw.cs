// The store's draw prep (src/geometry/cloth/avbd/draw.js) run natively beside a native store: each drawn vertex of a
// cloth's parts made from the store's points, two vec4 a vertex ([x y z 1] [nx ny nz 0]), for an engine to draw. Its
// tables come packed (exports/store/draw.mjs); an engine gives only how the kernels run and where the vertices go.
using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Kernels = Avbd.DrawKernels;

namespace Aya.Js
{
  public abstract unsafe class NativeDraw
  {
    public float[] DF, DO;
    public int[] DI;
    public int Vertices, Parts;
    /** Each field's offset (Kernels.Fields' order): the store's in its F, then the draw's own. */
    public int[] Offsets = new int[Kernels.Fields.Length];
    public int[] Indices;
    public float[] Uvs;
    /** Each part's mesh (its name in the model) and how many of Indices are its triangles, in order. */
    public string[] Meshes;
    public int[] Triangles;
    /** The owner whose origin the drawn positions are about (world.originOf): one for every part drawn together. */
    public int Owner;
    /** The first step drawn, and the steps the scene keeps drawn frames at. */
    public int From;
    protected NativeStore store;

    /** Live: drawn as the host draws (store.draw), its shares eased there; else after each step, easing them itself. */
    protected bool Live;
    F32 shares;

    /** Takes the tables of <scene>.drawn.json and .drawn.bin for a store loaded with the scene. */
    public void Load(NativeStore store, string scene)
    {
      this.store = store;
      Live = false;
      var meta = Json.Parse(File.ReadAllText(scene + ".drawn.json"));
      var sizes = R.Get(meta, "sizes");
      var counts = R.Get(meta, "counts");
      Vertices = (int)R.Num(R.Get(counts, "vertices"));
      Parts = (int)R.Num(R.Get(counts, "parts"));
      From = (int)R.Num(R.Get(meta, "from"));
      var bin = File.ReadAllBytes(scene + ".drawn.bin");
      DF = new float[(int)R.Num(R.Get(sizes, "DF"))];
      DI = new int[(int)R.Num(R.Get(sizes, "DI"))];
      DO = new float[(int)R.Num(R.Get(sizes, "DO"))];
      Buffer.BlockCopy(bin, 0, DF, 0, DF.Length * 4);
      Buffer.BlockCopy(bin, DF.Length * 4, DI, 0, DI.Length * 4);
      var offsets = R.Get(meta, "offsets");
      for (int k = 0; k < Offsets.Length; k++)
      {
        int s = Array.IndexOf(Avbd.StoreKernels.Fields, Kernels.Fields[k]);
        Offsets[k] = s >= 0 ? store.Offsets[s] : (int)R.Num(R.Get(offsets, Kernels.Fields[k]));
      }
      Indices = Array.ConvertAll(Numbers(R.Get(meta, "indices")), (v) => (int)v);
      var uvs = R.Get(meta, "uvs");
      Uvs = R.Truthy(uvs) ? Array.ConvertAll(Numbers(uvs), (v) => (float)v) : null;
      var meshes = (JsArray)R.Get(meta, "meshes").O;
      Meshes = meshes.Items.Take(meshes.Length).Select(R.Str).ToArray();
      Triangles = Array.ConvertAll(Numbers(R.Get(meta, "triangles")), (v) => (int)v);
      var owners = Numbers(R.Get(meta, "owners"));
      if (owners.Distinct().Count() > 1) throw new InvalidOperationException($"{scene}: parts of more than one owner are drawn apart, one draw each");
      Owner = owners.Length > 0 ? (int)owners[0] : 0;
      Loaded();
    }

    /** Takes a world's drawing (world.js setDrawing): its tables, and each part's indices and uvs (as its engine draws it) in order. */
    public void Load(NativeStore store, V w)
    {
      this.store = store;
      Live = true;
      var drawing = R.Get(w, "drawing");
      var tables = R.Get(drawing, "tables");
      var arrays = R.Get(tables, "arrays");
      var layout = R.Get(tables, "layout");
      var counts = R.Get(layout, "counts");
      Vertices = (int)R.Num(R.Get(counts, "vertices"));
      Parts = (int)R.Num(R.Get(counts, "parts"));
      shares = (F32)R.Get(arrays, "DF").O;
      DF = shares.A.AsSpan(shares.Off, shares.Length).ToArray();
      var di = (I32)R.Get(arrays, "DI").O;
      DI = di.A.AsSpan(di.Off, di.Length).ToArray();
      DO = new float[((JsTypedArray)R.Get(arrays, "DO").O).Length];
      var offsets = R.Get(layout, "offsets");
      for (int k = 0; k < Offsets.Length; k++)
      {
        int s = Array.IndexOf(Avbd.StoreKernels.Fields, Kernels.Fields[k]);
        Offsets[k] = s >= 0 ? store.Offsets[s] : (int)R.Num(R.Get(offsets, Kernels.Fields[k]));
      }
      var ids = (JsArray)R.Get(drawing, "ids").O;
      var bases = Numbers(R.Get(drawing, "bases"));
      var parts = Enumerable.Range(0, ids.Length).Select((k) => ((JsMap)R.Get(w, "drawings").O).GetKey(ids.Items[k])).ToArray();
      var indices = parts.Select((p) => Numbers(R.Get(p, "indices"))).ToArray();
      Indices = indices.SelectMany((own, k) => own.Select((v) => (int)(v + bases[k]))).ToArray();
      Triangles = indices.Select((own) => own.Length).ToArray();
      Uvs = parts.All((p) => R.Truthy(R.Get(p, "uvs"))) ? parts.SelectMany((p) => Numbers(R.Get(p, "uvs"))).Select((v) => (float)v).ToArray() : null;
      Meshes = Array.Empty<string>();
      Loaded();
    }

    /** The engine's part of a load, its tables taken. */
    protected abstract void Loaded();

    /** Live draws so far. */
    public int Draws;

    /** Live: every vertex drawn now, at the shares and aims the host eased. */
    public void Draw()
    {
      Draws++;
      var (at, count) = ShareRange;
      shares.A.AsSpan(shares.Off + at, count).CopyTo(DF.AsSpan(at));
      Run(0);
    }

    /** The parts' shares and aims, as Draw takes them: DF's range [from, from + count). */
    protected (int From, int Count) ShareRange => (Offsets[Array.IndexOf(Kernels.Fields, "partShare")], 2 * Parts);

    public static double[] Numbers(V list)
    {
      if (list.O is F64 f) return f.Span.ToArray();
      var a = (JsArray)list.O;
      var o = new double[a.Length];
      for (int k = 0; k < o.Length; k++) o[k] = R.Num(a.Items[k]);
      return o;
    }

    /** Every part eased over dt and every vertex drawn (a GPU's after each step when not live). */
    public abstract void Run(double dt);

    /** The drawn vertices back in DO (a GPU's readback). */
    public virtual void Read() { }

    public virtual void Destroy() { }

    /** The uniform P of the generated WGSL: field offsets, then drawDt's f32 bits. */
    public void Params(Span<int> p, double dt)
    {
      Offsets.CopyTo(p);
      p[Offsets.Length] = BitConverter.SingleToInt32Bits((float)dt);
    }
    public static int ParamCount => Kernels.Fields.Length + Kernels.Scalars.Length;
    /** Kernels' indices: drawEase over parts, drawPrep over vertices. */
    public static readonly int Ease = Array.IndexOf(Kernels.Kernels, "drawEase"), Prep = Array.IndexOf(Kernels.Kernels, "drawPrep");
  }

  /** On the CPU in .NET, beside a CPU store: into DO, spread over threads. */
  public sealed unsafe class CpuDraw : NativeDraw
  {
    const int BATCH = 512;
    GCHandle[] pinned = Array.Empty<GCHandle>();
    Kernels.Store W;

    protected override void Loaded()
    {
      Destroy();
      pinned = new[] { GCHandle.Alloc(store.F.A, GCHandleType.Pinned), GCHandle.Alloc(DF, GCHandleType.Pinned), GCHandle.Alloc(DI, GCHandleType.Pinned), GCHandle.Alloc(DO, GCHandleType.Pinned) };
      Kernels.Bind(ref W, (float*)pinned[0].AddrOfPinnedObject(), (float*)pinned[1].AddrOfPinnedObject(), (int*)pinned[2].AddrOfPinnedObject(), (float*)pinned[3].AddrOfPinnedObject(), Offsets);
    }

    public override void Run(double dt)
    {
      Kernels.SetScalar(ref W, 0, dt);
      Kernels.Run(Ease, 0, Parts, ref W);
      var w = W;
      System.Threading.Tasks.Parallel.For(0, (Vertices + BATCH - 1) / BATCH, (b) => { var local = w; Kernels.Run(Prep, b * BATCH, Math.Min(Vertices, (b + 1) * BATCH), ref local); });
    }

    public override void Destroy()
    {
      foreach (var h in pinned) h.Free();
      pinned = Array.Empty<GCHandle>();
    }
  }

  /** The rest of a model recorded with an app scene (record-app.mjs): its meshes, their world positions and normals each
   * frame, and the views to draw it from (a camera about its chest by its heading). */
  public sealed class RecordedBody
  {
    public string[] Names;
    public int[][] Indices;
    public int[] Steps;
    public float[][] Centres;
    public float[] Headings;
    public string[] Views;
    public float[] Angles;
    public float Distance, Rise, Fov;
    readonly int[] floats;
    readonly byte[] bin;

    public RecordedBody(string scene)
    {
      var meta = Json.Parse(File.ReadAllText(scene + ".body.json"));
      var meshes = (JsArray)R.Get(meta, "meshes").O;
      Names = new string[meshes.Length];
      Indices = new int[meshes.Length][];
      floats = new int[meshes.Length];
      for (int k = 0; k < meshes.Length; k++)
      {
        var m = meshes.Items[k];
        Names[k] = R.Str(R.Get(m, "name"));
        Indices[k] = Array.ConvertAll(NativeDraw.Numbers(R.Get(m, "indices")), (v) => (int)v);
        floats[k] = (int)R.Num(R.Get(m, "floats"));
      }
      Steps = Array.ConvertAll(NativeDraw.Numbers(R.Get(meta, "steps")), (v) => (int)v);
      Headings = Array.ConvertAll(NativeDraw.Numbers(R.Get(meta, "headings")), (v) => (float)v);
      var centres = (JsArray)R.Get(meta, "centres").O;
      Centres = new float[centres.Length][];
      for (int f = 0; f < Centres.Length; f++) Centres[f] = Array.ConvertAll(NativeDraw.Numbers(centres.Items[f]), (v) => (float)v);
      var views = R.Get(meta, "views");
      Views = ((JsObject)views.O).OwnKeys().ToArray();
      Angles = Views.Select((v) => (float)R.Num(R.Get(views, v))).ToArray();
      (Distance, Rise, Fov) = ((float)R.Num(R.Get(meta, "distance")), (float)R.Num(R.Get(meta, "rise")), (float)R.Num(R.Get(meta, "fov")));
      bin = File.ReadAllBytes(scene + ".body.bin");
    }

    /** Frame f's positions and normals of each mesh. */
    public (float[][] positions, float[][] normals) At(int f)
    {
      int at = f * floats.Sum() * 8;
      var positions = new float[floats.Length][];
      var normals = new float[floats.Length][];
      for (int k = 0; k < floats.Length; k++)
      {
        positions[k] = new float[floats[k]];
        normals[k] = new float[floats[k]];
        Buffer.BlockCopy(bin, at, positions[k], 0, 4 * floats[k]);
        Buffer.BlockCopy(bin, at + 4 * floats[k], normals[k], 0, 4 * floats[k]);
        at += 8 * floats[k];
      }
      return (positions, normals);
    }

    /** A view's camera at frame f in Aya's world: its place and the chest it looks at. */
    public (float[] eye, float[] target) Camera(int f, int view)
    {
      float h = Headings[f] + Angles[view];
      var c = Centres[f];
      return (new[] { c[0] + MathF.Sin(h) * Distance, c[1] + Rise, c[2] + MathF.Cos(h) * Distance }, c);
    }
  }

  /** A scene played with its draw prep after every step: the drawn vertices of every `every`th step from From. */
  public static class DrawReplay
  {
    public static string Run(string scene, NativeStore store, NativeDraw draw, int every, string outPath, string device)
    {
      var playing = new Playing(scene, store, draw, every);
      while (playing.Next()) { }
      return playing.Finish(outPath, device);
    }

    /** A scene played a step at a time as Run plays it (a host may take a frame for each). */
    public sealed class Playing
    {
      readonly StoreReplay.Stepper stepper;
      readonly NativeStore store;
      readonly NativeDraw draw;
      readonly string scene;
      readonly int every, from;
      readonly System.Collections.Generic.List<float> frames = new();
      int steps, kept;
      double ms;

      public Playing(string scene, NativeStore store, NativeDraw draw, int every)
      {
        (stepper, this.store, this.draw, this.scene, this.every) = (new StoreReplay.Stepper(scene, store), store, draw, scene, every);
        from = (int)R.Num(R.Get(Json.Parse(File.ReadAllText(scene + ".drawn.json")), "from"));
      }

      public bool Next()
      {
        if (!stepper.Next()) return false;
        // (taken the step before the first drawn, once the scene's last set is added and its points fixed)
        if (++steps == from - 1) draw.Load(store, scene);
        if (steps < from) return true;
        var t = System.Diagnostics.Stopwatch.GetTimestamp();
        draw.Run(1.0 / 60);
        if ((steps - draw.From) % every != 0) { ms += Elapsed(t); return true; }
        draw.Read();
        ms += Elapsed(t);
        frames.AddRange(draw.DO);
        kept++;
        return true;
      }

      /** Writes the drawn frames to out (f32) and answers the summary line as JSON. */
      public string Finish(string outPath, string device)
      {
        draw.Destroy();
        store?.Destroy();
        var bytes = new byte[frames.Count * 4];
        Buffer.BlockCopy(frames.ToArray(), 0, bytes, 0, bytes.Length);
        File.WriteAllBytes(outPath, bytes);
        return $"{{\"device\":\"{device}\",\"steps\":{steps},\"kept\":{kept},\"drawMs\":{(ms / Math.Max(1, steps - draw.From + 1)).ToString(System.Globalization.CultureInfo.InvariantCulture)}}}";
      }
    }

    static double Elapsed(long t) => (System.Diagnostics.Stopwatch.GetTimestamp() - t) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;
  }
}
