// The draw prep on Unity's GPU, recorded after each step of a ComputeStore: its tables as raw buffers, the drawn vertices
// written straight into a mesh's vertex buffer (ClothMesh: two float4 a vertex), so any material draws it, or into a
// buffer of their own to read back.
using System;
using Aya.Js;
using UnityEngine;
using UnityEngine.Rendering;
using Kernels = Avbd.DrawKernels;

namespace Aya
{
    public sealed class ComputeDraw : NativeDraw
    {
        const string DIR = "AyaStore/";
        const int SIZE = 64;
        readonly string[] names = { "F", "DF", "DI", "DO", "", "" };
        readonly ComputeStore owner;
        readonly bool intoMesh;
        /** The mesh drawn into (ClothMesh), once loaded. */
        public Mesh Mesh;
        readonly ComputeShader[] shaders;
        readonly int[][] bindings;
        readonly int stride = Math.Max(16, SystemInfo.constantBufferOffsetAlignment);
        GraphicsBuffer df, di, parameters, dispatches, drawn;

        /** After the store's steps; into a mesh's vertex buffer when asked. */
        public ComputeDraw(ComputeStore store, bool intoMesh = false)
        {
            owner = store;
            this.intoMesh = intoMesh;
            if (Resources.Load<TextAsset>(DIR + "draw-sources").text.Trim() != Avbd.DrawSources.Hash) throw new InvalidOperationException("the GPU draw kernels and the runtime's are from different draw.js: node exports/store/build.mjs, then regenerate the runtime");
            shaders = Array.ConvertAll(Kernels.Kernels, (k) => Resources.Load<ComputeShader>(DIR + k));
            var table = Json.Parse(Resources.Load<TextAsset>(DIR + "bindings").text);
            var cbuffers = Json.Parse(Resources.Load<TextAsset>(DIR + "cbuffers").text);
            // (the store's cbuffers are at 3 and 4, the draw's at 4 and 5, named alike)
            names[4] = R.Str(R.Get(cbuffers, "3"));
            names[5] = R.Str(R.Get(cbuffers, "4"));
            bindings = Array.ConvertAll(Kernels.Kernels, (k) => Array.ConvertAll(Numbers(R.Get(table, k)), (v) => (int)v));
            ComputeStore.Warm(shaders, bindings, names, 4);
        }

        static GraphicsBuffer Raw<T>(T[] data) where T : struct
        {
            var b = new GraphicsBuffer(GraphicsBuffer.Target.Raw, Math.Max(4, data.Length), 4);
            b.SetData(data);
            return b;
        }

        protected override void Loaded()
        {
            Release();
            df = Raw(DF);
            di = Raw(DI);
            if (intoMesh) Mesh = ClothMesh.Of(this, Mesh);
            drawn = intoMesh ? Mesh.GetVertexBuffer(0) : new GraphicsBuffer(GraphicsBuffer.Target.Raw, DO.Length, 4);
            var p = new int[4 * ((ParamCount + 3) / 4)];
            Params(p, Live ? 0 : 1.0 / 60);
            parameters = new GraphicsBuffer(GraphicsBuffer.Target.Constant, p.Length / 4, 16);
            parameters.SetData(p);
            var table = new int[2 * stride / 4];
            table[0] = Parts;
            table[stride / 4] = Vertices;
            dispatches = new GraphicsBuffer(GraphicsBuffer.Target.Constant, 2 * stride / 16, 16);
            dispatches.SetData(table);
            if (!Live) owner.Then = Record;
        }

        // drawEase over the parts, then drawPrep over the vertices
        void Record(CommandBuffer commands)
        {
            var ids = new[] { owner.FBuffer, df, di, drawn };
            foreach (int k in new[] { Ease, Prep })
            {
                ComputeStore.Dispatching(shaders[k]);
                foreach (int b in bindings[k])
                    if (b < 4) commands.SetComputeBufferParam(shaders[k], 0, names[b], ids[b]);
                    else commands.SetComputeConstantBufferParam(shaders[k], names[b], b == 4 ? parameters : dispatches, b == 4 ? 0 : (k == Ease ? 0 : stride), b == 4 ? parameters.count * 16 : 16);
                commands.DispatchCompute(shaders[k], 0, ((k == Ease ? Parts : Vertices) + SIZE - 1) / SIZE, 1, 1);
            }
        }

        // (run in the store's step, unless live)
        public override void Run(double dt)
        {
            if (!Live) return;
            var (from, count) = ShareRange;
            df.SetData(DF, from, from, count);
            using var commands = new CommandBuffer { name = "Aya draw" };
            Record(commands);
            Graphics.ExecuteCommandBuffer(commands);
        }

        public override void Read() => drawn.GetData(DO);

        void Release()
        {
            foreach (var b in new[] { df, di, parameters, dispatches, drawn }) b?.Release();
            (df, di, parameters, dispatches, drawn) = (null, null, null, null, null);
        }

        public override void Destroy()
        {
            if (owner.Then == (Action<CommandBuffer>)Record) owner.Then = null;
            Release();
        }
    }

    /** A mesh whose vertex buffer holds the draw prep's vertices ([x y z 1] [nx ny nz 0]), its uvs in a stream of their own. */
    public static class ClothMesh
    {
        /** Made anew for the draw's parts, `was` destroyed. */
        public static Mesh Of(NativeDraw draw, Mesh was = null)
        {
            if (was != null) UnityEngine.Object.Destroy(was);
            var mesh = new Mesh { indexFormat = IndexFormat.UInt32, vertexBufferTarget = GraphicsBuffer.Target.Vertex | GraphicsBuffer.Target.Raw };
            var layout = new System.Collections.Generic.List<VertexAttributeDescriptor> { new(VertexAttribute.Position, VertexAttributeFormat.Float32, 4, 0), new(VertexAttribute.Normal, VertexAttributeFormat.Float32, 4, 0) };
            if (draw.Uvs != null) layout.Add(new(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 2, 1));
            mesh.SetVertexBufferParams(draw.Vertices, layout.ToArray());
            if (draw.Uvs != null) mesh.SetVertexBufferData(draw.Uvs, 0, 0, draw.Uvs.Length, 1);
            mesh.SetIndexBufferParams(draw.Indices.Length, IndexFormat.UInt32);
            mesh.SetIndexBufferData(draw.Indices, 0, 0, draw.Indices.Length);
            // (a submesh for each part, so each can wear its own material)
            mesh.subMeshCount = draw.Triangles.Length;
            for (int k = 0, at = 0; k < draw.Triangles.Length; at += draw.Triangles[k++])
                mesh.SetSubMesh(k, new SubMeshDescriptor(at, draw.Triangles[k]), MeshUpdateFlags.DontRecalculateBounds);
            mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 1e4f);
            return mesh;
        }
    }
}
