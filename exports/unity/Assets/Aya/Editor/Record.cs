// A scenario recorded in Unity for a picture beside the other engines' (exports/showcase): the level's GLB laid as the
// World reads it (Level.Gltf) in its look, the model posed by the game API's Player (Drive) from
// its follow camera, each frame saved as <out>/<frame>.png and its digest (equivalence/scenario.js) in <out>/digests.json.
// The runtime steps the scene itself, in the editor with no play mode: exports/unity/record.mjs runs
// Unity -batchmode -projectPath exports/unity -executeMethod Aya.Unity.Record.Run -- --glb=<level.glb> --model=<model.glb>
// [--rig=<rig.json>] --package=<package folder> --scenario=<name> --out=<folder> --size=<width>x<height>
#nullable enable
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Aya.Api;
using Aya.Js;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Aya.Unity
{
    public static class Record
    {
        public static void Run() => Play().ContinueWith((t) =>
        {
            if (t.Exception is not null) Debug.LogException(t.Exception);
            EditorApplication.Exit(t.Exception is null ? 0 : 1);
        }, TaskScheduler.FromCurrentSynchronizationContext());

        static async Task Play()
        {
            var args = Environment.GetCommandLineArgs().Select((a) => a.Split(new[] { '=' }, 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var (glb, output) = (args["--glb"], args["--out"]);
            var size = args["--size"].Split('x').Select(int.Parse).ToArray();
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var scene = new GameObject("Showcase").transform;
            Look.Apply(await Level.Gltf(glb, scene), glb);
            var (model, _, _) = await Level.Load(args["--model"], scene);
            var skins = model.GetComponentsInChildren<SkinnedMeshRenderer>().Select(Baked).ToArray();

            var aya = Runtime.Module;
            var character = Character.Load(new Uri(Path.GetFullPath(args["--package"]) + Path.DirectorySeparatorChar).AbsoluteUri);
            character.Prepare();
            var player = new Player(character, args.TryGetValue("--rig", out var rig) ? File.ReadAllText(rig) : null);
            var scenery = new UnityWorld(scene);
            var world = World.Of(scenery);
            var pose = new UnityPose(model.transform, player.Names.ToArray(), player.Hips, player.Placed.ToArray(), player.Places);
            var scenario = R.Get(R.Get(aya, "SCENARIOS"), args["--scenario"]);
            var dt = R.Get(scenario, "dt").IsUndefined ? 1 / 30.0 : R.Num(R.Get(scenario, "dt"));
            var intents = R.Iter(R.Call(R.Get(aya, "intentsOf"), default(V), scenario)).Select((i) => new Intent((JsObject)i.O)).ToArray();
            R.Call(R.Get(aya, "begin"), default(V), character.Raw, world.Raw, scenario);

            var target = new RenderTexture(size[0], size[1], 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            var camera = new GameObject("Camera").AddComponent<Camera>();
            (camera.nearClipPlane, camera.farClipPlane, camera.clearFlags, camera.backgroundColor, camera.targetTexture) = (0.05f, 1000, CameraClearFlags.SolidColor, Look.Background(glb), target);
            var picture = new Texture2D(size[0], size[1], TextureFormat.RGB24, false);
            var digests = new JsArray();
            var wrists = new[] { "Hips", "LeftWrist", "RightWrist" }.Select((part) => model.GetComponentsInChildren<Transform>(true).First((t) => t.name == player.Bone(part))).ToArray();
            var off = 0.0;
            for (var frame = 0; frame < intents.Length; frame++)
            {
                scenery.Stepped();
                var played = player.Drive(dt, intents[frame], world);
                digests.Push(R.Call(R.Get(aya, "digestOf"), default(V), character.Raw, played.Frame.Raw));
                pose.Write(played.Local, played.Hips);
                off = Math.Max(off, R.Num(R.Call(R.Get(aya, "wristsOff"), default(V), played.Raw, List(wrists.Select((t) => List(new V[] { t.position.x, t.position.y, t.position.z }))))));
                foreach (var bake in skins) bake();
                UnityCamera.Place(camera, played.Eye, played.Target, played.Fov);
                camera.Render();
                RenderTexture.active = target;
                picture.ReadPixels(new Rect(0, 0, size[0], size[1]), 0, 0);
                RenderTexture.active = null;
                File.WriteAllBytes(Path.Combine(output, $"{frame:D4}.png"), picture.EncodeToPNG());
            }
            var run = new JsObject();
            run.Define("frames", digests);
            run.Define("wrists", off);
            File.WriteAllText(Path.Combine(output, "digests.json"), R.Str(Js.Json.Stringify(run, default)));
        }

        static V List(System.Collections.Generic.IEnumerable<V> items) { var list = new JsArray(); foreach (var item in items) list.Push(item); return list; }

        // A skinned mesh drawn from a copy baked each frame (unscaled, as BakeMesh gives it): Unity skins in its player loop,
        // which the editor does not run between renders here
        static Action Baked(SkinnedMeshRenderer skin)
        {
            var drawn = new GameObject(skin.name + " baked");
            var mesh = new Mesh();
            drawn.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = drawn.AddComponent<MeshRenderer>();
            (renderer.sharedMaterials, renderer.shadowCastingMode) = (skin.sharedMaterials, skin.shadowCastingMode);
            skin.forceRenderingOff = true;
            return () =>
            {
                skin.BakeMesh(mesh);
                drawn.transform.SetPositionAndRotation(skin.transform.position, skin.transform.rotation);
            };
        }
    }
}
