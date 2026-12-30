// The draw prep on Godot's GPU, after each step of its RdStore or when its host draws: its tables as storage buffers,
// the drawn vertices written into an rgba32float texture (two texels a vertex, 2048 a row), which a spatial shader reads
// by VERTEX_ID through a Texture2DRD (ClothMaterial), with no copy, or a host reads back.
#nullable disable
using System;
using System.Runtime.InteropServices;
using Aya.Js;
using Godot;
using Kernels = Avbd.DrawKernels;

namespace Aya
{
    public sealed class RdDraw : NativeDraw
    {
        const string DIR = "res://addons/aya/store/kernels/";
        const int SIZE = 64, TEXELS = 2048;
        readonly RdStore owner;
        readonly RenderingDevice rd;
        readonly Rid[] shaders, pipelines;
        readonly int[][] bindings;
        Rid df, di, parameters;
        Rid[] dispatch = Array.Empty<Rid>(), sets = Array.Empty<Rid>();
        /** The drawn vertices, for a Texture2DRD. */
        public Rid Texture;
        public int Height;

        public RdDraw(RdStore store)
        {
            owner = store;
            rd = store.rd;
            if (FileAccess.GetFileAsString($"{DIR}draw-sources.txt").Trim() != Avbd.DrawSources.Hash) throw new InvalidOperationException("the GPU draw kernels and the runtime's are from different draw.js: node exports/store/build.mjs, then regenerate the runtime");
            shaders = new Rid[Kernels.Kernels.Length];
            pipelines = new Rid[shaders.Length];
            bindings = new int[shaders.Length][];
            var all = Godot.Json.ParseString(FileAccess.GetFileAsString($"{DIR}bindings.json")).AsGodotDictionary();
            for (int k = 0; k < shaders.Length; k++)
            {
                var spirv = new RDShaderSpirV();
                spirv.SetStageBytecode(RenderingDevice.ShaderStage.Compute, FileAccess.GetFileAsBytes($"{DIR}{Kernels.Kernels[k]}.spv"));
                shaders[k] = rd.ShaderCreateFromSpirV(spirv, Kernels.Kernels[k]);
                pipelines[k] = rd.ComputePipelineCreate(shaders[k]);
                bindings[k] = all[Kernels.Kernels[k]].AsInt32Array();
            }
        }

        static byte[] Bytes<T>(T[] a) where T : unmanaged => MemoryMarshal.AsBytes(a.AsSpan()).ToArray();
        // (rounded up to whole 16-byte rows)
        Rid Storage(byte[] b) { var p = new byte[Math.Max(16, (b.Length + 15) / 16 * 16)]; b.CopyTo(p, 0); return rd.StorageBufferCreate((uint)p.Length, p); }

        protected override void Loaded()
        {
            if (owner.Then == Dispatch) owner.Then = null;
            Height = (2 * Vertices + TEXELS - 1) / TEXELS;
            var (f, i, p) = (Bytes(DF), Bytes(DI), new int[4 * ((ParamCount + 3) / 4)]);
            Params(p, Live ? 0 : 1.0 / 60);
            // (what it replaces freed once frames have drawn with its texture, which parts' materials take at their next step)
            RdStore.OnRender(() => { var was = Held(); Make(f, i, p); FreeLater(was); });
            if (!Live) owner.Then = Dispatch;
        }

        (Rid[] Sets, Rid[] Others) Held() => (sets, [.. dispatch, parameters, df, di, Texture]);

        // (each replaced set freed after frames have drawn with it, or as the draw is destroyed)
        readonly System.Collections.Generic.List<((Rid[] Sets, Rid[] Others) Rids, Action Drawn)> replaced = new();
        void FreeLater((Rid[] Sets, Rid[] Others) was)
        {
            var left = 3;
            void Drawn()
            {
                if (--left > 0) return;
                Freed(replaced.FindIndex((r) => r.Rids == was));
            }
            replaced.Add((was, Drawn));
            RenderingServer.FramePostDraw += Drawn;
        }

