// The body store on Unity's GPU: the store's arrays as raw graphics buffers, each kernel a compute shader of Tint's HLSL
// from the one WGSL (exports/store/build.mjs), the world's plan as one command buffer a step. Per-dispatch values lie in
// one constant buffer, each dispatch's at its own offset, as WebGPU's dynamic offsets. Positions come back a step later.
using System;
using System.Collections.Generic;
using Aya.Js;
using UnityEngine;
using UnityEngine.Rendering;
using Kernels = Avbd.StoreKernels;

namespace Aya
{
    public sealed class ComputeStore : NativeStore
    {
        const string DIR = "AyaStore/";
        const int SIZE = 64;
        // (the uniforms' names are the compiler's: cbuffers.json)
        readonly string[] names = { "F", "I", "A", "", "" };
        readonly ComputeShader[] shaders;
        readonly ComputeShader keep;
        readonly int[][] bindings;
        readonly int stride = Math.Max(16, SystemInfo.constantBufferOffsetAlignment);
        GraphicsBuffer[] buffers = Array.Empty<GraphicsBuffer>();
        GraphicsBuffer parameters, dispatches;
        readonly CommandBuffer commands = new() { name = "Aya store" };
        /** The step's GPU time, and the work's after it, read by a Recorder a few frames on (StoreBench). */
        public static readonly UnityEngine.Profiling.CustomSampler Sampler = UnityEngine.Profiling.CustomSampler.Create("Aya store", true), ThenSampler = UnityEngine.Profiling.CustomSampler.Create("Aya draw", true);
        Action<CommandBuffer> then;
        /** Work recorded after each step's (the draw prep). */
        public Action<CommandBuffer> Then { get => then; set { then = value; if (buffers.Length > 0) Plan(); } }
        /** The store's float buffer (F). */
        public GraphicsBuffer FBuffer => buffers[0];
        readonly List<(JsTypedArray view, int from, int to)> pending = new();
        AsyncGPUReadbackRequest reading;
        bool submitted;
        // (without readback: the steps queued since the last sync, timed to their end)
        readonly System.Diagnostics.Stopwatch queued = new();

        public ComputeStore()
        {
            Same(Resources.Load<TextAsset>(DIR + "sources").text);
            shaders = Array.ConvertAll(Kernels.Kernels, (k) => Resources.Load<ComputeShader>(DIR + k));
            keep = Resources.Load<ComputeShader>(DIR + "keep");
            var table = Json.Parse(Resources.Load<TextAsset>(DIR + "bindings").text);
            var cbuffers = Json.Parse(Resources.Load<TextAsset>(DIR + "cbuffers").text);
            for (int b = 3; b < 5; b++) names[b] = R.Str(R.Get(cbuffers, b.ToString()));
            bindings = Array.ConvertAll(Kernels.Kernels, (k) => { var list = (JsArray)R.Get(table, k).O; var b = new int[list.Length]; for (int i = 0; i < b.Length; i++) b[i] = (int)R.Num(list.Items[i]); return b; });
            Warm(shaders, bindings, names, 3);
            Warm(new[] { keep }, new[] { new[] { 0, 1 } }, new[] { "From", "To" }, 2);
        }

        static readonly System.Collections.Generic.HashSet<ComputeShader> warmed = new();
        /** Kernels first dispatched after their warm-up (each logged): none where every pipeline was made ahead. */
        public static int Unwarmed { get; private set; }

        /** Each kernel dispatched once on scratch buffers with zero counts, so it does nothing but have its pipeline made
         * as the store is, while its Character waits hidden; `raws` of `names` are buffers, the rest constant buffers. */
        internal static void Warm(ComputeShader[] kernels, int[][] bindings, string[] names, int raws)
        {
            using var commands = new CommandBuffer { name = "Aya warm" };
            var scratch = new GraphicsBuffer(GraphicsBuffer.Target.Raw, 4, 4);
            var zeros = new GraphicsBuffer(GraphicsBuffer.Target.Constant, 4096, 16);
            zeros.SetData(new int[4 * 4096]);
            for (int k = 0; k < kernels.Length; k++)
            {
                foreach (int b in bindings[k])
                    if (b < raws) commands.SetComputeBufferParam(kernels[k], 0, names[b], scratch);
                    else commands.SetComputeConstantBufferParam(kernels[k], names[b], zeros, 0, 16 * 4096);
                commands.DispatchCompute(kernels[k], 0, 1, 1, 1);
                warmed.Add(kernels[k]);
            }
            Graphics.ExecuteCommandBuffer(commands);
            scratch.Release();
            zeros.Release();
        }

        /** A kernel about to be dispatched: counted and logged where it was not warmed. */
        internal static void Dispatching(ComputeShader kernel)
        {
            if (warmed.Add(kernel)) Debug.LogWarning($"Aya kernel {kernel.name} first dispatched unwarmed ({++Unwarmed})");
        }

        GraphicsBuffer Raw<T>(T[] data) where T : struct
        {
            var b = new GraphicsBuffer(GraphicsBuffer.Target.Raw, Math.Max(4, data.Length), 4);
            b.SetData(data);
            return b;
        }

