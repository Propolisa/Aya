// Hello in Godot: the packaged Character (demo/package) played on a small park with the keyboard and mouse or a pad,
// the follow camera behind it. The runtime is generated from Aya's (exports/codegen); this scene only hands it Godot's
// devices and World and draws what it answers. Run with -- --autoplay to play a scripted walk, turn, jump and jab, and
// -- --level=town (park, studio) to play on an exported level (node exports/scenes/scenes.mjs writes them). The Controls
// action (F1, View, src/input/controls-of.js) shows the controls overlay, paused. -- --controls opens it as F1 does (-- --pad: as
// the pad in hand shows it), and -- --picture=<file.png> saves a frame at 3 s and quits.
using System;
using System.Collections.Generic;
using System.Linq;
using Aya.Js;
using Godot;
using Json = Aya.Js.Json;
using Key = Godot.Key;

namespace Aya.Demo
{
    public partial class Demo : Node3D
    {
        // (rad a pixel of mouse drag turns the view)
        const double Drag = 1 / 1000.0;
        V aya, player, world;
        PressLog? keys, pads;
        GodotPose? pose;
        Camera3D camera = new() { Current = true };
        readonly ControlsOverlay overlay = new();
        bool dragging, autoplay;
        double clock;
        string hand = "keyboard", hinted = "";
        // (-- --controls-data=<file.json>: another project's overlay data, { data, controls by device }, as
        // scripts/controls-data.mjs writes it, shown in place of the package's)
        V? shownData;

        public override void _Ready()
        {
            var level = OS.GetCmdlineUserArgs().FirstOrDefault((a) => a.StartsWith("--level="))?["--level=".Length..];
            if (level is null) BuildPark();
            else
            {
                var glb = ProjectSettings.GlobalizePath($"res://../scenes/{level}.glb");
                Look.Apply(Level.Gltf(this, glb), glb);
            }
            AddChild(camera);
            var model = GD.Load<PackedScene>("res://demo/models/character.glb").Instantiate<Node3D>();
            AddChild(model);
            aya = Gen.M_exports_codegen_entry.Exports();
            var package = new Uri(ProjectSettings.GlobalizePath("res://demo/package/")).AbsoluteUri;
            var character = R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", package));
            // (its move data made on loading, not in its first frames)
            R.Invoke(character, "prepare");
            player = R.Call(R.Get(aya, "createPlayer"), default(V), character, Options());
            var space = GetWorld3D().DirectSpaceState;
            world = R.Call(R.Get(aya, "canonicalWorld"), default(V), WorldValue.Of(new GodotWorld(space, scene: this)));
            keys = new PressLog(R.Call(R.Get(aya, "pressLog"), default(V)));
            pads = new PressLog(R.Call(R.Get(aya, "pressLog"), default(V)));
            var skeleton = model.FindChildren("*", nameof(Skeleton3D)).OfType<Skeleton3D>().First();
            pose = new GodotPose(skeleton, R.Iter(R.Get(player, "names")).Select((n) => R.Str(n)).ToArray(), R.Str(R.Get(player, "hips")));
            autoplay = OS.GetCmdlineUserArgs().Contains("--autoplay");
            AddChild(overlay);
            var file = OS.GetCmdlineUserArgs().FirstOrDefault((a) => a.StartsWith("--controls-data="))?["--controls-data=".Length..];
            if (file is not null)
            {
                shownData = Json.Parse(System.IO.File.ReadAllText(file));
                DevicePicture.Prompts = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(file)!, "prompts");
            }
            var pad = OS.GetCmdlineUserArgs().Contains("--pad");
            if (OS.GetCmdlineUserArgs().Contains("--controls")) GetTree().CreateTimer(1).Timeout += () =>
            {
                if (pad)
                {
                    hand = "gamepad";
                    Show();
                }
                else
                {
                    Input.ParseInputEvent(Press(Key.F1, true));
                    Input.ParseInputEvent(Press(Key.F1, false));
                }
            };
            var picture = OS.GetCmdlineUserArgs().FirstOrDefault((a) => a.StartsWith("--picture="))?["--picture=".Length..];
            if (picture is not null) GetTree().CreateTimer(3).Timeout += () => { GetViewport().GetTexture().GetImage().SavePng(picture); GetTree().Quit(); };
        }

        // the model's own rig when it is not the Character's Skeleton (demo/models/rig.json, written by sync.mjs)
        static V Options() => Json.Parse(FileAccess.FileExists(Rig) ? $"{{\"rig\":{FileAccess.GetFileAsString(Rig)}}}" : "{}");
        const string Rig = "res://demo/models/rig.json";

