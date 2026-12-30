// The body store on Godot's GPU: the store's arrays as storage buffers of a RenderingDevice, each kernel Tint's SPIR-V of
// the one WGSL (exports/store/build.mjs), dispatched in the world's plan. Godot binds no uniform at an offset, so each
// dispatch has its own small uniform of per-dispatch values. It runs on the renderer's device: its work goes to the render
// thread and the frame submits it, so what it draws (RdDraw) reads the store with no copy. Positions come back as the
// frames that ran them finish, or in lockstep a step later, as on WebGPU (a stall each step, for checks).
// It owns every device resource it makes and frees them all as it is destroyed, before that returns: work left on the
// render thread or a readback landing later would call into C# after .NET has gone, as a game quits.
#nullable disable
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Aya.Js;
using Godot;
using Kernels = Avbd.StoreKernels;

namespace Aya
{
    public sealed class RdStore : NativeStore
    {
        const string DIR = "res://addons/aya/store/kernels/";
        const int SIZE = 64;
        public readonly RenderingDevice rd = RenderingServer.GetRenderingDevice();
        /** Positions read back right after each step, taken at the next: a stall each step, for a replay to match Node's. */
        public bool Lockstep;
        /** Work run after each step's, in its own compute list (the draw prep). */
        public Action Then;
        readonly Rid[] shaders, pipelines;
        readonly int[][] bindings;
        Rid[] buffers = Array.Empty<Rid>();
        Rid parameters;
        readonly List<Rid> perDispatch = new();
        Rid[] sets = Array.Empty<Rid>();
        readonly List<(JsTypedArray view, int from, int to)> pending = new();
        // (positions read back from a step, not yet taken, and the host's writes of each step since that one)
        Back landed;
        sealed record Back(int Step, byte[] X);
        readonly List<(int Step, List<(JsTypedArray view, int from, int to)> Touched)> since = new();
        int step, timed;
        /** Steps whose GPU time came back, and the GPU time (ms) of the work after them. */
        public int Timings;
        public double ThenMs;
        public int ThenTimings;
        // (where readbacks land: freed with the store, so one landing after it is dropped by Godot)
        readonly RdReadback back;

        /** Throws where Godot has no RenderingDevice (the Compatibility renderer, or headless). */
        public RdStore()
        {
            if (rd is null) throw new InvalidOperationException("no RenderingDevice: the GPU store needs the Forward+ or Mobile renderer");
            back = new RdReadback { Landed = (step, x) => landed = new(step, x) };
            Same(FileAccess.GetFileAsString($"{DIR}sources.txt"));
            shaders = new Rid[Kernels.Kernels.Length];
            pipelines = new Rid[shaders.Length];
            bindings = new int[shaders.Length][];
            for (int k = 0; k < shaders.Length; k++)
            {
                var spirv = new RDShaderSpirV();
                spirv.SetStageBytecode(RenderingDevice.ShaderStage.Compute, FileAccess.GetFileAsBytes($"{DIR}{Kernels.Kernels[k]}.spv"));
                shaders[k] = rd.ShaderCreateFromSpirV(spirv, Kernels.Kernels[k]);
                pipelines[k] = rd.ComputePipelineCreate(shaders[k]);
                bindings[k] = Godot.Json.ParseString(FileAccess.GetFileAsString($"{DIR}bindings.json")).AsGodotDictionary()[Kernels.Kernels[k]].AsInt32Array();
            }
        }

        /** Runs device work on the render thread. */
        public static void OnRender(Action work) => RenderingServer.CallOnRenderThread(Callable.From(work));

        static byte[] Bytes<T>(T[] a, int from, int count) where T : unmanaged => MemoryMarshal.AsBytes(a.AsSpan(from, count)).ToArray();

        /** The store's float buffer (F). */
        public Rid FBuffer => buffers[0];

