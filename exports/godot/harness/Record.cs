// A scenario recorded in Godot for a picture beside the other engines' (exports/showcase): the level's GLB laid as the
// World reads it (Level.Gltf) in its look, the model posed by the runtime's player (drive, exports/runtime/play.js) from
// its follow camera, each frame saved as <out>/<frame>.png and its digest (equivalence/scenario.js) in <out>/digests.json.
// Run with a fixed frame rate, one physics step a frame:
// godot --path exports/godot --fixed-fps 30 --resolution WxH --position -32000,-32000 res://harness/record.tscn --
// --glb=<level.glb> --model=<model.glb> [--rig=<rig.json>] --package=<package folder> --scenario=<name> --out=<folder>
using System;
using System.Linq;
using Aya.Js;
using Godot;

namespace Aya.Harness
{
    public partial class Record : Node3D
    {
        // (physics frames the laid level settles for before the first is played)
        const int Settle = 2;
        readonly Camera3D camera = new() { Current = true, Near = 0.05f, Far = 1000 };
        V aya, player, world;
        V[] intents = [];
        double dt;
        GodotPose? pose;
        Skeleton3D skeleton = null!;
        int[] wrists = [];
        double off;
        string output = "";
        readonly JsArray digests = new();
        V character;
        int frame = -Settle;

        public override void _Ready()
        {
            // (one physics step a drawn frame)
            Engine.PhysicsTicksPerSecond = Engine.MaxFps = 30;
            Engine.MaxPhysicsStepsPerFrame = 1;
            var args = OS.GetCmdlineUserArgs().Select((a) => a.Split('=', 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            output = args["--out"];
            var glb = args["--glb"];
            Look.Apply(Level.Gltf(this, glb), glb);
            var model = Model(args["--model"]);
            AddChild(camera);
            aya = Gen.M_exports_codegen_entry.Exports();
            character = R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", new Uri(System.IO.Path.GetFullPath(args["--package"]) + System.IO.Path.DirectorySeparatorChar).AbsoluteUri));
            R.Invoke(character, "prepare");
            var options = args.TryGetValue("--rig", out var rig) ? Js.Json.Parse($"{{\"rig\":{System.IO.File.ReadAllText(rig)}}}") : Js.Json.Parse("{}");
            player = R.Call(R.Get(aya, "createPlayer"), default(V), character, options);
            world = R.Call(R.Get(aya, "canonicalWorld"), default(V), WorldValue.Of(new GodotWorld(GetWorld3D().DirectSpaceState, scene: this)));
            var skeleton = model.FindChildren("*", nameof(Skeleton3D), owned: false).OfType<Skeleton3D>().First();
            pose = new GodotPose(skeleton, R.Iter(R.Get(player, "names")).Select((n) => R.Str(n)).ToArray(), R.Str(R.Get(player, "hips")), R.Iter(R.Get(player, "placed")).Select((n) => R.Str(n)).ToArray(), Doubles(R.Get(player, "places")).Select((v) => (float)v).ToArray());
            this.skeleton = skeleton;
            wrists = new[] { "Hips", "LeftWrist", "RightWrist" }.Select((part) => R.Str(R.Invoke(player, "bone", part))).Select((n) => skeleton.FindBone(n) is var at and >= 0 ? at : skeleton.FindBone(n.Replace(':', '_'))).ToArray();
            var scenario = R.Get(R.Get(aya, "SCENARIOS"), args["--scenario"]);
            dt = R.Get(scenario, "dt").IsUndefined ? 1 / 30.0 : R.Num(R.Get(scenario, "dt"));
            intents = R.Iter(R.Call(R.Get(aya, "intentsOf"), default(V), scenario)).ToArray();
            R.Call(R.Get(aya, "begin"), default(V), character, world, scenario);
        }

        // a GLB from anywhere, drawn as the glTF importer makes its scene
        Node3D Model(string path)
        {
            var state = new GltfState();
            if (new GltfDocument().AppendFromFile(path, state) is var error && error != Error.Ok) throw new System.IO.IOException($"{path}: {error}");
            var scene = (Node3D)new GltfDocument().GenerateScene(state);
            foreach (var imported in scene.FindChildren("*", nameof(ImporterMeshInstance3D), owned: false)) Level.Drawn(imported);
            AddChild(scene);
            return scene;
        }

        // the next frame played: the Character driven by its intent, its pose and the view set to be drawn
        public override void _PhysicsProcess(double delta)
        {
            if (++frame < 0 || frame >= intents.Length) return;
            var step = R.Invoke(player, "drive", dt, intents[frame], world);
            digests.Push(R.Call(R.Get(aya, "digestOf"), default(V), character, R.Get(step, "frame")));
            pose!.Write(Doubles(R.Get(step, "local")), Vec3.From(Doubles(R.Get(step, "hips"))));
            off = Math.Max(off, R.Num(R.Call(R.Get(aya, "wristsOff"), default(V), step, List(wrists.Select((bone) => skeleton.GlobalTransform * skeleton.GetBoneGlobalPose(bone).Origin).Select((at) => List(new V[] { at.X, at.Y, at.Z }))))));
            GodotCamera.Place(camera, Vec3.From(Doubles(R.Get(step, "eye"))), Vec3.From(Doubles(R.Get(step, "target"))), R.Num(R.Get(step, "fov")));
        }

        // (the frame drawn last is the one played in the step before this)
        public override void _Process(double delta)
        {
            if (frame < 1) return;
            GetViewport().GetTexture().GetImage().SavePng(System.IO.Path.Combine(output, $"{frame - 1:D4}.png"));
            if (frame < intents.Length) return;
            var run = new JsObject();
            run.Define("frames", digests);
            run.Define("wrists", off);
            System.IO.File.WriteAllText(System.IO.Path.Combine(output, "digests.json"), R.Str(Js.Json.Stringify(run, default)));
            GetTree().Quit();
        }

        static V List(System.Collections.Generic.IEnumerable<V> items) { var list = new JsArray(); foreach (var item in items) list.Push(item); return list; }
        static double[] Doubles(V list) => R.Iter(list).Select(R.Num).ToArray();
    }
}
