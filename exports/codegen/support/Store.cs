// The body store's world (src/geometry/cloth/avbd/world.js) stepped natively: an engine's store stands where world.js
// keeps its WebGPU store (gpu.js), answering the same calls (load, replan, touched, step, sync, destroy), so the world's
// tables, colouring and stage plan stay the generated runtime's. The kernels are the generated native ones
// (exports/codegen/kernels.mjs). An engine gives only its atoms: how a dispatch runs, and on a GPU uploads and readback.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Kernels = Avbd.StoreKernels;

namespace Aya.Js
{
  public abstract unsafe class NativeStore
  {
    /** A dispatch: its kernel, how many indices, and its per-dispatch values (Kernels.Dispatch's order, count among them). */
    public struct Dispatch { public int Kernel, Count; public int[] Values; }

    public F32 F;
    public I32 I, A;
    public int[] Offsets = new int[Kernels.Fields.Length];
    public Dispatch[] Steps = Array.Empty<Dispatch>();
    public Kernels.Store W;
    /** A GPU store reads positions back each step (a step late); off, only Sync reads them. */
    public bool ReadBack = true;
    /** The GPU's time for the steps (ms): its timestamps where the device has them, else steps queued back to back until done. */
    public double GpuMs;
    GCHandle[] pinned = Array.Empty<GCHandle>();
    protected V world;

    /** Throws unless GPU kernels made from `sources` match the runtime's C# kernels (both from one kernels.js). */
    protected static void Same(string sources)
    {
      if (sources.Trim() != Avbd.StoreSources.Hash) throw new InvalidOperationException($"the GPU kernels (sources {sources.Trim()}) and the runtime's (sources {Avbd.StoreSources.Hash}) are from different kernels.js: node exports/store/build.mjs, then regenerate the runtime");
    }

    /** This store as world.js calls it: world.gpu = store.Value(), the same object each time, so a pool sees it is the store it has. */
    public V Value() => value ??= Made();
    V? value;
    V Made()
    {
      var o = new JsObject();
      R.Put(o, "load", new V(R.Fn("load", (V w) => { Load(w); LoadDraw(w); return default; })));
      R.Put(o, "replan", new V(R.Fn("replan", (V w) => { Replan(w); return default; })));
      R.Put(o, "touched", new V(R.Fn("touched", (V self, V[] a) => { var view = (JsTypedArray)R.Arg(a, 0).O; Touched(view, (int)R.Num(R.Arg(a, 1)), a.Length > 2 ? (int)R.Num(a[2]) : view.Length); return default; })));
      R.Put(o, "step", new V(R.Fn("step", (V w) => { Step(); return default; })));
      R.Put(o, "sync", new V(R.Fn("sync", (V w) => { Sync(); return new V(new JsPromise(default)); })));
      R.Put(o, "destroy", new V(R.Fn("destroy", () => { Destroy(); return default; })));
      if (Drawn is null) return new V(o);
      R.Put(o, "loadDraw", new V(R.Fn("loadDraw", (V w) => { LoadDraw(w); return default; })));
      R.Put(o, "draw", new V(R.Fn("draw", (V w) => { Drawn.Draw(); return default; })));
      return new V(o);
    }

    /** Its draw prep (world.js draw), given before the world first takes the store: the parts' vertices drawn where it steps. */
    public NativeDraw Drawn;
    /** Whether its draw holds a world's parts now, and the loads so far (each may move and reorder them). */
    public bool Drawing;
    public int DrawLoads;

    void LoadDraw(V w)
    {
      if (Drawn is null) return;
      Drawing = R.Truthy(R.Get(w, "drawing"));
      if (Drawing) Drawn.Load(this, w);
      else Drawn.Destroy();
      DrawLoads++;
    }

    /** The world's whole store taken (on build, or when the world moves here). */
    public virtual void Load(V w)
    {
      world = w;
      foreach (var h in pinned) h.Free();
      var arrays = R.Get(w, "arrays");
      F = (F32)R.Get(arrays, "F").O; I = (I32)R.Get(arrays, "I").O; A = (I32)R.Get(arrays, "A").O;
      pinned = new[] { GCHandle.Alloc(F.A, GCHandleType.Pinned), GCHandle.Alloc(I.A, GCHandleType.Pinned), GCHandle.Alloc(A.A, GCHandleType.Pinned) };
      var offsets = R.Get(R.Get(w, "layout"), "offsets");
      for (int k = 0; k < Offsets.Length; k++) Offsets[k] = (int)R.Num(R.Get(offsets, Kernels.Fields[k]));
      W = default;
      Kernels.Bind(ref W, (float*)pinned[0].AddrOfPinnedObject(), (int*)pinned[1].AddrOfPinnedObject(), (int*)pinned[2].AddrOfPinnedObject(), Offsets);
      Replan(w);
    }