        public override void Load(V w)
        {
            // (kept: each set's points the new store copies from the one in use, the writes that holds put there first)
            var kept = buffers.Length > 0 ? Kept(w) : null;
            var held = kept is null ? null : Written();
            if (kept is null) Free();
            base.Load(w);
            var (f, i, a) = (Bytes(F.A, 0, F.A.Length), Bytes(I.A, 0, I.A.Length), Bytes(A.A, 0, A.A.Length));
            pending.Clear();
            since.Clear();
            landed = null;
            Plan(() =>
            {
                var (was, wasParameters) = (buffers, parameters);
                buffers = new[] { Storage(f), Storage(i), Storage(a) };
                parameters = rd.UniformBufferCreate((uint)(16 * ((4 * ParamCount + 15) / 16)));
                if (kept is null) return null;
                foreach (var (k, from, data) in held) rd.BufferUpdate(was[k], (uint)(4 * from), (uint)data.Length, data);
                for (int k = 0; k < kept.Length; k += 3) rd.BufferCopy(was[0], buffers[0], (uint)(4 * kept[k]), (uint)(4 * kept[k + 1]), (uint)(4 * kept[k + 2]));
                return () => { foreach (var b in was) rd.FreeRid(b); rd.FreeRid(wasParameters); };
            });
        }

        // the host's writes since the last step, as uploads of their buffers' bytes
        List<(int Buffer, int From, byte[] Data)> Written() => Uploads(pending).ConvertAll((u) => (u.Buffer, u.From, Data: u.Buffer == 0 ? Bytes(F.A, u.From, u.To - u.From) : Bytes(u.Buffer == 1 ? I.A : A.A, u.From, u.To - u.From)));

        Rid Storage(byte[] data) => rd.StorageBufferCreate((uint)Math.Max(16, data.Length), data.Length >= 16 ? data : null);

        public override void Replan(V w)
        {
            base.Replan(w);
            landed = null;
            Plan(null);
        }

        // a uniform and a set for each dispatch, of the buffers its kernel reads, after the buffers' making where given
        // (and what that lets go of once the sets of the buffers before are freed)
        void Plan(Func<Action> make)
        {
            var steps = Steps;
            OnRender(() =>
            {
                var after = make?.Invoke();
                if (buffers.Length > 0) Bind(steps);
                after?.Invoke();
            });
        }

        void Bind(Dispatch[] steps)
        {
            // (a set before the buffers it binds, as freeing a buffer frees its sets)
            for (int k = perDispatch.Count - 1; k >= 0; k--) rd.FreeRid(perDispatch[k]);
            perDispatch.Clear();
            sets = new Rid[steps.Length];
            var all = new List<Rid>(buffers) { parameters };
            for (int k = 0; k < steps.Length; k++)
            {
                var values = steps[k].Values;
                var d = rd.UniformBufferCreate(16 * (uint)((values.Length + 3) / 4), Bytes(Pad(values), 0, 4 * ((values.Length + 3) / 4)));
                perDispatch.Add(d);
                var uniforms = new Godot.Collections.Array<RDUniform>();
                foreach (int b in bindings[steps[k].Kernel])
                {
                    var u = new RDUniform { UniformType = b < 3 ? RenderingDevice.UniformType.StorageBuffer : RenderingDevice.UniformType.UniformBuffer, Binding = b };
                    u.AddId(b < 4 ? all[b] : d);
                    uniforms.Add(u);
                }
                sets[k] = rd.UniformSetCreate(uniforms, shaders[steps[k].Kernel], 0);
                perDispatch.Add(sets[k]);
            }
        }

        static int[] Pad(int[] v) { var p = new int[4 * ((v.Length + 3) / 4)]; v.CopyTo(p, 0); return p; }

        public override void Touched(JsTypedArray view, int from, int to) => pending.Add((view, from, to));

