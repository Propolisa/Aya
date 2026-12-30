// The store's named scenes (exports/store) played in Unity on its CPU (BurstStore) and its GPU (ComputeStore), each
// played once to warm up and once timed, its kept frames written to <out>/<scene>.<device>.bin and a line logged:
// --draws=<scenes> plays them with the draw prep after each step (BurstDraw, ComputeDraw), its kept frames' drawn
// vertices written to <out>/<scene>.draw.<device>.bin.
// Unity -batchmode -projectPath exports/unity -executeMethod Aya.Unity.StoreCheck.Run -- [--scenes=<a>,<b>] [--draws=<a>,<b> --draw-every=<n>,...] --devices=cpu,gpu --out=<dir> [--every=<n>,...]
using System;
using System.IO;
using System.Linq;
using Aya.Js;
using UnityEditor;
using UnityEngine;

namespace Aya.Unity
{
    public static class StoreCheck
    {
        public static void Run()
        {
            var args = Environment.GetCommandLineArgs().Select((a) => a.Split('=', 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var scenes = args.TryGetValue("--scenes", out var s) ? s.Split(',') : Array.Empty<string>();
            var every = args.TryGetValue("--every", out var e) ? e.Split(',').Select(int.Parse).ToArray() : scenes.Select((_) => 1).ToArray();
            int code = 0;
            try
            {
                for (int k = 0; k < scenes.Length; k++)
                    foreach (var device in args["--devices"].Split(','))
                    {
                        string Play() => StoreReplay.Run(scenes[k], device.StartsWith("gpu") ? new ComputeStore() { ReadBack = device == "gpu" } : new BurstStore(), every[k], Path.Combine(args["--out"], $"{Path.GetFileName(scenes[k])}.{device}.bin"), device);
                        Play();
                        Debug.Log($"STORE {{\"scene\":\"{Path.GetFileName(scenes[k])}\",\"adapter\":\"{SystemInfo.graphicsDeviceName} ({SystemInfo.graphicsDeviceType})\",{Play()[1..]}");
                    }
                var draws = args.TryGetValue("--draws", out var d) ? d.Split(',') : Array.Empty<string>();
                var drawEvery = args.TryGetValue("--draw-every", out var de) ? de.Split(',').Select(int.Parse).ToArray() : draws.Select((_) => 1).ToArray();
                for (int k = 0; k < draws.Length; k++)
                    foreach (var device in args["--devices"].Split(',').Select((v) => v.StartsWith("gpu") ? "gpu" : v).Distinct())
                    {
                        string Play()
                        {
                            NativeStore store = device == "gpu" ? new ComputeStore() { ReadBack = false } : new BurstStore();
                            NativeDraw draw = store is ComputeStore cs ? new ComputeDraw(cs) : new BurstDraw();
                            return DrawReplay.Run(draws[k], store, draw, drawEvery[k], Path.Combine(args["--out"], $"{Path.GetFileName(draws[k])}.draw.{device}.bin"), device);
                        }
                        Play();
                        Debug.Log($"DRAW {{\"scene\":\"{Path.GetFileName(draws[k])}\",\"adapter\":\"{SystemInfo.graphicsDeviceName} ({SystemInfo.graphicsDeviceType})\",{Play()[1..]}");
                    }
            }
            catch (Exception x) { Debug.Log($"STORE {{\"error\":{R.Str(Json.Stringify(new V(x.ToString()), default))}}}"); code = 1; }
            EditorApplication.Exit(code);
        }

        /** The store bench as an IL2CPP player: -executeMethod Aya.Unity.StoreCheck.Build -- --out=<exe> */
        public static void Build()
        {
            const string scene = "Assets/Aya/Store/StoreBench.unity";
            var output = Environment.GetCommandLineArgs().First((a) => a.StartsWith("--out="))["--out=".Length..];
            if (AssetDatabase.LoadAssetAtPath<SceneAsset>(scene) is null)
            {
                var made = UnityEditor.SceneManagement.EditorSceneManager.NewScene(UnityEditor.SceneManagement.NewSceneSetup.EmptyScene, UnityEditor.SceneManagement.NewSceneMode.Single);
                new GameObject("StoreBench").AddComponent<StoreBench>();
                UnityEditor.SceneManagement.EditorSceneManager.SaveScene(made, scene);
            }
            Playtest.Include(new[] { Shader.Find("Standard") });
            var standalone = UnityEditor.Build.NamedBuildTarget.Standalone;
            PlayerSettings.SetScriptingBackend(standalone, ScriptingImplementation.IL2CPP);
            PlayerSettings.runInBackground = true;
            // (a development player, as its Recorder alone gives GPU time)
            var report = BuildPipeline.BuildPlayer(new[] { scene }, output, BuildTarget.StandaloneWindows64, BuildOptions.Development);
            EditorApplication.Exit(report.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded ? 0 : 1);
        }
    }
}
