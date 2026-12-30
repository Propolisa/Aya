// A Character played in Unity's play mode: the level's GLB laid as the World reads it in its look, the model played by an
// AyaCharacter from the keyboard and mouse or a pad, from its follow camera. Its files come
// from the command line as exports/unity/play.mjs gives them: --glb=<level.glb> --model=<model.glb> [--rig=<rig.json>]
// --package=<package folder>. Left drag turns the view; the Controls action (F1, View) lists the controls, paused.
// --walk walks it ahead by its Intent, as a game's AI would; --picture=<file.png> saves a frame at 3 s and quits;
// --frames=<n> times n frames and quits.
#nullable enable
using System;
using System.Collections;
using System.IO;
using System.Linq;
using Aya.Api;
using UnityEngine;

namespace Aya
{
    public sealed class Playtest : MonoBehaviour
    {
        AyaCharacter? aya;

        async void Start()
        {
            var args = Environment.GetCommandLineArgs().Select((a) => a.Split(new[] { '=' }, 2)).Where((a) => a.Length == 2).ToDictionary((a) => a[0], (a) => a[1]);
            var glb = args["--glb"];
            Look.Apply(await Level.Gltf(glb, transform), glb);
            var (model, _, _) = await Level.Load(args["--model"], transform);
            var view = new GameObject("Camera").AddComponent<Camera>();
            (view.nearClipPlane, view.farClipPlane, view.clearFlags, view.backgroundColor) = (0.05f, 1000, CameraClearFlags.SolidColor, Look.Background(glb));
            aya = gameObject.AddComponent<AyaCharacter>();
            (aya.package, aya.model, aya.rig, aya.view) = (args["--package"], model.transform, args.TryGetValue("--rig", out var rig) ? rig : "", view);
            // (the Controls action opens the list, paused, and closes it)
            aya.ActionsRead += (actions) => { if (actions["controls"] > 0) aya.paused = !aya.paused; };
            if (Environment.GetCommandLineArgs().Contains("--walk")) (aya.playerControlled, aya.Intent.Velocity) = (false, (0, 1.4));
            if (args.TryGetValue("--picture", out var picture)) StartCoroutine(Picture(picture));
            if (args.TryGetValue("--frames", out var frames)) StartCoroutine(Timed(int.Parse(frames)));
        }

        // n frames played once shown, unsynced: when the first came, each's ms (a slow one's as it comes), what the Body ran on
        // and the pipelines made after it showed, logged, then quit; quit with 1 where the Character stopped
        IEnumerator Timed(int n)
        {
            (QualitySettings.vSyncCount, Application.targetFrameRate) = (0, -1);
            while (aya == null || !aya.Shown)
            {
                if (aya?.Error is not null) { Application.Quit(1); yield break; }
                yield return null;
            }
            Debug.Log($"AYA shown {Time.realtimeSinceStartupAsDouble * 1000:0} ms");
            var (missed, unwarmed) = (Pipelines.Missed, ComputeStore.Unwarmed);
            var ms = new double[n];
            for (var k = 0; k < n; k++)
            {
                var collected = GC.CollectionCount(0);
                yield return null;
                ms[k] = Time.unscaledDeltaTime * 1000;
                if (ms[k] > 50) Debug.Log($"AYA slow frame {k}: {ms[k]:0} ms{(GC.CollectionCount(0) > collected ? ", collected" : "")}");
            }
            Array.Sort(ms);
            Debug.Log($"AYA frames {n}: median {ms[n / 2]:0.00} ms, p95 {ms[n * 95 / 100]:0.00}, max {ms[n - 1]:0.00}; body {aya.BodyRun}; made after shown: {Pipelines.Missed - missed} graphics states, {ComputeStore.Unwarmed - unwarmed} kernels");
            if (Pipelines.Missed > 0) Debug.Log($"AYA states not warmed: {Pipelines.Misses()}");
            Application.Quit();
        }

        static IEnumerator Picture(string file)
        {
            yield return new WaitForSeconds(3);
            yield return new WaitForEndOfFrame();
            var shot = new Texture2D(Screen.width, Screen.height, TextureFormat.RGB24, false);
            shot.ReadPixels(new Rect(0, 0, Screen.width, Screen.height), 0, 0);
            File.WriteAllBytes(file, shot.EncodeToPNG());
            Application.Quit();
        }

        // the controls for the device in hand (src/input/controls-of.js), made when the hand changes: listed while paused,
        // else the Controls action's hint
        (string Hand, string Hint, string List) shown;

        void OnGUI()
        {
            if (aya?.Error is { } error) GUI.Label(new Rect(20, 20, Screen.width - 40, Screen.height - 40), $"<color=#f66>{error}</color>", new GUIStyle(GUI.skin.label) { fontSize = 15, richText = true });
            if (aya == null || !aya.Ready) return;
            if (shown.Hand != aya.Hand) shown = Listed(aya.Hand);
            var style = new GUIStyle(GUI.skin.label) { fontSize = 15, richText = true };
            if (!aya.paused)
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
            var controls = aya!.Player.Controls(device);
            string Bound(ControlRow row) => row.Bindings.TryGet(device, out var list)
                ? string.Join(", ", list.ToArray().Select((b) => string.Join(b.Axis ? " " : " + ", b.Names.ToArray()))) : "";
            string hint = "", text = "";
            foreach (var group in controls.Groups)
            {
                text += $"<b>{group.Label}</b>\n";
                foreach (var row in group.Rows)
                {
                    text += $"  {row.Label}   <color=#aaa>{Bound(row)}</color>\n";
                    if (row.Action == "controls" && hint == "") hint = $"{Bound(row)}  Controls";
                }
            }
            return (device, hint, text.TrimEnd('\n'));
        }
    }
}
