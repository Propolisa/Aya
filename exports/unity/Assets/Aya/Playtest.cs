// A Character played in Unity's play mode: the level's GLB laid as the World reads it in its look, the model posed by the
// runtime's player (exports/runtime/play.js) from the keyboard and mouse or a pad, from its follow camera. Its files come
// from the command line as exports/unity/play.mjs gives them: --glb=<level.glb> --model=<model.glb> [--rig=<rig.json>]
// --package=<package folder>. Left drag turns the view; the Controls action (F1, View) lists the controls, paused.
#nullable enable
using System;
using System.IO;
using System.Linq;
using Aya.Js;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

namespace Aya
{
    public sealed class Playtest : MonoBehaviour
    {
        // (rad a pixel of mouse drag turns the view; the longest step, s)
        const double Drag = 1 / 1000.0, Longest = 1 / 20.0;
        V aya, player, world;
        PressLog? keys, pads;
        UnityWorld? scenery;
        UnityPose? pose;
        Camera? view;
        bool open;
        string hand = "keyboard";

        async void Start()
        {
            var args = Environment.GetCommandLineArgs().Select((a) => a.Split(new[] { '=' }, 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var glb = args["--glb"];
            Look.Apply(await Level.Gltf(glb, transform), glb);
            var (model, _, _) = await Level.Load(args["--model"], transform);
            aya = Gen.M_exports_codegen_entry.Exports();
            var character = R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", new Uri(Path.GetFullPath(args["--package"]) + Path.DirectorySeparatorChar).AbsoluteUri));
            R.Invoke(character, "prepare");
            var options = args.TryGetValue("--rig", out var rig) ? Js.Json.Parse($"{{\"rig\":{File.ReadAllText(rig)}}}") : Js.Json.Parse("{}");
            player = R.Call(R.Get(aya, "createPlayer"), default(V), character, options);
            scenery = new UnityWorld(transform);
            world = WorldValue.Of(scenery);
            pose = new UnityPose(model.transform, R.Iter(R.Get(player, "names")).Select(R.Str).ToArray(), R.Str(R.Get(player, "hips")));
            keys = new PressLog(R.Call(R.Get(aya, "pressLog"), default(V)));
            pads = new PressLog(R.Call(R.Get(aya, "pressLog"), default(V)));
            view = new GameObject("Camera").AddComponent<Camera>();
            (view.nearClipPlane, view.farClipPlane, view.clearFlags, view.backgroundColor) = (0.05f, 1000, CameraClearFlags.SolidColor, Look.Background(glb));
        }

        void Update()
        {
            if (pose is null) return;
            var dt = Math.Min(Time.deltaTime, Longest);
            UnityInput.ReadKeys(keys!);
            if (Mouse.current is Mouse mouse && mouse.leftButton.isPressed)
            {
                var drag = mouse.delta.ReadValue();
                R.Invoke(player, "turn", -drag.x * Drag, drag.y * Drag);
            }
            var devices = new JsArray();
            devices.Push(keys!.Device("keyboard", "keyboard"));
            if (Gamepad.current is Gamepad pad)
            {
                UnityInput.ReadPad(pads!, pad);
                devices.Push(pads!.Device("gamepad:0", "gamepad"));
                if (pad.allControls.OfType<ButtonControl>().Any((b) => b.wasPressedThisFrame)) hand = "gamepad";
            }
            if (Keyboard.current?.anyKey.wasPressedThisFrame == true || Mouse.current?.leftButton.wasPressedThisFrame == true) hand = "keyboard";
            // (paused while the controls show: the Input Actions alone are read, for the Controls action that closes them)
            if (open)
            {
                if (R.Num(R.Get(R.Invoke(player, "input", dt, devices), "controls")) > 0) open = false;
                return;
            }
            scenery!.Stepped();
            var step = R.Invoke(player, "step", dt, devices, world);
            if (R.Num(R.Get(R.Get(step, "actions"), "controls")) > 0) open = true;
            pose.Write(Doubles(R.Get(step, "local")), Vec3.From(Doubles(R.Get(step, "hips"))));
            UnityCamera.Place(view!, Vec3.From(Doubles(R.Get(step, "eye"))), Vec3.From(Doubles(R.Get(step, "target"))), R.Num(R.Get(step, "fov")));
        }

        // the controls for the device in hand (src/input/controls-of.js), made when the hand changes: listed while open, else
        // the Controls action's hint
        (string Hand, string Hint, string List) shown;

        void OnGUI()
        {
            if (pose is null) return;
            if (shown.Hand != hand) shown = Listed(hand);
            var style = new GUIStyle(GUI.skin.label) { fontSize = 15, richText = true };
            if (!open)
            {
                if (shown.Hint == "") return;
                var size = style.CalcSize(new GUIContent(shown.Hint));
                GUI.Box(new Rect(Screen.width - size.x - 28, Screen.height - size.y - 20, size.x + 16, size.y + 8), GUIContent.none);
                GUI.Label(new Rect(Screen.width - size.x - 20, Screen.height - size.y - 16, size.x, size.y), shown.Hint, style);
                return;
            }
            var area = new Rect(40, 40, Screen.width - 80, Screen.height - 80);
            GUI.backgroundColor = Color.black;
            GUI.Box(area, GUIContent.none);
            GUI.Label(new Rect(area.x + 20, area.y + 16, area.width - 40, area.height - 32), shown.List, style);
        }

        (string, string, string) Listed(string device)
        {
            var controls = R.Invoke(player, "controls", device);
            var rows = R.Iter(R.Get(controls, "groups")).SelectMany((g) => R.Iter(R.Get(g, "rows")).Select((r) => (Group: R.Str(R.Get(g, "label")), Row: r))).ToArray();
            string Bound(V row) => string.Join(", ", R.Iter(R.Get(R.Get(row, "bindings"), device)).Select((e) => string.Join(R.Truthy(R.Get(e, "axis")) ? " " : " + ", R.Iter(R.Get(e, "names")).Select(R.Str))));
            var opener = rows.FirstOrDefault((r) => R.Str(R.Get(r.Row, "action")) == "controls");
            var list = string.Join("\n", rows.GroupBy((r) => r.Group).Select((g) => $"<b>{g.Key}</b>\n" + string.Join("\n", g.Select((r) => $"  {R.Str(R.Get(r.Row, "label"))}   <color=#aaa>{Bound(r.Row)}</color>"))));
            return (device, opener.Row.IsUndefined ? "" : $"{Bound(opener.Row)}  Controls", list);
        }

        static double[] Doubles(V list) => R.Iter(list).Select(R.Num).ToArray();
    }
}