        void Freed(int k)
        {
            var (rids, drawn) = replaced[k];
            replaced.RemoveAt(k);
            RenderingServer.FramePostDraw -= drawn;
            RdStore.OnRender(() => Free(rids));
        }

        // (a set before the buffers it binds, as freeing a buffer frees its sets)
        void Free((Rid[] Sets, Rid[] Others) rids)
        {
            foreach (var r in rids.Sets) if (r.IsValid && rd.UniformSetIsValid(r)) rd.FreeRid(r);
            foreach (var r in rids.Others) if (r.IsValid) rd.FreeRid(r);
        }

        void Make(byte[] f, byte[] i, int[] p)
        {
            df = Storage(f);
            di = Storage(i);
            var format = new RDTextureFormat
            {
                Format = RenderingDevice.DataFormat.R32G32B32A32Sfloat, Width = TEXELS, Height = (uint)Height,
                UsageBits = RenderingDevice.TextureUsageBits.StorageBit | RenderingDevice.TextureUsageBits.SamplingBit | RenderingDevice.TextureUsageBits.CanCopyFromBit,
            };
            Texture = rd.TextureCreate(format, new RDTextureView());
            parameters = rd.UniformBufferCreate((uint)(4 * p.Length), Bytes(p));
            dispatch = new Rid[2];
            sets = new Rid[2];
            for (int k = 0; k < 2; k++)
            {
                dispatch[k] = rd.UniformBufferCreate(16, Bytes(new[] { k == Ease ? Parts : Vertices, 0, 0, 0 }));
                var uniforms = new Godot.Collections.Array<RDUniform>();
                var ids = new[] { owner.FBuffer, df, di, Texture, parameters, dispatch[k] };
                foreach (int b in bindings[k])
                {
                    var u = new RDUniform { UniformType = b == 3 ? RenderingDevice.UniformType.Image : b < 3 ? RenderingDevice.UniformType.StorageBuffer : RenderingDevice.UniformType.UniformBuffer, Binding = b };
                    u.AddId(ids[b]);
                    uniforms.Add(u);
                }
                sets[k] = rd.UniformSetCreate(uniforms, shaders[k], 0);
            }
        }

        // drawEase over the parts, then drawPrep over the vertices
        void Dispatch()
        {
            long list = rd.ComputeListBegin();
            foreach (int k in new[] { Ease, Prep })
            {
                rd.ComputeListBindComputePipeline(list, pipelines[k]);
                rd.ComputeListBindUniformSet(list, sets[k], 0);
                rd.ComputeListDispatch(list, (uint)(((k == Ease ? Parts : Vertices) + SIZE - 1) / SIZE), 1, 1);
                rd.ComputeListAddBarrier(list);
            }
            rd.ComputeListEnd();
        }

        // (run in the store's step; live, after it in the frame, at the shares the host eased)
        public override void Run(double dt)
        {
            if (!Live) return;
            var (from, count) = ShareRange;
            var shares = MemoryMarshal.AsBytes(DF.AsSpan(from, count)).ToArray();
            RdStore.OnRender(() =>
            {
                rd.BufferUpdate(df, (uint)(4 * from), (uint)shares.Length, shares);
                Dispatch();
            });
        }

        public override void Read()
        {
            var texels = MemoryMarshal.Cast<byte, float>(rd.TextureGetData(Texture, 0));
            texels.Slice(0, DO.Length).CopyTo(DO);
        }

        public override void Destroy()
        {
            if (owner.Then == Dispatch) owner.Then = null;
            while (replaced.Count > 0) Freed(0);
            RdStore.OnRender(() =>
            {
                Free(Held());
                sets = dispatch = Array.Empty<Rid>();
                parameters = df = di = Texture = default;
            });
        }

        /** Its kernels freed, as its store is destroyed. */
        public void Release()
        {
            RdStore.OnRender(() =>
            {
                foreach (var p in pipelines) rd.FreeRid(p);
                foreach (var s in shaders) rd.FreeRid(s);
            });
        }
    }
}