    /** The world's stage plan taken up: kernel, count and colour offset per dispatch. */
    public virtual void Replan(V w)
    {
      var steps = (JsArray)R.Get(w, "steps").O;
      Steps = new Dispatch[steps.Length];
      for (int k = 0; k < steps.Length; k++)
      {
        var s = steps.Items[k];
        var values = new int[Kernels.Dispatch.Length];
        for (int m = 0; m < values.Length; m++) values[m] = (int)R.Num(R.Get(s, Kernels.Dispatch[m]));
        Steps[k] = new Dispatch { Kernel = Array.IndexOf(Kernels.Kernels, R.Str(R.Get(s, "kernel"))), Count = (int)R.Num(R.Get(s, "count")), Values = values };
      }
    }

    /** A host write to a range of a view of the store (a GPU uploads it before the next step). */
    public virtual void Touched(JsTypedArray view, int from, int to) { }

    /** Positions read back (`x`, F's from `at`) taken into F, but where the host has written since (a reset). */
    protected void Landed(ReadOnlySpan<float> x, int at, List<(JsTypedArray view, int from, int to)> touched)
    {
      int end = at + x.Length;
      var kept = touched.FindAll((t) => t.view.Raw == F.A).ConvertAll((t) => (From: Math.Max(at, t.view.Off + t.from), To: Math.Min(end, t.view.Off + t.to))).FindAll((r) => r.From < r.To);
      kept.Sort();
      int from = at;
      foreach (var (a, b) in kept)
      {
        if (a > from) x.Slice(from - at, a - from).CopyTo(F.A.AsSpan(from));
        from = Math.Max(from, b);
      }
      if (from < end) x.Slice(from - at).CopyTo(F.A.AsSpan(from));
    }

    // (ranges closer than this, in elements, go up as one)
    const int GAP = 4096;
    /** Host writes as uploads: F's, I's and A's (0, 1, 2) ranges in order, near ones joined, so a step makes a few
     * uploads however many ranges the host touched. */
    protected List<(int Buffer, int From, int To)> Uploads(List<(JsTypedArray view, int from, int to)> touched)
    {
      var ranges = touched.ConvertAll((t) => (Buffer: t.view.Raw == F.A ? 0 : t.view.Raw == I.A ? 1 : 2, From: t.view.Off + t.from, To: t.view.Off + t.to));
      ranges.Sort();
      var joined = new List<(int Buffer, int From, int To)>();
      foreach (var r in ranges)
      {
        if (joined.Count > 0 && joined[^1].Buffer == r.Buffer && r.From <= joined[^1].To + GAP) joined[^1] = (r.Buffer, joined[^1].From, Math.Max(joined[^1].To, r.To));
        else joined.Add(r);
      }
      return joined;
    }

    /** The spans of F a new store keeps from the one in use (the world's carry: [src, dst, n] floats each), or null. */
    protected static int[] Kept(V w)
    {
      var carry = R.Get(w, "carry");
      if (carry.IsNullish) return null;
      var spans = (JsArray)R.Get(carry, "spans").O;
      var kept = new int[spans.Length];
      for (int k = 0; k < kept.Length; k++) kept[k] = (int)R.Num(spans.Items[k]);
      return kept;
    }

    public void Step()
    {
      var scalars = R.Get(world, "W");
      for (int k = 0; k < Kernels.Scalars.Length; k++) Kernels.SetScalar(ref W, k, R.Num(R.Get(scalars, Kernels.Scalars[k])));
      Run();
    }

    /** Every dispatch of a step, in the plan's order. */
    protected abstract void Run();

    /** A dispatch's values set in W. */
    protected void Use(in Dispatch s) { for (int m = 0; m < s.Values.Length; m++) Kernels.SetDispatch(ref W, m, s.Values[m]); }

    /** The whole state back in the host's arrays (a GPU's readback). */
    public virtual void Sync() { }

    public virtual void Destroy()
    {
      Drawn?.Destroy();
      Drawing = false;
      foreach (var h in pinned) h.Free();
      pinned = Array.Empty<GCHandle>();
    }

    /** The uniform P of the generated WGSL: field offsets, then the scalars (i32 or f32 bits). */
    public void Params(Span<int> p)
    {
      Offsets.CopyTo(p);
      for (int k = 0; k < Kernels.Scalars.Length; k++)
      {
        double v = R.Num(R.Get(R.Get(world, "W"), Kernels.Scalars[k]));
        p[Offsets.Length + k] = Kernels.ScalarIsInt[k] ? (int)v : BitConverter.SingleToInt32Bits((float)v);
      }
    }
    public static int ParamCount => Kernels.Fields.Length + Kernels.Scalars.Length;
  }

  /** On the CPU in .NET: each dispatch's indices in turn, or spread over threads where it is long and its order free. */
  public sealed unsafe class CpuStore : NativeStore
  {
    public int ParallelFrom = 4096;
    const int BATCH = 512;

    protected override void Run()
    {
      foreach (var s in Steps)
      {
        Use(s);
        if (s.Count < ParallelFrom) { Kernels.Run(s.Kernel, 0, s.Count, ref W); continue; }
        var w = W;
        System.Threading.Tasks.Parallel.For(0, (s.Count + BATCH - 1) / BATCH, (b) => { var local = w; Kernels.Run(s.Kernel, b * BATCH, Math.Min(s.Count, (b + 1) * BATCH), ref local); });
      }
    }
  }
}
