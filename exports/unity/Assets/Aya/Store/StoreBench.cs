// The store's scenes in a Unity player: each scene on each device played whole to check it (warm, then written to
// <out>), then again a step a frame as a game steps, the step sampler's Recorder giving its GPU time (frameGpuMs). Lines go to the player log; the player quits when done.
// --show=<scene>,<dir> [--frames=<n>] plays that scene a step a frame on the GPU, its sets drawn as surfaces, each frame
// saved to <dir>.
// --show-draw=<scene>,<dir>,<device> plays an app scene a recorded frame at a time, its cloth drawn from the draw prep
// written into the mesh's own vertex buffer (gpu: a compute pass, cpu: Burst), the rest of the model as recorded.
// "Aya Store.exe" -logFile <log> -- [--scenes=<a>,<b> --devices=cpu,gpu,gpu-noread --out=<dir> [--every=<n>,...]] [--show=...] [--show-draw=...]
using System;
using System.Collections;
using System.IO;
using System.Linq;
using Aya.Js;
using UnityEngine;

namespace Aya
{
    public sealed class StoreBench : MonoBehaviour
    {
        // (frames the GPU's timings take to come back)
        const int Lag = 4;

        IEnumerator Start()
        {
            var args = Environment.GetCommandLineArgs().Select((a) => a.Split('=', 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var scenes = args.TryGetValue("--scenes", out var list) ? list.Split(',') : Array.Empty<string>();
            var every = args.TryGetValue("--every", out var e) ? e.Split(',').Select(int.Parse).ToArray() : scenes.Select((_) => 1).ToArray();
            var recorder = ComputeStore.Sampler.GetRecorder();
            recorder.enabled = true;
            for (int k = 0; k < scenes.Length; k++)
                foreach (var device in args["--devices"].Split(','))
                {
                    NativeStore Make() => device.StartsWith("gpu") ? new ComputeStore() { ReadBack = device == "gpu" } : new BurstStore();
                    string line = "";
                    for (int run = 0; run < 2; run++) line = StoreReplay.Run(scenes[k], Make(), every[k], Path.Combine(args["--out"], $"{Path.GetFileName(scenes[k])}.{device}.bin"), device);
                    // (a frame's recorder holds an earlier frame's GPU time, so the frames after the last step count too)
                    var store = Make();
                    var stepper = new StoreReplay.Stepper(scenes[k], store);
                    double gpu = 0;
                    int steps = 0;
                    yield return null;
                    while (stepper.Next()) { steps++; yield return null; gpu += recorder.gpuElapsedNanoseconds / 1e6; }
                    for (int f = 0; f < Lag; f++) { yield return null; gpu += recorder.gpuElapsedNanoseconds / 1e6; }
                    store.Destroy();
                    gpu /= Math.Max(1, steps);
                    Debug.Log($"STORE {{\"scene\":\"{Path.GetFileName(scenes[k])}\",\"adapter\":\"{SystemInfo.graphicsDeviceName} ({SystemInfo.graphicsDeviceType}, player)\",\"gpuMsPerStep\":{gpu.ToString(System.Globalization.CultureInfo.InvariantCulture)},{line[1..]}");
                }
            if (args.TryGetValue("--show-draw", out var showDraw)) yield return ShowDraw(showDraw.Split(',')[0], showDraw.Split(',')[1], showDraw.Split(',')[2]);
            if (args.TryGetValue("--show", out var show)) yield return Show(show.Split(',')[0], show.Split(',')[1], args.TryGetValue("--frames", out var f) ? int.Parse(f) : int.MaxValue);
            Application.Quit();
        }

        IEnumerator Show(string scene, string dir, int frames)
        {
            var stepper = new StoreReplay.Stepper(scene, new ComputeStore());
            var mesh = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            var cloth = new GameObject("cloth", typeof(MeshFilter), typeof(MeshRenderer));
            cloth.GetComponent<MeshFilter>().sharedMesh = mesh;
            cloth.GetComponent<MeshRenderer>().sharedMaterial = new Material(Shader.Find("Standard")) { color = new Color(0.95f, 0.55f, 0.42f) };
            var light = new GameObject("sun").AddComponent<Light>();
            (light.type, light.transform.eulerAngles, light.shadows) = (LightType.Directional, new Vector3(55, -35, 0), LightShadows.Soft);
            var target = new RenderTexture(1280, 720, 24);
            var camera = new GameObject("camera").AddComponent<Camera>();
            (camera.clearFlags, camera.backgroundColor, camera.fieldOfView, camera.targetTexture) = (CameraClearFlags.SolidColor, new Color(0.13f, 0.13f, 0.15f), 40, target);
            RenderSettings.ambientLight = new Color(0.45f, 0.45f, 0.5f);
            var image = new Texture2D(target.width, target.height, TextureFormat.RGB24, false);
            for (int frame = 0; frame < frames && stepper.Next(); frame++)
            {
                var bounds = Surface(mesh, stepper.Positions());
                if (frame == 0)
                {
                    float size = Mathf.Max(bounds.size.magnitude, 0.3f);
                    camera.transform.position = bounds.center + new Vector3(0.5f, 0.9f, 1.3f) * size;
                    camera.transform.LookAt(bounds.center - new Vector3(0, 0.25f * size, 0));
                }
                camera.Render();
                RenderTexture.active = target;
                image.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                File.WriteAllBytes(Path.Combine(dir, $"{frame:D4}.png"), image.EncodeToPNG());
                yield return null;
            }
        }

        IEnumerator ShowDraw(string scene, string dir, string device)
        {
            NativeStore store = device == "gpu" ? new ComputeStore() { ReadBack = false } : new BurstStore();
            NativeDraw draw = store is ComputeStore cs ? new ComputeDraw(cs, true) : new BurstDraw(true);
            var stepper = new StoreReplay.Stepper(scene, store);
            var body = new RecordedBody(scene);
            int steps = 0;
            while (steps < body.Steps[0] - 1 && stepper.Next()) steps++;
            draw.Load(store, scene);
            var mesh = draw is ComputeDraw c ? c.Mesh : ((BurstDraw)draw).Mesh;
            var cloth = new GameObject("cloth", typeof(MeshFilter), typeof(MeshRenderer));
            cloth.GetComponent<MeshFilter>().sharedMesh = mesh;
            cloth.GetComponent<MeshRenderer>().sharedMaterials = draw.Meshes.Select((name) => new Material(Shader.Find("Standard")) { color = ColourOf(name) }).ToArray();
            var parts = body.Names.Select((name) =>
            {
                var o = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
                o.GetComponent<MeshRenderer>().sharedMaterial = new Material(Shader.Find("Standard")) { color = ColourOf(name) };
                var m = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                o.GetComponent<MeshFilter>().sharedMesh = m;
                return m;
            }).ToArray();
            var light = new GameObject("sun").AddComponent<Light>();
            (light.type, light.transform.eulerAngles, light.shadows) = (LightType.Directional, new Vector3(50, 200, 0), LightShadows.Soft);
            var target = new RenderTexture(2560, 1440, 24) { antiAliasing = 4 };
            var camera = new GameObject("camera").AddComponent<Camera>();
            (camera.clearFlags, camera.backgroundColor, camera.fieldOfView, camera.targetTexture) = (CameraClearFlags.SolidColor, new Color(0.13f, 0.13f, 0.15f), body.Fov * Mathf.Rad2Deg, target);
            foreach (var view in body.Views) Directory.CreateDirectory(Path.Combine(dir, view));
            RenderSettings.ambientLight = new Color(0.45f, 0.45f, 0.5f);
            var image = new Texture2D(target.width, target.height, TextureFormat.RGB24, false);
            var drawRecorder = ComputeStore.ThenSampler.GetRecorder();
            var stepRecorder = ComputeStore.Sampler.GetRecorder();
            drawRecorder.enabled = stepRecorder.enabled = true;
            double drawGpu = 0, stepGpu = 0, hostMs = 0;
            var watch = new System.Diagnostics.Stopwatch();
            for (int f = 0; f < body.Steps.Length; f++)
            {
                watch.Restart();
                while (steps < body.Steps[f] && stepper.Next()) { steps++; draw.Run(1.0 / 60); }
                hostMs += watch.Elapsed.TotalMilliseconds;
                var (at, normals) = body.At(f);
                var origin = stepper.OriginOf(draw.Owner);
                cloth.transform.position = new Vector3((float)origin[0], (float)origin[1], (float)origin[2]);
                for (int k = 0; k < parts.Length; k++)
                {
                    Vector3[] Vectors(float[] a) => Enumerable.Range(0, a.Length / 3).Select((i) => new Vector3(a[3 * i], a[3 * i + 1], a[3 * i + 2])).ToArray();
                    parts[k].Clear();
                    parts[k].vertices = Vectors(at[k]);
                    parts[k].normals = Vectors(normals[k]);
                    parts[k].SetTriangles(body.Indices[k], 0);
                }
                for (int v = 0; v < body.Views.Length; v++)
                {
                    var (eye, chest) = body.Camera(f, v);
                    camera.transform.position = new Vector3(eye[0], eye[1], eye[2]);
                    camera.transform.LookAt(new Vector3(chest[0], chest[1], chest[2]));
                    camera.Render();
                    RenderTexture.active = target;
                    image.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0);
                    File.WriteAllBytes(Path.Combine(dir, body.Views[v], $"{f:D4}.png"), image.EncodeToPNG());
                }
                yield return null;
                drawGpu += drawRecorder.gpuElapsedNanoseconds / 1e6;
                stepGpu += stepRecorder.gpuElapsedNanoseconds / 1e6;
            }
            string N(double v) => v.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
            int frames = body.Steps.Length;
            Debug.Log($"SHOWDRAW {{\"scene\":\"{Path.GetFileName(scene)}\",\"device\":\"{device}\",\"adapter\":\"{SystemInfo.graphicsDeviceName} ({SystemInfo.graphicsDeviceType}, player)\",\"frames\":{frames},\"steps\":{steps - body.Steps[0] + 1},\"vertices\":{draw.Vertices},\"stepGpuMsPerFrame\":{N(stepGpu / frames)},\"drawGpuMsPerFrame\":{N(drawGpu / frames)},\"hostMsPerFrame\":{N(hostMs / frames)}}}");
            draw.Destroy();
            store.Destroy();
        }

        // (the cloth's own mesh in the cloth's colour, so where the two meet shows)
        static Color ColourOf(string mesh) => mesh.Contains("Cloth") ? new Color(0.3f, 0.45f, 0.75f) : mesh.Contains("Hair") ? new Color(0.25f, 0.17f, 0.12f) : mesh.Contains("Sneakers") || mesh.Contains("Socks") ? new Color(0.85f, 0.85f, 0.85f) : new Color(0.78f, 0.62f, 0.52f);

        // each set a two-sided surface over its square grid of points
        static Bounds Surface(Mesh mesh, float[][] sets)
        {
            var vertices = new System.Collections.Generic.List<Vector3>();
            var triangles = new System.Collections.Generic.List<int>();
            foreach (var p in sets)
            {
                // (the back its own vertices, so the sides' normals stay apart)
                int n = p.Length / 3, side = Mathf.RoundToInt(Mathf.Sqrt(n)), at = vertices.Count;
                if (side * side != n) continue;
                for (int back = 0; back < 2; back++)
                    for (int i = 0; i < n; i++) vertices.Add(new Vector3(p[3 * i], p[3 * i + 1], p[3 * i + 2]));
                for (int y = 0; y + 1 < side; y++)
                    for (int x = 0; x + 1 < side; x++)
                    {
                        int a = at + y * side + x, c = a + side, b = a + n, d = c + n;
                        triangles.AddRange(new[] { a, a + 1, c, a + 1, c + 1, c, b, d, b + 1, b + 1, d, d + 1 });
                    }
            }
            mesh.Clear();
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh.bounds;
        }
    }
}
