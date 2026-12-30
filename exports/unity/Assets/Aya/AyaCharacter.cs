// A packaged Character in a Unity scene: loaded from its package folder, played each frame from the player's keyboard,
// mouse and pad (or from an Intent the game writes), posed on its model and followed by its camera. Its events come as
// UnityEvents for the Inspector and, typed, on Character. Places and directions are in Unity's axes.
#nullable enable
using System;
using System.IO;
using System.Linq;
using Aya.Api;
using Aya.Js;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.InputSystem;

namespace Aya
{
    public sealed class AyaCharacter : MonoBehaviour
    {
        [Tooltip("The package folder, as Aya exports it: a relative path is in StreamingAssets")] public string package = "";
        [Tooltip("The model it poses, as glTFast loads it")] public Transform? model;
        [Tooltip("The model's Skeleton block (rig.json), when it is not the Character's")] public string rig = "";
        [Tooltip("The camera it places each frame, following it; none leaves the view to the game")] public Camera? view;
        [Tooltip("Played from the player's devices; off, from Intent, as an AI or a cutscene drives it")] public bool playerControlled = true;
        [Tooltip("The view turned by a left drag, rad a pixel; 0 leaves the mouse to the game")] public float mouseTurn = 0.001f;
        [Tooltip("Only the Input Actions read, as a paused game reads them for its menu")] public bool paused;
        [Tooltip("The longest step, s: a hitch plays as several short frames' worth, not one long one")] public float longestStep = 0.05f;
        [Tooltip("Beyond this far from the main camera, m, it steps every 2nd frame; 0 steps every frame")] public float detailNear = 20;
        [Tooltip("Beyond this far, every 4th")] public float detailFar = 50;

        public UnityEvent<string, Vector3> onFootfall = new(), onLiftoff = new(), onContact = new();
        public UnityEvent<string, string> onCommit = new(), onLand = new();
        [Tooltip("A graph output: a Clip's released, with its value")] public UnityEvent<string, float> onOutput = new();
        [Tooltip("The device kind in hand changed: keyboard or gamepad")] public UnityEvent<string> onHandChanged = new();
        [Tooltip("Arrived where GoTo sent it")] public UnityEvent<Vector3> onArrived = new();

        public Character Character { get; private set; } = null!;
        public Player Player { get; private set; } = null!;
        public World World { get; private set; }
        public readonly Devices Devices = new();
        /// <summary>What the game asks of it when it is not playerControlled: written in place</summary>
        public readonly Intent Intent = new();
        // what its Body's cloth and hair run on and what a frame of them costs, as the Body panel shows it; empty without any
        public string BodyRun => geometry?.Run ?? "";
        /// <summary>Its Body's entries' values changed live, as the Body panel edits them: their own (quality) and their Fabric's (stretchModulus, bendRigidity, damping...), the named entry's or every one's where name is ""</summary>
        public void EditBody(string name, System.Collections.Generic.IReadOnlyDictionary<string, double>? settings = null, System.Collections.Generic.IReadOnlyDictionary<string, double>? fabric = null) => geometry?.Edit(name, settings, fabric);
        /// <summary>The last frame played</summary>
        public Played Played { get; private set; }
        /// <summary>The Input Actions this frame, paused or not</summary>
        public Actions Actions { get; private set; }
        /// <summary>Each frame played, after the model is posed</summary>
        public event Action<Played>? Stepped;
        /// <summary>Each frame's Input Actions, paused or not: a menu's buttons</summary>
        public event Action<Actions>? ActionsRead;

        /// <summary>Where it stands</summary>
        public Vector3 Feet { get { var p = Character.Position; return new Vector3((float)p.X, (float)p.Y, (float)p.Z); } }
        /// <summary>The device kind in hand: keyboard or gamepad</summary>
        public string Hand => Devices.Hand;
        public bool Ready => Character != null;
        /// <summary>Whether it is shown and playing: a Character waits hidden while its move data (unless Preload made it) and its Body are made</summary>
        public bool Shown { get; private set; }
        // (ms a frame given to its move data while hidden)
        const double LOADING = 5;

        UnityWorld? scenery;
        UnityPose? pose;
        UnityGeometry? geometry;
        UnityProps? props;
        // (time not yet stepped, while far detail skips frames)
        float owed;
        int skipped;

        /// <summary>Why it stopped, where its package did not load or its Body could not be made: logged as an error, the component disabled</summary>
        public string? Error { get; private set; }

        void Fail(Exception e)
        {
            Error = $"{package}: {e.Message}";
            Debug.LogError($"Aya Character stopped: {Error}");
            (Character, enabled) = (null!, false);
        }

        void Start()
        {
            try { Load(); }
            catch (Exception e) { Fail(e); }
        }

        void Load()
        {
            Character = Character.Load(UrlOf(package));
            Player = new Player(Character, rig == "" ? null : File.ReadAllText(rig));
            World = World.Of(scenery = new UnityWorld(transform));
            if (model != null) pose = new UnityPose(model, Player.Names.ToArray(), Player.Hips, Player.Placed.ToArray(), Player.Places);
            // (hidden until its move data is made, a few ms a frame)
            Show(false);
            Character.AnyEvent += Heard;
            Character.Arrived += (a) => onArrived.Invoke(Of(a.At));
        }

        /// <summary>A package read and its move data made now, as a level load does, so Characters on its model appear at once rather than after a few seconds hidden</summary>
        public static void Preload(string package) => Loading.Preload(UrlOf(package));

        static string UrlOf(string package) => new Uri(Folder(package).TrimEnd('/', '\\') + Path.DirectorySeparatorChar).AbsoluteUri;
        static string Folder(string package) => Path.GetFullPath(Path.IsPathRooted(package) ? package : Path.Combine(Application.streamingAssetsPath, package));

