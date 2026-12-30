// A packaged Character in a Godot scene: loaded from its package folder, played each physics frame from the player's
// keyboard, mouse and pad (or from an Intent the game writes), posed on its model and followed by its camera. Its events
// come as signals and, typed, on Character. Places and directions are in Godot's axes.
#nullable enable
using System;
using System.Linq;
using Aya.Api;
using Aya.Js;
using Godot;

namespace Aya
{
    [GlobalClass]
    public partial class AyaCharacter3D : Node3D
    {
        /// <summary>The package folder (res:// or a path), as Aya exports it</summary>
        [Export(PropertyHint.Dir)] public string Package = "";
        /// <summary>The model it poses: its first Skeleton3D</summary>
        [Export] public Node3D? Model;
        /// <summary>The model's Skeleton block (rig.json), when it is not the Character's</summary>
        [Export(PropertyHint.File, "*.json")] public string Rig = "";
        /// <summary>The camera it places each frame, following it; none leaves the view to the game</summary>
        [Export] public Camera3D? Camera;
        /// <summary>Played from the player's devices; off, from Intent, as an AI or a cutscene drives it</summary>
        [Export] public bool PlayerControlled = true;
        /// <summary>The view turned by a left drag, rad a pixel; 0 leaves the mouse to the game</summary>
        [Export] public float MouseTurn = 0.001f;
        /// <summary>Only the Input Actions read, as a paused game reads them for its menu</summary>
        [Export] public bool Paused;
        /// <summary>Beyond this far from the camera in view, m, it steps every 2nd frame; 0 steps every frame</summary>
        [Export] public float DetailNear = 20;
        /// <summary>Beyond this far, every 4th</summary>
        [Export] public float DetailFar = 50;

        [Signal] public delegate void FootfallEventHandler(string part, Vector3 at);
        [Signal] public delegate void LiftoffEventHandler(string part, Vector3 at);
        [Signal] public delegate void ContactEventHandler(string part, Vector3 at);
        [Signal] public delegate void CommitEventHandler(string action, string rule);
        [Signal] public delegate void LandEventHandler(string action, string rule);
        /// <summary>A graph output: a Clip's released, with its value</summary>
        [Signal] public delegate void OutputEventHandler(string name, float value);
        [Signal] public delegate void SwappedEventHandler(string how);
        /// <summary>Arrived where GoTo sent it</summary>
        [Signal] public delegate void ArrivedEventHandler(Vector3 at);
        [Signal] public delegate void ScriptFailedEventHandler(string id, string message);
        /// <summary>The device kind in hand changed: keyboard or gamepad</summary>
        [Signal] public delegate void HandChangedEventHandler(string hand);

        public Character Character { get; private set; } = null!;
        public Player Player { get; private set; } = null!;
        public World World { get; private set; }
        public readonly Devices Devices = new();
        /// <summary>What the game asks of it when it is not PlayerControlled: written in place</summary>
        public readonly Intent Intent = new();
        /// <summary>What its Body's cloth and hair run on and what a frame of them costs, as the Body panel shows it; empty without any</summary>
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

        /// <summary>Where it stands, in Godot's axes</summary>
        public Vector3 Feet => GodotCamera.Crossed(Character.Position);
        /// <summary>The device kind in hand: keyboard or gamepad</summary>
        public string Hand => Devices.Hand;

        /// <summary>Whether it is shown and playing: a Character waits hidden while its move data (unless Preload made it) and its Body are made</summary>
        public bool Shown { get; private set; }
        // (ms a frame given to its move data while hidden)
        const double LOADING = 5;

        GodotPose? pose;
        GodotGeometry? geometry;
        GodotProps? props;
        Skeleton3D? skeleton;
        readonly System.Collections.Generic.Dictionary<string, BoneAttachment3D> held = new();
        // (time not yet stepped, while far detail skips frames)
        double owed;
        int skipped;
        bool dragging;
        // (the pad read, kept as pads come and go rather than asked each frame)
        int pad = -1;

        // (its Body out of the pool as it leaves the game)
        public override void _ExitTree() => geometry?.Destroy();

        public override void _Ready()
        {
            Character = Character.Load(UrlOf(Package));
            Player = new Player(Character, Rig == "" ? null : FileAccess.GetFileAsString(Rig));
            World = World.Canonical(new GodotWorld(GetWorld3D().DirectSpaceState, scene: GetTree().CurrentScene as Node3D ?? this));
            skeleton = Model?.FindChildren("*", nameof(Skeleton3D)).OfType<Skeleton3D>().FirstOrDefault();
            if (skeleton is not null) pose = new GodotPose(skeleton, Player.Names.ToArray(), Player.Hips, Player.Placed.ToArray(), Player.Places);
            // (hidden until its move data is made, a few ms a frame)
            if (Model is not null) Model.Visible = false;
            Character.AnyEvent += Heard;
            Pads();
            Input.JoyConnectionChanged += (_, _) => Pads();
            Character.Swapped += (s) => EmitSignal(SignalName.Swapped, s.How.ToString().ToLowerInvariant());
            Character.ScriptFailed += (e) => EmitSignal(SignalName.ScriptFailed, e.Id, e.Message);
            Character.Arrived += (a) => EmitSignal(SignalName.Arrived, GodotCamera.Crossed(a.At));
        }

        /// <summary>A package read and its move data made now, as a level load does, so Characters on its model appear at once rather than after a few seconds hidden</summary>
        public static void Preload(string package) => Loading.Preload(UrlOf(package));