        public override void Load(V w)
        {
            // (kept: each set's points the new store copies from the one in use, the writes that holds put there first)
            var (kept, was) = (buffers.Length > 0 ? Kept(w) : null, buffers);
            if (kept != null) Upload();
            Free(kept == null);
            base.Load(w);
            buffers = new[] { Raw(F.A), Raw(I.A), Raw(A.A) };
            if (kept != null)
            {
                Keep(was[0], buffers[0], kept);
                foreach (var b in was) b.Release();
            }
            parameters = new GraphicsBuffer(GraphicsBuffer.Target.Constant, (ParamCount + 3) / 4, 16);
            pending.Clear();
            Plan();
        }

        public override void Replan(V w)
        {
            base.Replan(w);
            if (buffers.Length > 0) Plan();
        }

        // every dispatch's values at its offset in one constant buffer, and the step's commands recorded once
        void Plan()
        {
            dispatches?.Release();
            dispatches = new GraphicsBuffer(GraphicsBuffer.Target.Constant, Math.Max(1, Steps.Length) * stride / 16, 16);
            var table = new int[Math.Max(1, Steps.Length) * stride / 4];
            for (int k = 0; k < Steps.Length; k++) Steps[k].Values.CopyTo(table, k * stride / 4);
            dispatches.SetData(table);
            commands.Clear();
            commands.BeginSample(Sampler);
            for (int k = 0; k < Steps.Length; k++)
            {
                if (Steps[k].Count == 0) continue;
                var shader = shaders[Steps[k].Kernel];
                Dispatching(shader);
                foreach (int b in bindings[Steps[k].Kernel])
                    if (b < 3) commands.SetComputeBufferParam(shader, 0, names[b], buffers[b]);
                    else commands.SetComputeConstantBufferParam(shader, names[b], b == 3 ? parameters : dispatches, b == 3 ? 0 : k * stride, b == 3 ? 16 * ((ParamCount + 3) / 4) : 16);
                commands.DispatchCompute(shader, 0, (Steps[k].Count + SIZE - 1) / SIZE, 1, 1);
            }
            commands.EndSample(Sampler);
            if (then == null) return;
            commands.BeginSample(ThenSampler);
            then(commands);
            commands.EndSample(ThenSampler);
        }

        public override void Touched(JsTypedArray view, int from, int to) => pending.Add((view, from, to));

        protected override void Run()
        {
            Land();
            if (!ReadBack) queued.Start();
            Upload();
            var p = new int[4 * ((ParamCount + 3) / 4)];
            Params(p);
            parameters.SetData(p);
            Graphics.ExecuteCommandBuffer(commands);
            int x = Offsets[Array.IndexOf(Kernels.Fields, "x")];
            if (!ReadBack) return;
            reading = AsyncGPUReadback.Request(buffers[0], 4 * 3 * W.pointCount, 4 * x);
            submitted = true;
        }

        // the host's writes since the last step put in the store
        void Upload()
        {
            foreach (var (k, from, to) in Uploads(pending))
            {
                if (k == 0) buffers[0].SetData(F.A, from, from, to - from);
                else buffers[k].SetData(k == 1 ? I.A : A.A, from, from, to - from);
            }
            pending.Clear();
        }

        // each span of floats ([src, dst, n]) copied from one store's F to another's
        void Keep(GraphicsBuffer from, GraphicsBuffer to, int[] spans)
        {
            var copies = new CommandBuffer { name = "Aya store kept" };
            Dispatching(keep);
            copies.SetComputeBufferParam(keep, 0, "From", from);
            copies.SetComputeBufferParam(keep, 0, "To", to);
            for (int k = 0; k < spans.Length; k += 3)
            {
                copies.SetComputeIntParam(keep, "Src", spans[k]);
                copies.SetComputeIntParam(keep, "Dst", spans[k + 1]);
                copies.SetComputeIntParam(keep, "Count", spans[k + 2]);
                copies.DispatchCompute(keep, 0, (spans[k + 2] + SIZE - 1) / SIZE, 1, 1);
            }
            Graphics.ExecuteCommandBuffer(copies);
            copies.Release();
        }

        // the last step's positions into the host's x, but where the host has written since (a reset)
        void Land()
        {
            if (!submitted) return;
            reading.WaitForCompletion();
            submitted = false;
            if (reading.hasError) return;
            Landed(reading.GetData<float>().AsReadOnlySpan(), Offsets[Array.IndexOf(Kernels.Fields, "x")], pending);
        }

        /** The whole store back in the host's arrays. */
        public override void Sync()
        {
            if (buffers.Length == 0) return;
            if (submitted) { reading.WaitForCompletion(); submitted = false; }
            if (queued.IsRunning)
            {
                AsyncGPUReadback.Request(buffers[0], 4, 0).WaitForCompletion();
                GpuMs += queued.Elapsed.TotalMilliseconds;
                queued.Reset();
            }
            buffers[0].GetData(F.A);
            buffers[1].GetData(I.A);
            buffers[2].GetData(A.A);
        }

        // (its buffers too, unless a new store keeps from them first)
        void Free(bool all = true)
        {
            if (submitted) { reading.WaitForCompletion(); submitted = false; }
            if (all) foreach (var b in buffers) b.Release();
            parameters?.Release();
            dispatches?.Release();
            buffers = Array.Empty<GraphicsBuffer>();
            (parameters, dispatches) = (null, null);
        }

        public override void Destroy()
        {
            Free();
            base.Destroy();
        }
    }
}
