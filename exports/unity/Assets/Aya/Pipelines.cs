// The pipelines Aya's Characters draw with, made while the first waits hidden, so none is made in a frame after it shows.
// The graphics states a development player traced (--trace-states=<file>: every state drawn until it quits, added to the
// file's; exports/unity/states.mjs), kept as Store/Resources/AyaStates/<graphics API>.bytes, are warmed on worker
// threads; those drawn that were not are counted (Missed). The cloth's compute kernels are dispatched once as their
// store is made (ComputeStore.Warm).
#nullable enable
using System;
using System.IO;
using System.Linq;
using Unity.Jobs;
using UnityEngine;
using UnityEngine.Rendering;

namespace Aya
{
    public static class Pipelines
    {
        static GraphicsStateCollection? warmed;
        static JobHandle warming;
        static bool started;

        /** Whether the traced states are made, their warm-up started on the first call. */
        public static bool Ready()
        {
            if (!started) Start();
            return warming.IsCompleted;
        }

        /** The graphics states drawn since the warm-up that it did not make. */
        public static int Missed => warmed?.cacheMissCollection?.totalGraphicsStateCount ?? 0;

        /** The shader passes of the states Missed, by name. */
        public static string Misses()
        {
            if (warmed?.cacheMissCollection is not { } missed) return "";
            var variants = new System.Collections.Generic.List<GraphicsStateCollection.ShaderVariant>();
            missed.GetVariants(variants);
            return string.Join(", ", variants.Where((v) => missed.GetGraphicsStateCountForVariant(v.shader, v.passId, v.keywords) > 0)
                .Select((v) => $"{v.shader?.name} pass {v.passId.PassIndex} [{string.Join(" ", v.keywords.Select((k) => k.name))}]"));
        }

        static void Start()
        {
            started = true;
            if (Environment.GetCommandLineArgs().FirstOrDefault((a) => a.StartsWith("--trace-states="))?["--trace-states=".Length..] is { } file) Trace(file);
            var api = SystemInfo.graphicsDeviceType;
            if (Resources.Load<TextAsset>($"AyaStates/{api}") is not { } kept) return;
            var path = Path.Combine(Application.temporaryCachePath, $"aya-{api}.graphicsstate");
            File.WriteAllBytes(path, kept.bytes);
            warmed = new GraphicsStateCollection();
            if (warmed.LoadFromFile(path)) warming = warmed.WarmUp(default, true);
        }

        static void Trace(string file)
        {
            var traced = new GraphicsStateCollection();
            traced.BeginTrace();
            Application.quitting += () =>
            {
                traced.EndTrace();
                Debug.Log($"AYA traced {traced.variantCount} shader variants, {traced.totalGraphicsStateCount} graphics states");
                var all = new GraphicsStateCollection();
                if (File.Exists(file) && all.LoadFromFile(file)) all.Append(traced);
                else all = traced;
                all.SaveToFile(file);
            };
        }
    }
}