        static string UrlOf(string package) => new Uri(Folder(package).TrimEnd('/', '\\') + "/").AbsoluteUri;
        static string Folder(string package) => System.IO.Path.GetFullPath(package.StartsWith("res://") || package.StartsWith("user://") ? ProjectSettings.GlobalizePath(package) : package);

        /// <summary>Sent to a place as an AI sends it, walking at pace m/s, until Arrived; null stops it where it is</summary>
        public void GoTo(Vector3? place, double pace = 1.4) => Character.GoTo(place is { } p ? (-p.X, p.Z) : null, pace);

        /// <summary>A Clip played over what the Character does, on the parts it moves alone, by its name (Character.Clips); whether it has it</summary>
        public bool PlayClip(string name, bool loop = false, double fade = 0.2) => Character.PlayClip(name, loop, fade);
        /// <summary>That Clip eased out, or every one playing when none is named</summary>
        public void StopClip(string? name = null) => Character.StopClip(name);

        /// <summary>A node that follows a model bone, for a sword in the hand: an Aya part (Parts.RightWrist) or the model's bone name</summary>
        public BoneAttachment3D Bone(string name)
        {
            if (held.TryGetValue(name, out var node)) return node;
            var bone = Player.Bone(name) ?? throw new ArgumentException($"the model has no bone for {name}");
            if (skeleton is null) throw new InvalidOperationException("no Model with a Skeleton3D to hold it");
            node = new BoneAttachment3D { Name = name, BoneName = skeleton.FindBone(bone) >= 0 ? bone : bone.Replace(':', '_').Replace('/', '_') };
            skeleton.AddChild(node);
            return held[name] = node;
        }

        // every how many frames it steps, by its distance from the camera in view (the camera following it is always near)
        int Every()
        {
            if (DetailNear <= 0 || GetViewport().GetCamera3D() is not Camera3D eye || eye == Camera) return 1;
            var far = eye.GlobalPosition.DistanceTo(Feet);
            return far < DetailNear ? 1 : far < DetailFar ? 2 : 4;
        }

        void Heard(Api.Event e)
        {
            switch (e.Kind)
            {
                case EventKind.Footfall: EmitSignal(SignalName.Footfall, e.Part ?? "", GodotCamera.Crossed(e.At)); break;
                case EventKind.Liftoff: EmitSignal(SignalName.Liftoff, e.Part ?? "", GodotCamera.Crossed(e.At)); break;
                case EventKind.Contact: EmitSignal(SignalName.Contact, e.Part ?? "", GodotCamera.Crossed(e.At)); break;
                case EventKind.Commit: EmitSignal(SignalName.Commit, e.Action ?? "", e.Rule ?? ""); break;
                case EventKind.Land: EmitSignal(SignalName.Land, e.Action ?? "", e.Rule ?? ""); break;
                case EventKind.Output: EmitSignal(SignalName.Output, e.Name ?? "", (float)(e.Value ?? 0)); break;
            }
        }

        public override void _UnhandledInput(InputEvent e)
        {
            GodotInput.Heard(Devices.Keyboard, e);
            if (e is InputEventJoypadButton or InputEventJoypadMotion { AxisValue: > 0.5f or < -0.5f }) Hold("gamepad");
            else if (e is InputEventKey or InputEventMouseButton) Hold("keyboard");
            if (e is InputEventMouseButton { ButtonIndex: MouseButton.Left } b) dragging = b.Pressed;
            if (e is InputEventMouseMotion m && dragging && MouseTurn > 0 && !Paused && Shown) Player.Turn(-m.Relative.X * MouseTurn, -m.Relative.Y * MouseTurn);
        }

        // its move data, then its Body, made a few ms more: once both are, its model shown
        bool Appear()
        {
            if (Loading.Prepare(Character, LOADING)) return false;
            if (Model is null) return Shown = true;
            if ((geometry ??= new GodotGeometry(Character, Model)).Build(LOADING)) return false;
            return Shown = Model.Visible = true;
        }

        void Pads() => pad = Input.GetConnectedJoypads() is { Count: > 0 } pads ? pads[0] : -1;

        void Hold(string hand)
        {
            if (Devices.Hand == hand) return;
            Devices.Hand = hand;
            EmitSignal(SignalName.HandChanged, hand);
        }

        public override void _PhysicsProcess(double dt)
        {
            // (hidden, it neither reads input nor steps: shown, it plays its first frame from where it was placed)
            if (!Shown && !Appear()) return;
            Devices.Pad = pad >= 0;
            if (Devices.Pad) GodotInput.ReadPad(Devices.Gamepad, pad);
            if (Paused)
            {
                Actions = Player.Input(dt, Devices);
                ActionsRead?.Invoke(Actions);
                return;
            }
            owed += dt;
            if (++skipped < Every()) return;
            (dt, owed, skipped) = (owed, 0, 0);
            var played = PlayerControlled ? Player.Step(dt, Devices, World) : Player.Drive(dt, Intent, World);
            Played = played;
            if (played.Actions is { } actions) Actions = actions;
            pose?.Write(played.Local, played.Hips);
            (props ??= new GodotProps(GetTree().CurrentScene ?? this, Folder(Package), geometry)).Draw(played.Props);
            geometry?.Step(dt);
            if (Camera is not null) GodotCamera.Place(Camera, played.Eye, played.Target, played.Fov);
            Stepped?.Invoke(played);
            if (played.Actions is not null) ActionsRead?.Invoke(Actions);
        }
    }
}
