// The store's named scenes (exports/store) played in Godot on its CPU (CpuStore, .NET) and its GPU (RdStore, a step a
// frame as a game steps, positions read back in lockstep as Node's replay reads them), each played once to warm up and
// once timed, its kept frames written to <out>/<scene>.<device>.bin and a line printed.
// --show=<scene>,<dir> plays that scene a step a frame on the GPU, its sets drawn as surfaces, each frame saved to <dir>.
// --draws=<scenes> plays them with the draw prep after each step (CpuDraw, RdDraw), its kept frames' drawn vertices
// written to <out>/<scene>.draw.<device>.bin. --show-draw=<scene>,<dir> plays an app scene on the renderer's device, its
// cloth drawn from the draw prep's texture with no copy and the rest of the model as recorded, each frame saved to <dir>.
// godot --path exports/godot --position 6000,6000 res://harness/store.tscn -- --scenes=<dir>/<a>,<dir>/<b> --devices=cpu,gpu --out=<dir> [--every=<n>,...] [--draws=<scenes>] [--show=<scene>,<dir> [--frames=<n>]] [--show-draw=<scene>,<dir>]
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Aya.Js;
using Godot;

namespace Aya.Harness
{
    public partial class Store : Node3D
    {
        // (quitting on a throw too, so a failed run ends at once)
        public override async void _Ready()
        {
            try { await Run(); }
            catch (Exception e) { GD.PrintErr($"Exception: {e}"); }
            GetTree().Quit();
        }

