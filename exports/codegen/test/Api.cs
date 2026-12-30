// The game API (exports/api) against the runtime it wraps: Aya.Codegen.Test api <package dir/> [<kept.json>] plays one
// package through the typed Character and through the raw calls side by side, the same each frame, then times each
// alone; a Player the same way; then sends it somewhere, keeping the play as a game's recording (written to kept.json)
using System;
using System.Diagnostics;
using System.IO;
using Aya.Api;
using Aya.Js;

namespace Aya.Test;

public static class Api
{
  const int Frames = 600;
  const double Dt = 1 / 60.0;

  public static int Run(string[] args)
  {
    var aya = Runtime.Module;
    var url = new Uri(Path.GetFullPath(args[1]) + Path.DirectorySeparatorChar).ToString();
    var level = R.Get(R.Get(aya, "LEVELS"), R.Get(R.Get(R.Get(aya, "SCENARIOS"), "walk-turn-stop"), "level"));
    V worldOf() => R.Call(R.Get(aya, "levelWorld"), default(V), level);
    var world = new World(worldOf());
    var rawWorld = worldOf();
    var typed = Character.Load(url);
    var raw = R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", url));
    typed.Prepare();
    R.Invoke(raw, "prepare");
    int footfalls = 0, events = 0, inFrames = 0;
    typed.Footfall += (e) => footfalls++;
    typed.AnyEvent += (e) => events++;
    var intent = new Intent();
    var rawIntent = R.Obj();
    for (int i = 0; i < Frames; i++)
    {
      var (x, z) = Ask(i);
      intent.Velocity = (x, z);
      intent.Action = i is >= 200 and < 210 ? "jump" : null;
      R.Set(rawIntent, "velocity", new JsArray(new V[] { x, z }));
      if (i is >= 200 and < 210) R.Set(rawIntent, "action", "jump"); else rawIntent.Delete("action");
      var a = typed.Step(Dt, intent, world);
      inFrames += a.Events.Count;
      var b = R.Invoke(raw, "update", Dt, rawIntent, rawWorld);
      var pose = ((F32)R.Get(b, "pose").O).Span;
      if (!a.Pose.SequenceEqual(pose)) throw new Exception($"frame {i}: the pose differs");
      var d = a.Root.Delta;
      if (d.X != R.Num(R.Get(R.Get(R.Get(b, "root"), "delta"), 0d)) || a.Root.Heading != R.Num(R.Get(R.Get(b, "root"), "heading"))) throw new Exception($"frame {i}: the root differs");
    }
    var s = typed.State;
    Console.WriteLine($"same over {Frames} frames: {footfalls} footfalls, {events} events heard of {inFrames} in its Frames, at {s.Position.X:F2} {s.Position.Z:F2}, heading {s.Heading:F2}, move {s.Move ?? "none"}");
    var (typedMs, rawMs) = Time(() => { var c = Character.Load(url); c.Prepare(); var w = new World(worldOf()); var it = new Intent(); return () => { var f = c.Step(Dt, it, w); _ = f.Root.Delta; }; },
      () => { var c = R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", url)); R.Invoke(c, "prepare"); var w = worldOf(); var it = R.Obj(); R.Set(it, "velocity", new JsArray(new V[] { 0, 0 })); return () => { var f = R.Invoke(c, "update", Dt, it, w); _ = R.Get(R.Get(f, "root"), "delta"); }; });
    Console.WriteLine($"typed {typedMs:F3} ms/frame, raw {rawMs:F3} ms/frame");
    // (a package with no Skeleton block plays on the model its rig gives, as the engines' demos are given one)
    if (R.Truthy(R.Get(R.Get(typed.Package.Raw, "data"), "skeleton"))) Players(url, worldOf);
    Goes(url, worldOf, args.Length > 2 ? args[2] : null);
    return 0;
  }

  // a Player through the typed API and through the raw calls, the same keys pressed: the same model pose and view
  static void Players(string url, Func<V> worldOf)
  {
    var aya = Runtime.Module;
    var typed = new Player(Character.Load(url));
    var raw = R.Call(R.Get(aya, "createPlayer"), default(V), R.Await(R.Invoke(R.Get(aya, "GameCharacter"), "load", url)), R.Obj());
    var devices = new Devices();
    var keys = new PressLog(R.Call(R.Get(aya, "pressLog"), default(V)));
    var (world, rawWorld) = (new World(worldOf()), worldOf());
    double moved = 0;
    for (int i = 0; i < Frames; i++)
    {
      foreach (var log in new[] { devices.Keyboard, keys })
      {
        if (i == 10) log.Down("keyboard/KeyW", false);
        if (i == 200) log.Down("keyboard/Space", false);
        if (i == 205) log.Up("keyboard/Space");
        if (i == 400) log.Up("keyboard/KeyW");
      }
      if (i % 90 == 0) typed.Turn(0.1, 0);
      if (i % 90 == 0) R.Invoke(raw, "turn", 0.1, 0);
      var a = typed.Step(Dt, devices, world);
      var list = new JsArray();
      list.Push(keys.Device("keyboard", "keyboard"));
      var b = R.Invoke(raw, "step", Dt, list, rawWorld);
      if (!a.Local.SequenceEqual(((F32)R.Get(b, "local").O).Span)) throw new Exception($"player frame {i}: the model pose differs");
      if (a.Eye.X != R.Num(R.Get(R.Get(b, "eye"), 0d)) || a.Fov != R.Num(R.Get(b, "fov"))) throw new Exception($"player frame {i}: the view differs");
      moved = Math.Max(moved, a.Actions?.Axis("move").Y ?? 0);
    }
    var controls = typed.Controls("keyboard");
    int rows = 0;
    foreach (var g in controls.Groups) rows += g.Rows.Count;
    var at = typed.Character.Position;
    Console.WriteLine($"player same over {Frames} frames: {typed.Names.Count} bones, right wrist {typed.Bone(Parts.RightWrist)}, move up to {moved:F2}, at {at.X:F2} {at.Z:F2}; controls {controls.Groups.Count} groups, {rows} rows, first {controls.Groups[0].Rows[0].Label}");
  }

  // sent to a place with nothing asked of it, kept as a recording on the way: when it arrives and what was kept
  static void Goes(string url, Func<V> worldOf, string? keep)
  {
    var character = Character.Load(url);
    var world = new World(worldOf());
    var intent = new Intent();
    int arrived = -1, frame = 0;
    character.Arrived += (a) => arrived = frame;
    character.Step(Dt, intent, world);
    var from = character.Position;
    character.StartRecording("flat");
    character.GoTo((from.X + 3, from.Z + 2));
    for (; frame < 900 && arrived < 0; frame++) character.Step(Dt, intent, world);
    var kept = character.StopRecording();
    if (keep is not null) File.WriteAllText(keep, kept);
    var at = character.Position;
    var steps = R.Get(Json.Parse(kept), "inputs").O is JsArray a ? a.Length : 0;
    if (arrived < 0) throw new Exception($"goTo: not arrived in {frame} frames, at {at.X - from.X:F2} {at.Z - from.Z:F2} of 3 2");
    Console.WriteLine($"goTo arrived in {arrived} frames ({arrived * Dt:F1} s), {Math.Sqrt(Math.Pow(at.X - from.X - 3, 2) + Math.Pow(at.Z - from.Z - 2, 2)):F2} m from the place; recorded {steps} steps, {kept.Length / 1024} KB, ending at {at.X:F6} {at.Y:F6} {at.Z:F6}");
  }

  // the stick: a walk that weaves, then stands
  static (double, double) Ask(int i) => i < 450 ? (Math.Sin(i * 0.02) * 1.2, 1.4) : (0, 0);

  // each one's best of 3 plays of Frames steps, the two taking turns so neither gains by going second
  static (double, double) Time(Func<Action> a, Func<Action> b)
  {
    double bestA = double.PositiveInfinity, bestB = double.PositiveInfinity;
    for (int r = 0; r < 3; r++) { bestA = Math.Min(bestA, Play(a)); bestB = Math.Min(bestB, Play(b)); }
    return (bestA, bestB);
  }

  static double Play(Func<Action> make)
  {
    var step = make();
    var sw = Stopwatch.StartNew();
    for (int i = 0; i < Frames; i++) step();
    return sw.Elapsed.TotalMilliseconds / Frames;
  }
}
