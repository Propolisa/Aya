// Hello in Godot: the packaged Character (demo/package) played on a small park with the keyboard and mouse or a pad,
// the follow camera behind it, as an AyaCharacter3D (addons/aya) plays it. This scene lays the level, adds the model and
// the component, and shows the controls overlay. Run with -- --autoplay to play a scripted walk, turn, jump and jab, and
// -- --level=town (park, studio) to play on an exported level (node exports/scenes/scenes.mjs writes them). The Controls
// action (F1, View, src/input/controls-of.js) shows the controls overlay, paused. -- --controls opens it as F1 does (-- --pad: as
// the pad in hand shows it), and -- --picture=<file.png> saves a frame at 3 s and quits.
using System;
using System.Collections.Generic;
using System.Linq;
using Aya.Js;
using Aya.Api;
using Godot;
using Json = Aya.Js.Json;
using Key = Godot.Key;

namespace Aya.Demo
{
    public partial class Demo : Node3D
    {
        readonly AyaCharacter3D aya = new() { Package = "res://demo/package/", Camera = new Camera3D { Current = true } };
        readonly ControlsOverlay overlay = new();
        bool autoplay;
        double clock;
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
            AddChild(aya.Camera);
            aya.Model = GD.Load<PackedScene>("res://demo/models/character.glb").Instantiate<Node3D>();
            AddChild(aya.Model);
            // (the model's own rig when it is not the Character's Skeleton, written by sync.mjs)
            if (FileAccess.FileExists(Rig)) aya.Rig = Rig;
            AddChild(aya);
            aya.HandChanged += (_) => Hint();
            aya.Stepped += Played;
            // (the Controls action opens the overlay, paused, and closes it)
            aya.ActionsRead += (actions) => { if (actions["controls"] > 0) { if (overlay.Open) Close(); else Show(); } };
            autoplay = OS.GetCmdlineUserArgs().Contains("--autoplay");
            AddChild(overlay);
            Hint();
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
                    aya.Devices.Hand = "gamepad";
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

        public override void _PhysicsProcess(double dt)
        {
            clock += dt;
            if (autoplay) Script(clock);
        }

        int frames;

        void Played(Played played)
        {
            if (autoplay && frames++ % 30 == 0) GD.Print($"{clock:0.0} s: pivot {played.Target.X:0.00} {played.Target.Y:0.00} {played.Target.Z:0.00}");
        }

        // the corner hint and an open overlay, for the device in hand
        void Hint()
        {
            overlay.Hint(Controls());
            if (overlay.Open) Show();
        }

        void Show()
        {
            aya.Paused = true;
            overlay.Show(Controls(), (room) => shownData is null ? aya.Player.Picture(aya.Hand, V.Undefined, room) : Aya.Gen.M_input_device_pictures.pictureOf(R.Get(shownData.Value, "data"), aya.Hand, V.Undefined, room));
        }

        void Close()
        {
            overlay.Close();
            aya.Paused = false;
        }

        V Controls() => shownData is null ? aya.Player.Controls(aya.Hand).Raw : R.Get(R.Get(shownData.Value, "controls"), aya.Hand);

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