        protected override void Run()
        {
            Land();
            var uploads = Written();
            step++;
            if (ReadBack) since.Add((step, new(pending)));
            pending.Clear();
            var p = new int[4 * ((ParamCount + 3) / 4)];
            Params(p);
            var (steps, then, at, count, mine) = (Steps, Then, Positions.At, Positions.Count, step);
            OnRender(() =>
            {
                foreach (var (k, from, data) in uploads) rd.BufferUpdate(buffers[k], (uint)(4 * from), (uint)data.Length, data);
                rd.BufferUpdate(parameters, 0, (uint)(4 * p.Length), Bytes(p, 0, p.Length));
                rd.CaptureTimestamp($"store {mine}");
                long list = rd.ComputeListBegin();
                for (int k = 0; k < steps.Length; k++)
                {
                    if (steps[k].Count == 0) continue;
                    rd.ComputeListBindComputePipeline(list, pipelines[steps[k].Kernel]);
                    rd.ComputeListBindUniformSet(list, sets[k], 0);
                    rd.ComputeListDispatch(list, (uint)((steps[k].Count + SIZE - 1) / SIZE), 1, 1);
                    rd.ComputeListAddBarrier(list);
                }
                rd.ComputeListEnd();
                rd.CaptureTimestamp($"stored {mine}");
                if (then != null) { then(); rd.CaptureTimestamp($"then {mine}"); }
                Timed();
                if (!ReadBack) return;
                if (Lockstep) landed = new(mine, rd.BufferGetData(buffers[0], (uint)(4 * at), (uint)(4 * count)));
                else
                {
                    back.Steps.Enqueue(mine);
                    rd.BufferGetDataAsync(buffers[0], new Callable(back, RdReadback.MethodName.Land), (uint)(4 * at), (uint)(4 * count));
                }
            });
        }

        (int At, int Count) Positions => (Offsets[Array.IndexOf(Kernels.Fields, "x")], 3 * W.pointCount);

        // the newest positions read back into the host's x, but where the host has written since their step (a reset)
        void Land()
        {
            var got = System.Threading.Interlocked.Exchange(ref landed, null);
            if (got is null) return;
            var (from, x) = got;
            since.RemoveAll((s) => s.Step <= from);
            var touched = new List<(JsTypedArray view, int from, int to)>(pending);
            foreach (var s in since) touched.AddRange(s.Touched);
            Landed(MemoryMarshal.Cast<byte, float>(x), Positions.At, touched);
        }

        /** Each step's GPU time as its timestamps come back, a frame or two after it (each counted once, by its step). */
        public void Timed()
        {
            var at = new Dictionary<string, long>();
            for (uint k = 0; k < rd.GetCapturedTimestampsCount(); k++) at[rd.GetCapturedTimestampName(k)] = (long)rd.GetCapturedTimestampGpuTime(k);
            for (int s = timed + 1; s <= step; s++)
            {
                if (!at.TryGetValue($"store {s}", out var start) || !at.TryGetValue($"stored {s}", out var end)) continue;
                timed = s;
                GpuMs += (end - start) / 1e6;
                Timings++;
                if (at.TryGetValue($"then {s}", out var then)) { ThenMs += (then - end) / 1e6; ThenTimings++; }
            }
        }

        /** The whole store back in the host's arrays. */
        public override void Sync()
        {
            if (buffers.Length == 0) return;
            MemoryMarshal.Cast<byte, float>(rd.BufferGetData(buffers[0])).Slice(0, F.A.Length).CopyTo(F.A);
            MemoryMarshal.Cast<byte, int>(rd.BufferGetData(buffers[1])).Slice(0, I.A.Length).CopyTo(I.A);
            MemoryMarshal.Cast<byte, int>(rd.BufferGetData(buffers[2])).Slice(0, A.A.Length).CopyTo(A.A);
        }

        // (on the render thread, as every use of what it frees)
        void Free() => OnRender(() =>
        {
            // (a set before the buffers it binds, as freeing a buffer frees its sets)
            for (int k = perDispatch.Count - 1; k >= 0; k--) rd.FreeRid(perDispatch[k]);
            perDispatch.Clear();
            foreach (var b in buffers) rd.FreeRid(b);
            if (parameters.IsValid) rd.FreeRid(parameters);
            buffers = Array.Empty<Rid>();
            parameters = default;
        });

        public override void Destroy()
        {
            // (its draw first, whose sets bind its buffers)
            base.Destroy();
            (Drawn as RdDraw)?.Release();
            Free();
            OnRender(() =>
            {
                foreach (var p in pipelines) rd.FreeRid(p);
                foreach (var s in shaders) rd.FreeRid(s);
            });
            // (its queued work done, the readbacks it asked for land nowhere)
            RenderingServer.ForceSync();
            back.Free();
        }
    }

    /** Where readbacks land, in the order asked: a Godot object, so that one landing after its store is gone finds no one to call. */
    public partial class RdReadback : GodotObject
    {
        public Action<int, byte[]> Landed;
        public readonly Queue<int> Steps = new();
        public void Land(byte[] x) => Landed(Steps.Dequeue(), x);
    }
}