        // the park's start, lit: flat ground and its staircase of blocks, 0.4 m to 2 m
        void BuildPark()
        {
            var grass = new StandardMaterial3D { AlbedoColor = new Color(0.36f, 0.45f, 0.32f) };
            var stone = new StandardMaterial3D { AlbedoColor = new Color(0.72f, 0.7f, 0.66f) };
            Level.Box(this, "ground", new Vector3(0, -0.5f, 0), 0, new Vector3(200, 1, 200), ["ground"], grass);
            for (var i = 0; i < 5; i++)
            {
                var height = 0.4f * (i + 1);
                Level.Box(this, $"block {height:0.0}", new Vector3(-(6 + i * 1.4f), height / 2, 4), 0, new Vector3(1.4f, height, 3), [], stone);
            }
            AddChild(new DirectionalLight3D { RotationDegrees = new Vector3(-50, -30, 0), ShadowEnabled = true });
            var sky = new Godot.Environment { BackgroundMode = Godot.Environment.BGMode.Sky, Sky = new Sky { SkyMaterial = new ProceduralSkyMaterial() }, AmbientLightSource = Godot.Environment.AmbientSource.Sky };
            AddChild(new WorldEnvironment { Environment = sky });
        }

        public override void _UnhandledInput(InputEvent e)
        {
            GodotInput.Heard(keys!, e);
            if (e is InputEventJoypadButton) hand = "gamepad";
            else if (e is InputEventKey or InputEventMouseButton) hand = "keyboard";
            if (e is InputEventMouseButton { ButtonIndex: MouseButton.Left } b) dragging = b.Pressed;
            if (e is InputEventMouseMotion m && dragging) R.Invoke(player, "turn", -m.Relative.X * Drag, -m.Relative.Y * Drag);
        }

        public override void _PhysicsProcess(double dt)
        {
            clock += dt;
            if (autoplay) Script(clock);
            var devices = new JsArray();
            devices.Push(keys!.Device("keyboard", "keyboard"));
            if (Input.GetConnectedJoypads().Count > 0)
            {
                GodotInput.ReadPad(pads!, Input.GetConnectedJoypads()[0]);
                devices.Push(pads!.Device("gamepad:0", "gamepad"));
            }
            if (hinted != hand) Hint();
            // (paused while the overlay shows: the Input Actions alone are read, for the Controls action that closes it)
            if (overlay.Open)
            {
                if (R.Num(R.Get(R.Invoke(player, "input", dt, devices), "controls")) > 0) overlay.Close();
                return;
            }
            var step = R.Invoke(player, "step", dt, devices, world);
            if (R.Num(R.Get(R.Get(step, "actions"), "controls")) > 0) Show();
            if (autoplay && (int)(clock / dt) % 30 == 0) GD.Print($"{clock:0.0} s: pivot {string.Join(" ", Doubles(R.Get(step, "target")).Select((v) => v.ToString("0.00")))}");
            pose!.Write(Doubles(R.Get(step, "local")), Vec3.From(Doubles(R.Get(step, "hips"))));
            GodotCamera.Place(camera, Vec3.From(Doubles(R.Get(step, "eye"))), Vec3.From(Doubles(R.Get(step, "target"))), R.Num(R.Get(step, "fov")));
        }

        // the corner hint and an open overlay, for the device in hand
        void Hint()
        {
            hinted = hand;
            overlay.Hint(Controls());
            if (overlay.Open) Show();
        }

        void Show() => overlay.Show(Controls(), (room) => shownData is null ? R.Invoke(player, "picture", hand, V.Undefined, room) : Aya.Gen.M_input_device_pictures.pictureOf(R.Get(shownData.Value, "data"), hand, V.Undefined, room));
        V Controls() => shownData is null ? R.Invoke(player, "controls", hand) : R.Get(R.Get(shownData.Value, "controls"), hand);

        static double[] Doubles(V list) => R.Iter(list).Select(R.Num).ToArray();

        // the scripted play: keys and a click as Godot's own input events, through the input atom as a player's come
        static InputEvent Press(Key key, bool down) => new InputEventKey { PhysicalKeycode = key, Keycode = key, Pressed = down };
        static InputEvent Click(bool down) => new InputEventMouseButton { ButtonIndex = MouseButton.Left, Pressed = down };
        static readonly (double At, InputEvent Event)[] Timeline =
        [
            (0.5, Press(Key.W, true)), (2.5, Press(Key.D, true)), (3.4, Press(Key.D, false)), (4.2, Press(Key.Space, true)), (4.3, Press(Key.Space, false)),
            (5.6, Press(Key.W, false)), (6.4, Click(true)), (6.5, Click(false)), (6.9, Click(true)), (7.0, Click(false)),
        ];
        int next;

        void Script(double t)
        {
            for (; next < Timeline.Length && Timeline[next].At <= t; next++) Input.ParseInputEvent(Timeline[next].Event);
        }
    }
}