        // its move data, then its Body, made a few ms more, while its pipelines are made: once all are, its model shown
        bool Appear()
        {
            var warm = Pipelines.Ready();
            if (Loading.Prepare(Character, LOADING)) return false;
            if (model != null && (geometry ??= new UnityGeometry(Character, model)).Build(LOADING)) return false;
            if (!warm) return false;
            Show(true);
            return Shown = true;
        }

        // (its renderers only, so a model holding this component plays on while hidden; those it hid shown again)
        void Show(bool shown)
        {
            if (shown) foreach (var r in hidden) r.enabled = true;
            else if (model != null) foreach (var r in hidden = model.GetComponentsInChildren<Renderer>().Where((r) => r.enabled).ToArray()) r.enabled = false;
        }
        Renderer[] hidden = Array.Empty<Renderer>();

        /// <summary>Sent to a place as an AI sends it, walking at pace m/s, until onArrived; null stops it where it is</summary>
        public void GoTo(Vector3? place, double pace = 1.4) => Character.GoTo(place is Vector3 p ? (p.x, p.z) : ((double, double)?)null, pace);

        /// <summary>A Clip played over what the Character does, on the parts it moves alone, by its name (Character.Clips); whether it has it</summary>
        public bool PlayClip(string name, bool loop = false, double fade = 0.2) => Character.PlayClip(name, loop, fade);
        /// <summary>That Clip eased out, or every one playing when none is named</summary>
        public void StopClip(string name = null) => Character.StopClip(name);

        /// <summary>The model's bone that plays an Aya part (Parts.RightWrist) or has this name, for a sword in the hand</summary>
        public Transform Bone(string name)
        {
            var bone = Player.Bone(name) ?? throw new ArgumentException($"the model has no bone for {name}");
            return model?.GetComponentsInChildren<Transform>(true).FirstOrDefault((t) => t.name == bone || t.name == bone.Replace(':', '_').Replace('/', '_'))
                ?? throw new ArgumentException($"the model has no {bone}");
        }

        // every how many frames it steps, by its distance from the main camera (the camera following it is always near)
        int Every()
        {
            if (detailNear <= 0 || Camera.main is not Camera eye || eye == view) return 1;
            var far = Vector3.Distance(eye.transform.position, Feet);
            return far < detailNear ? 1 : far < detailFar ? 2 : 4;
        }

        static Vector3 Of(Vec3 v) => new((float)v.X, (float)v.Y, (float)v.Z);

        void Heard(Api.Event e)
        {
            switch (e.Kind)
            {
                case EventKind.Footfall: onFootfall.Invoke(e.Part ?? "", Of(e.At)); break;
                case EventKind.Liftoff: onLiftoff.Invoke(e.Part ?? "", Of(e.At)); break;
                case EventKind.Contact: onContact.Invoke(e.Part ?? "", Of(e.At)); break;
                case EventKind.Commit: onCommit.Invoke(e.Action ?? "", e.Rule ?? ""); break;
                case EventKind.Land: onLand.Invoke(e.Action ?? "", e.Rule ?? ""); break;
                case EventKind.Output: onOutput.Invoke(e.Name ?? "", (float)(e.Value ?? 0)); break;
            }
        }

        void Hold(string hand)
        {
            if (Devices.Hand == hand) return;
            Devices.Hand = hand;
            onHandChanged.Invoke(hand);
        }

        void OnDestroy() => geometry?.Destroy();

        void LateUpdate() { if (Shown) geometry?.Show(); }

        void Update()
        {
            // (hidden, it neither reads input nor steps: shown, it plays its first frame from where it was placed)
            if (!Ready) return;
            if (!Shown)
            {
                try { if (!Appear()) return; }
                catch (Exception e) { Fail(e); return; }
            }
            var dt = Math.Min(Time.deltaTime, longestStep);
            UnityInput.ReadKeys(Devices.Keyboard);
            if (Keyboard.current?.anyKey.wasPressedThisFrame == true || Mouse.current?.leftButton.wasPressedThisFrame == true) Hold("keyboard");
            Devices.Pad = Gamepad.current is Gamepad;
            if (Gamepad.current is Gamepad pad)
            {
                if (UnityInput.ReadPad(Devices.Gamepad, pad)) Hold("gamepad");
            }
            if (paused)
            {
                Actions = Player.Input(dt, Devices);
                ActionsRead?.Invoke(Actions);
                return;
            }
            if (mouseTurn > 0 && Mouse.current is Mouse mouse && mouse.leftButton.isPressed)
            {
                var drag = mouse.delta.ReadValue();
                Player.Turn(-drag.x * mouseTurn, drag.y * mouseTurn);
            }
            owed += dt;
            if (++skipped < Every()) return;
            (dt, owed, skipped) = (owed, 0, 0);
            scenery!.Stepped();
            var played = playerControlled ? Player.Step(dt, Devices, World) : Player.Drive(dt, Intent, World);
            Played = played;
            if (played.Actions is { } actions) Actions = actions;
            pose?.Write(played.Local, played.Hips);
            props ??= model != null && model.GetComponentInChildren<Renderer>(true) is Renderer drawn ? new UnityProps(drawn.sharedMaterial, Folder(package), geometry) : null;
            props?.Draw(played.Props);
            geometry?.Step(dt);
            if (view != null) UnityCamera.Place(view, played.Eye, played.Target, played.Fov);
            Stepped?.Invoke(played);
            if (played.Actions is not null) ActionsRead?.Invoke(Actions);
        }
    }
}
