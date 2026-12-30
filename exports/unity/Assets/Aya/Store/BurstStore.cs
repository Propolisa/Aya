// The body store on Unity's CPU: the generated C# kernels (kernels.cs.js) compiled by Burst, each dispatch a parallel
// job over batches of its indices, the step's dispatches chained so the job system runs them in order and the main
// thread waits once. Each dispatch reads its own copy of the store's pointers and values.
using Aya.Js;
using Unity.Burst;
using Unity.Collections;
using Unity.Collections.LowLevel.Unsafe;
using Unity.Jobs;
using Kernels = Avbd.StoreKernels;

namespace Aya
{
    public sealed unsafe class BurstStore : NativeStore
    {
        const int Batch = 256;
        NativeArray<Kernels.Store> stores;

        [BurstCompile(DisableSafetyChecks = true, CompileSynchronously = true)]
        struct Dispatch : IJobParallelForBatch
        {
            [NativeDisableUnsafePtrRestriction] public Kernels.Store* W;
            public int Kernel;
            public void Execute(int start, int count) => Kernels.Run(Kernel, start, start + count, ref *W);
        }

        protected override void Run()
        {
            if (stores.Length != Steps.Length)
            {
                if (stores.IsCreated) stores.Dispose();
            stores = default;
                stores = new NativeArray<Kernels.Store>(Steps.Length, Allocator.Persistent);
            }
            var first = (Kernels.Store*)stores.GetUnsafePtr();
            JobHandle done = default;
            for (int k = 0; k < Steps.Length; k++)
            {
                Use(Steps[k]);
                first[k] = W;
                done = new Dispatch { W = first + k, Kernel = Steps[k].Kernel }.ScheduleBatch(Steps[k].Count, Batch, done);
            }
            done.Complete();
        }

        public override void Destroy()
        {
            if (stores.IsCreated) stores.Dispose();
            base.Destroy();
        }
    }
}
