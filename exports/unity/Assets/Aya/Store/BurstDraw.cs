// The draw prep on Unity's CPU beside a BurstStore: the generated C# kernels (draw.cs.js) compiled by Burst, the
// vertices a parallel job, then written into the mesh's vertex buffer (ClothMesh) when asked.
using Aya.Js;
using System;
using System.Runtime.InteropServices;
using Unity.Burst;
using Unity.Collections;
using Unity.Collections.LowLevel.Unsafe;
using Unity.Jobs;
using UnityEngine;
using Kernels = Avbd.DrawKernels;

namespace Aya
{
    public sealed unsafe class BurstDraw : NativeDraw
    {
        const int Batch = 256;
        readonly bool intoMesh;
        /** The mesh drawn into (ClothMesh), once loaded. */
        public Mesh Mesh;
        NativeArray<Kernels.Store> store1;
        GCHandle[] pinned = Array.Empty<GCHandle>();

        public BurstDraw(bool intoMesh = false) { this.intoMesh = intoMesh; }

        [BurstCompile(DisableSafetyChecks = true, CompileSynchronously = true)]
        struct Prep : IJobParallelForBatch
        {
            [NativeDisableUnsafePtrRestriction] public Kernels.Store* W;
            public void Execute(int start, int count) => Kernels.Run(1, start, start + count, ref *W);
        }

        protected override void Loaded()
        {
            Destroy();
            pinned = new[] { GCHandle.Alloc(store.F.A, GCHandleType.Pinned), GCHandle.Alloc(DF, GCHandleType.Pinned), GCHandle.Alloc(DI, GCHandleType.Pinned), GCHandle.Alloc(DO, GCHandleType.Pinned) };
            store1 = new NativeArray<Kernels.Store>(1, Allocator.Persistent);
            var W = (Kernels.Store*)store1.GetUnsafePtr();
            Kernels.Bind(ref *W, (float*)pinned[0].AddrOfPinnedObject(), (float*)pinned[1].AddrOfPinnedObject(), (int*)pinned[2].AddrOfPinnedObject(), (float*)pinned[3].AddrOfPinnedObject(), Offsets);
            if (intoMesh) Mesh = ClothMesh.Of(this, Mesh);
        }

        public override void Run(double dt)
        {
            var W = (Kernels.Store*)store1.GetUnsafePtr();
            Kernels.SetScalar(ref *W, 0, dt);
            Kernels.Run(Ease, 0, Parts, ref *W);
            new Prep { W = W }.ScheduleBatch(Vertices, Batch).Complete();
            if (Mesh != null) Mesh.SetVertexBufferData(DO, 0, 0, DO.Length, 0, UnityEngine.Rendering.MeshUpdateFlags.DontRecalculateBounds | UnityEngine.Rendering.MeshUpdateFlags.DontValidateIndices);
        }

        public override void Destroy()
        {
            foreach (var h in pinned) h.Free();
            pinned = Array.Empty<GCHandle>();
            if (store1.IsCreated) store1.Dispose();
        }
    }
}
