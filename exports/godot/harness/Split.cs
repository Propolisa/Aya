// A steady frame split into its parts: the runtime, the World as the runtime asks it (through canonicalWorld and the
// values crossing), and each atom's own time in Godot (the IWorld). Played as scenario.js steady plays, best of runs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json.Nodes;
using Aya.Js;

namespace Aya.Harness
{
    sealed class TimedWorld(IWorld w) : IWorld
    {
        public readonly Dictionary<string, long> Ticks = [];

        T Time<T>(string atom, Func<T> ask)
        {
            var t = Stopwatch.GetTimestamp();
            var answer = ask();
            Ticks[atom] = Ticks.GetValueOrDefault(atom) + Stopwatch.GetTimestamp() - t;
            return answer;
        }

        public double? Ground(double x, double z) => Time("ground", () => w.Ground(x, z));
        public Surface? SurfaceAt(double x, double z) => Time("surface", () => w.SurfaceAt(x, z));
        public Hit? Ray(Vec3 from, Vec3 dir, double far) => Time("ray", () => w.Ray(from, dir, far));
        public Placement? PlacementOf(long id) => Time("frame", () => w.PlacementOf(id));
        public Contact? Sweep(double radius, Vec3 from, Vec3 to) => Time("sweep", () => w.Sweep(radius, from, to));
        public Mark[] Markup(Vec3 at, double radius) => Time("markup", () => w.Markup(at, radius));
        public Depth? Overlap(Vec3 a, Vec3 b, double radius, Thing[] things) => Time("overlap", () => w.Overlap(a, b, radius, things));
        public void Props(Prop[] laid) => Time("props", () => { w.Props(laid); return 0; });
    }

    static class Split
    {
        // a World value each of whose queries is timed and counted
        static V Timed(V world, Dictionary<string, long> ticks, Dictionary<string, long> calls)
        {
            var timed = new JsObject();
            foreach (var key in R.Iter(R.Invoke(G.Object, "keys", world)).Select(R.Str))
            {
                var f = R.Get(world, key);
                timed.Define(key, R.Fn(key, (Fn)((self, a) =>
                {
                    var t = Stopwatch.GetTimestamp();
                    var answer = R.Call(f, default(V), a);
                    ticks[key] = ticks.GetValueOrDefault(key) + Stopwatch.GetTimestamp() - t;
                    calls[key] = calls.GetValueOrDefault(key) + 1;
                    return answer;
                })));
            }
            return timed;
        }

        static double Ms(long ticks, int frames) => ticks * 1000.0 / Stopwatch.Frequency / frames;
        static JsonObject PerFrame(Dictionary<string, long> counts, Func<long, double> of) => new(counts.Select((e) => KeyValuePair.Create(e.Key, (JsonNode?)of(e.Value))));

        // ms a frame of the best run: { ms, runtime, asked, atoms: { name: ms }, calls: { name: count }, gc }, on Godot's World
        // or, given none, on the reference World as generated
        public static JsonObject Run(V aya, V pkg, V scenario, IWorld? godot, int runs)
        {
            var inner = godot is null ? null : new TimedWorld(godot);
            Dictionary<string, long> outer = [], calls = [];
            var world = Timed(inner is null ? R.Call(R.Get(aya, "levelWorld"), default(V), R.Get(R.Get(aya, "LEVELS"), R.Get(scenario, "level")))
                : R.Call(R.Get(aya, "canonicalWorld"), default(V), WorldValue.Of(inner)), outer, calls);
            V Ready() => R.Call(R.Get(aya, "ready"), default(V), R.New(R.Get(aya, "GameCharacter"), pkg));
            R.Call(R.Get(aya, "play"), default(V), Ready(), world, scenario);
            JsonObject? best = null;
            for (var r = 0; r < runs; r++)
            {
                var character = Ready();
                outer.Clear(); calls.Clear(); inner?.Ticks.Clear();
                var pause = GC.GetTotalPauseDuration();
                var t = Stopwatch.GetTimestamp();
                var frames = (int)R.Len(R.Call(R.Get(aya, "play"), default(V), character, world, scenario));
                var ms = Ms(Stopwatch.GetTimestamp() - t, frames);
                if (best is not null && ms >= (double)best["ms"]!) continue;
                var asked = Ms(outer.Values.Sum(), frames);
                best = new JsonObject
                {
                    ["ms"] = ms, ["runtime"] = ms - asked, ["asked"] = asked,
                    ["atoms"] = inner is null ? null : PerFrame(inner.Ticks, (v) => Ms(v, frames)),
                    ["calls"] = PerFrame(calls, (v) => (double)v / frames),
                    ["gc"] = (GC.GetTotalPauseDuration() - pause).TotalMilliseconds / frames,
                };
            }
            return best!;
        }
    }
}