        async Task Run()
        {
            // (a step a frame, as fast as frames go)
            DisplayServer.WindowSetVsyncMode(DisplayServer.VSyncMode.Disabled);
            var args = OS.GetCmdlineUserArgs().Select((a) => a.Split('=', 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var gpu = RenderingServer.GetRenderingDevice() is not null;
            NativeStore Make(string device) => device.StartsWith("gpu") ? new RdStore { ReadBack = device == "gpu", Lockstep = true } : new CpuStore();
            if (args.TryGetValue("--scenes", out var list))
            {
                var scenes = list.Split(',');
                var every = args.TryGetValue("--every", out var e) ? e.Split(',').Select(int.Parse).ToArray() : scenes.Select((_) => 1).ToArray();
                for (int k = 0; k < scenes.Length; k++)
                    foreach (var device in args["--devices"].Split(','))
                    {
                        if (device.StartsWith("gpu") && !gpu) { GD.Print("STORE {\"error\":\"no RenderingDevice here\"}"); continue; }
                        async Task<string> Play()
                        {
                            var store = Make(device);
                            var playing = new StoreReplay.Playing(scenes[k], store, every[k]);
                            while (playing.Next()) if (store is RdStore) await Frame();
                            await Timed(store);
                            return playing.Finish(Path.Combine(args["--out"], $"{Path.GetFileName(scenes[k])}.{device}.bin"), device);
                        }
                        await Play();
                        GD.Print($"STORE {{\"scene\":\"{Path.GetFileName(scenes[k])}\",\"adapter\":\"{RenderingServer.GetVideoAdapterName()}\",{(await Play())[1..]}");
                    }
            }
            if (args.TryGetValue("--draws", out var draws))
            {
                var scenes = draws.Split(',');
                var every = args.TryGetValue("--every", out var e) ? e.Split(',').Select(int.Parse).ToArray() : scenes.Select((_) => 1).ToArray();
                for (int k = 0; k < scenes.Length; k++)
                    foreach (var device in args["--devices"].Split(',').Select((d) => d.StartsWith("gpu") ? "gpu" : d).Distinct())
                    {
                        if (device == "gpu" && !gpu) continue;
                        async Task<string> Play()
                        {
                            var store = device == "gpu" ? new RdStore { ReadBack = false } : (NativeStore)new CpuStore();
                            NativeDraw draw = store is RdStore rds ? new RdDraw(rds) : new CpuDraw();
                            var playing = new DrawReplay.Playing(scenes[k], store, draw, every[k]);
                            while (playing.Next()) if (store is RdStore) await Frame();
                            await Timed(store);
                            var line = playing.Finish(Path.Combine(args["--out"], $"{Path.GetFileName(scenes[k])}.draw.{device}.bin"), device);
                            return store is RdStore r ? $"{line[..^1]},\"stepGpuMs\":{N(r.GpuMs / Math.Max(1, r.Timings))},\"drawGpuMs\":{N(r.ThenMs / Math.Max(1, r.ThenTimings))}}}" : line;
                        }
                        await Play();
                        GD.Print($"DRAW {{\"scene\":\"{Path.GetFileName(scenes[k])}\",\"adapter\":\"{RenderingServer.GetVideoAdapterName()}\",{(await Play())[1..]}");
                    }
            }
            if (args.TryGetValue("--show-draw", out var showDraw)) await ShowDraw(showDraw.Split(',')[0], showDraw.Split(',')[1], args.TryGetValue("--frames", out var shown) ? int.Parse(shown) : int.MaxValue);
            if (args.TryGetValue("--show", out var show))
            {
                var (scene, dir) = (show.Split(',')[0], show.Split(',')[1]);
                int frames = args.TryGetValue("--frames", out var f) ? int.Parse(f) : int.MaxValue;
                var stepper = new StoreReplay.Stepper(scene, Make(gpu ? "gpu" : "cpu"));
                Stage();
                for (int frame = 0; frame < frames && stepper.Next(); frame++)
                {
                    Draw(stepper.Positions(), frame == 0);
                    await ToSignal(RenderingServer.Singleton, RenderingServer.SignalName.FramePostDraw);
                    GetViewport().GetTexture().GetImage().SavePng(Path.Combine(dir, $"{frame:D4}.png"));
                }
            }
        }

        // an app scene a recorded frame at a time: its steps made on the renderer's device, the cloth drawn by draw.gdshader,
        // each of its views a viewport of its own saved to <dir>/<view>
        async Task ShowDraw(string scene, string dir, int most)
        {
            var store = new RdStore();
            var draw = new RdDraw(store);
            var stepper = new StoreReplay.Stepper(scene, store);
            var body = new RecordedBody(scene);
            int steps = 0;
            while (steps < body.Steps[0] - 1 && stepper.Next()) steps++;
            draw.Load(store, scene);
            Stage();
            // (no shadows: a lining lying on its cloth shades it in patches)
            foreach (var light in GetChildren().OfType<DirectionalLight3D>()) light.ShadowEnabled = false;
            // (a surface for each part, in its mesh's colour, every one reading the same drawn vertices)
            var mesh = new ArrayMesh { CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)) };
            var drawn = new Texture2Drd { TextureRdRid = draw.Texture };
            for (int k = 0, at = 0; k < draw.Meshes.Length; at += draw.Triangles[k++])
            {
                var arrays = new Godot.Collections.Array();
                arrays.Resize((int)Mesh.ArrayType.Max);
                arrays[(int)Mesh.ArrayType.Vertex] = new Vector3[draw.Vertices];
                arrays[(int)Mesh.ArrayType.Index] = draw.Indices[at..(at + draw.Triangles[k])];
                mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
                var material = new ShaderMaterial { Shader = GD.Load<Shader>("res://addons/aya/store/draw.gdshader") };
                material.SetShaderParameter("crossing", GodotCamera.Crossing);
                material.SetShaderParameter("drawn", drawn);
                material.SetShaderParameter("albedo", ColourOf(draw.Meshes[k]));
                mesh.SurfaceSetMaterial(k, material);
            }
            cloth.MaterialOverride = null;
            cloth.Mesh = mesh;
            var parts = body.Names.Select((name) => new MeshInstance3D { MaterialOverride = new StandardMaterial3D { AlbedoColor = ColourOf(name), Roughness = 0.75f } }).ToArray();
            foreach (var m in parts) AddChild(m);
            var views = body.Views.Select((name) =>
            {
                var port = new SubViewport { Size = new Vector2I(2560, 1440), RenderTargetUpdateMode = SubViewport.UpdateMode.Always, Msaa3D = Viewport.Msaa.Msaa4X };
                port.AddChild(new Camera3D { Current = true });
                AddChild(port);
                Directory.CreateDirectory(Path.Combine(dir, name));
                return port;
            }).ToArray();
            var watch = new System.Diagnostics.Stopwatch();
            double hostMs = 0;
            int frames = Math.Min(most, body.Steps.Length), timed = 0;
            for (int f = 0; f < frames; f++)
            {
                watch.Restart();
                while (steps < body.Steps[f] && stepper.Next()) { steps++; timed++; }
                hostMs += watch.Elapsed.TotalMilliseconds;
                var (at, normals) = body.At(f);
                var origin = stepper.OriginOf(draw.Owner);
                cloth.Position = GodotCamera.Crossed(new Vec3(origin[0], origin[1], origin[2]));
                for (int k = 0; k < parts.Length; k++) parts[k].Mesh = Surface(at[k], normals[k], body.Indices[k]);
                for (int v = 0; v < views.Length; v++)
                {
                    var (eye, target) = body.Camera(f, v);
                    GodotCamera.Place(views[v].GetChild<Camera3D>(0), new Vec3(eye[0], eye[1], eye[2]), new Vec3(target[0], target[1], target[2]), body.Fov);
                }
                await ToSignal(RenderingServer.Singleton, RenderingServer.SignalName.FramePostDraw);
                for (int v = 0; v < views.Length; v++) views[v].GetTexture().GetImage().SavePng(Path.Combine(dir, body.Views[v], $"{f:D4}.png"));
            }
            GD.Print($"SHOWDRAW {{\"scene\":\"{Path.GetFileName(scene)}\",\"adapter\":\"{RenderingServer.GetVideoAdapterName()}\",\"frames\":{frames},\"steps\":{timed},\"vertices\":{draw.Vertices},\"hostMsPerFrame\":{N(hostMs / frames)}}}");
            draw.Destroy();
            store.Destroy();
        }

        // a step a frame, as a game steps
        async Task Frame() => await ToSignal(RenderingServer.Singleton, RenderingServer.SignalName.FramePostDraw);

        // the last steps' GPU times, back a frame or two after them
        async Task Timed(NativeStore store)
        {
            if (store is not RdStore gpu) return;
            for (int f = 0; f < 4; f++) { await Frame(); gpu.Timed(); }
        }

        // (the cloth's own mesh in the cloth's colour, so where the two meet shows)
        static Color ColourOf(string mesh) => mesh.Contains("Cloth") ? new Color(0.3f, 0.45f, 0.75f) : mesh.Contains("Hair") ? new Color(0.25f, 0.17f, 0.12f) : mesh.Contains("Sneakers") || mesh.Contains("Socks") ? new Color(0.85f, 0.85f, 0.85f) : new Color(0.78f, 0.62f, 0.52f);

        static string N(double v) => v.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);

        // a mesh of positions and normals in Aya's world, as the app skinned them, crossed into Godot's
        static ArrayMesh Surface(float[] p, float[] n, int[] indices)
        {
            Vector3[] Vectors(float[] a) => Enumerable.Range(0, a.Length / 3).Select((i) => GodotCamera.Crossed(new Vec3(a[3 * i], a[3 * i + 1], a[3 * i + 2]))).ToArray();
            var arrays = new Godot.Collections.Array();
            arrays.Resize((int)Mesh.ArrayType.Max);
            arrays[(int)Mesh.ArrayType.Vertex] = Vectors(p);
            arrays[(int)Mesh.ArrayType.Normal] = Vectors(n);
            arrays[(int)Mesh.ArrayType.Index] = indices;
            var mesh = new ArrayMesh();
            mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
            return mesh;
        }

        readonly MeshInstance3D cloth = new() { MaterialOverride = new StandardMaterial3D { AlbedoColor = new Color(0.95f, 0.55f, 0.42f), CullMode = BaseMaterial3D.CullModeEnum.Disabled, Roughness = 0.8f } };
        readonly Camera3D camera = new() { Current = true, Fov = 40 };

        void Stage()
        {
            AddChild(cloth);
            AddChild(camera);
            AddChild(new DirectionalLight3D { RotationDegrees = new Vector3(-55, 35, 0), ShadowEnabled = true });
            AddChild(new WorldEnvironment { Environment = new Godot.Environment { BackgroundMode = Godot.Environment.BGMode.Color, BackgroundColor = new Color(0.13f, 0.13f, 0.15f), AmbientLightSource = Godot.Environment.AmbientSource.Color, AmbientLightColor = new Color(0.45f, 0.45f, 0.5f) } });
        }

        // each set a surface over its square grid of points, the camera framing the first frame
        void Draw(float[][] sets, bool frame)
        {
            var st = new SurfaceTool();
            st.Begin(Mesh.PrimitiveType.Triangles);
            var bounds = new Aabb();
            foreach (var p in sets)
            {
                int n = p.Length / 3, side = (int)Math.Round(Math.Sqrt(n));
                Vector3 At(int i) => new(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
                bounds = bounds.Size == Vector3.Zero ? new Aabb(At(0), Vector3.Zero) : bounds;
                for (int i = 0; i < n; i++) bounds = bounds.Expand(At(i));
                if (side * side != n) continue;
                for (int y = 0; y + 1 < side; y++)
                    for (int x = 0; x + 1 < side; x++)
                        foreach (int i in new[] { y * side + x, y * side + x + 1, (y + 1) * side + x, y * side + x + 1, (y + 1) * side + x + 1, (y + 1) * side + x }) st.AddVertex(At(i));
            }
            st.GenerateNormals();
            cloth.Mesh = st.Commit();
            if (!frame) return;
            float size = Math.Max(bounds.Size.Length(), 0.3f);
            camera.Position = bounds.GetCenter() + new Vector3(0.5f * size, 0.9f * size, 1.3f * size);
            camera.LookAt(bounds.GetCenter() - new Vector3(0, 0.25f * size, 0));
        }
    }
}
