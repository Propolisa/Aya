// The equivalence server: one headless Godot kept running, taking requests on a local port, one JSON object a line,
// each answered with one line. level lays a level of boxes on flat ground; scene lays a GLB scene (kept while its stamp
// is the same); world answers a batch of World queries on it, in Godot's axes. Run: godot --headless --path exports/godot res://harness/server.tscn -- --port=<port>
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using Godot;

namespace Aya.Harness
{
    public partial class EquivalenceServer : Node3D
    {
        // (m the ground's thickness: a level's ground is a plane, so its top is y = 0 and its box all but flat)
        const float GroundThickness = 2e-5f, GroundSize = 200;
        const string PhysicsEngine = "physics/3d/physics_engine";

        readonly BlockingCollection<(JsonObject Request, BlockingCollection<string> Reply)> requests = new();
        Node3D level = new() { Name = "Level" };
        GodotWorld? world;
        (JsonObject, BlockingCollection<string>)? waiting;
        int settle;

        public override void _Ready()
        {
            AddChild(level);
            world = new GodotWorld(GetWorld3D().DirectSpaceState, scene: this);
            var port = int.Parse(OS.GetCmdlineUserArgs().FirstOrDefault((a) => a.StartsWith("--port="))?[7..] ?? "6767");
            var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            new Thread(() => { while (true) Serve(listener.AcceptTcpClient()); }) { IsBackground = true }.Start();
            GD.Print($"aya equivalence server on {port}, physics {ProjectSettings.GetSetting(PhysicsEngine)}");
        }

        // a client's lines handed to the main thread one at a time, each answered in turn
        void Serve(TcpClient client)
        {
            using var stream = client.GetStream();
            using var reader = new StreamReader(stream);
            using var writer = new StreamWriter(stream) { AutoFlush = true, NewLine = "\n" };
            // (a client gone mid-line ends its connection, not the server)
            try
            {
                for (string? line; (line = reader.ReadLine()) is not null;)
                {
                    var reply = new BlockingCollection<string>();
                    requests.Add((JsonNode.Parse(line)!.AsObject(), reply));
                    writer.WriteLine(reply.Take());
                }
            }
            catch (IOException) { }
        }

        // a new level is answered once a physics frame has passed, so its bodies are in the space
        public override void _PhysicsProcess(double delta)
        {
            if (waiting is var (held, heldReply) && --settle <= 0) { waiting = null; heldReply.Add(Answer(held)); }
            while (waiting is null && requests.TryTake(out var r))
            {
                if ((string?)r.Request["op"] == "level") { Lay(r.Request["boxes"]!.AsArray()); waiting = r; settle = 2; }
                else if ((string?)r.Request["op"] == "scene" && Scene(r.Request)) { waiting = r; settle = 2; }
                else r.Reply.Add(Answer(r.Request));
            }
        }

        string Answer(JsonObject request)
        {
            try
            {
                return (string?)request["op"] switch
                {
                    "level" or "scene" => "{\"ok\":true}",
                    "world" => new JsonObject { ["answers"] = new JsonArray(request["queries"]!.AsArray().Select((q) => Query(q!.AsArray())).ToArray()) }.ToJsonString(),
                    "read" => Read(request),
                    "play" => Play(request),
                    "split" => Split.Run(Runtime(), Package(request), Scenario(request), (string?)request["world"] == "reference" ? null : world, (int?)request["runs"] ?? 5).ToJsonString(),
                    "bench" => Bench(),
                    "quit" => Quit(),
                    var op => Error($"no op {op}"),
                };
            }
            catch (Exception e) { return Error(e.Message); }
        }

        // values read into the generated data types and written back: { group, key, values } answered { values }
        static string Read(JsonObject request)
        {
            var group = (string)request["group"]! switch { "Blocks" => Data.Registry.Blocks, "Layers" => Data.Registry.Layers, _ => Data.Registry.Methods };
            var type = group[(string)request["key"]!];
            var values = request["values"]!.AsArray().Select((v) => JsonNode.Parse(Data.AyaJson.Write(Data.AyaJson.Read(v!.ToJsonString(), type))));
            return new JsonObject { ["values"] = new JsonArray(values.ToArray()) }.ToJsonString();
        }

        // a standard scenario played by the generated runtime on the level laid: { package (a folder URL), scenario, given
        // (the scenario itself, optional) }
        // answered { ms, prepare, frames } with each frame's digest, timed in steady frames (scenario.js steady)
        Js.V aya, asked;
        // (each package's model kept, so its move data is made once while it is unchanged)
        readonly System.Collections.Generic.Dictionary<string, Js.V> models = [];

        Js.V Runtime()
        {
            if (aya.IsUndefined)
            {
                aya = Gen.M_exports_codegen_entry.Exports();
                // (the runtime asks in the game API's axes, Godot answers in its own: crossed as handedness.js crosses them)
                asked = Js.R.Call(Js.R.Get(aya, "canonicalWorld"), default(Js.V), WorldValue.Of(world!));
            }
            return aya;
        }

        // (the scenario as the request gives it, else as the runtime was generated with)
        Js.V Scenario(JsonObject request) => request["given"] is JsonNode given ? Js.Json.Parse(given.ToJsonString()) : Js.R.Get(Js.R.Get(Runtime(), "SCENARIOS"), (string)request["scenario"]!);

        Js.V Package(JsonObject request)
        {
            var url = (string)request["package"]!;
            var pkg = Js.R.Await(Js.R.Call(Js.R.Get(Runtime(), "readPackage"), default(Js.V), url, models.TryGetValue(url, out var model) ? model : Js.V.Null));
            models[url] = Js.R.Get(pkg, "model");
            return pkg;
        }

        string Play(JsonObject request)
        {
            var (pkg, scenario) = (Package(request), Scenario(request));
            // (on the reference World as generated, when asked, to tell the runtime's cost from the World's)
            var on = (string?)request["world"] == "reference" ? Js.R.Call(Js.R.Get(aya, "levelWorld"), default(Js.V), Js.R.Get(Js.R.Get(aya, "LEVELS"), Js.R.Get(scenario, "level"))) : asked;
            return Js.R.Str(Js.Json.Stringify(Js.R.Call(Js.R.Get(aya, "steady"), default(Js.V), Js.R.Get(aya, "GameCharacter"), pkg, on, scenario), default));
        }

        // us a World query costs: ground asked directly, and through the runtime's World value
        // us a ground query takes: through the native queries, through C#'s, a bare Godot ray, and through the JS value
        string Bench()
        {
            const int n = 20000;
            var space = GetWorld3D().DirectSpaceState;
            double Us(Action<int> ask)
            {
                var clock = System.Diagnostics.Stopwatch.StartNew();
                for (var i = 0; i < n; i++) ask(i);
                return clock.Elapsed.TotalMilliseconds * 1000 / n;
            }
            var native = new GodotWorld(space);
            var managed = new GodotWorld(space, native: false);
            var ray = new PhysicsRayQueryParameters3D();
            var ground = Js.R.Get(WorldValue.Of(world!), "ground");
            var us = new JsonObject
            {
                ["native"] = NativeQueries.Ready ? Us((i) => native.Ground(i % 97 * 0.1, i % 89 * 0.1)) : null,
                ["managed"] = Us((i) => managed.Ground(i % 97 * 0.1, i % 89 * 0.1)),
                ["ray"] = Us((i) => { ray.From = new Vector3(i % 97 * 0.1f, 1000, i % 89 * 0.1f); ray.To = ray.From - new Vector3(0, 2000, 0); space.IntersectRay(ray); }),
                ["value"] = Us((i) => Js.R.Call(ground, default(Js.V), i % 97 * 0.1, i % 89 * 0.1)),
            };
            return us.ToJsonString();
        }

        static string Error(string message) => new JsonObject { ["error"] = message }.ToJsonString();
        string Quit() { GetTree().CallDeferred(SceneTree.MethodName.Quit); return "{\"ok\":true}"; }

        // the scene laid: its path and stamp
        string? laid;

        // a GLB scene laid in place of the level, unless it is the one laid; whether it was laid
        bool Scene(JsonObject request)
        {
            var which = $"{request["path"]} {request["stamp"]}";
            if (which == laid) return false;
            Clear();
            Level.Gltf(level, (string)request["path"]!);
            laid = which;
            return true;
        }

        void Clear()
        {
            laid = null;
            foreach (var child in level.GetChildren()) { level.RemoveChild(child); child.Free(); }
        }

        void Lay(JsonArray boxes)
        {
            Clear();
            Add("ground", new Vector3(0, -GroundThickness / 2, 0), 0, new Vector3(GroundSize, GroundThickness, GroundSize), new[] { "ground" });
            foreach (var b in boxes)
            {
                var height = (float)b!["height"]!;
                Add((string)b["name"]!, new Vector3((float)b["x"]!, height / 2, (float)b["z"]!), (float?)b["yaw"] ?? 0,
                    new Vector3((float)b["width"]!, height, (float)b["depth"]!), b["tags"]?.AsArray().Select((t) => (string)t!).ToArray() ?? Array.Empty<string>());
            }
        }

        void Add(string name, Vector3 at, float yaw, Vector3 size, string[] tags) => Level.Box(level, name, at, yaw, size, tags);

        // one World query, [name, ...args], answered as the JS World answers it
        JsonNode? Query(JsonArray q)
        {
            static Vec3 V(JsonNode? n) => new((double)n![0]!, (double)n[1]!, (double)n[2]!);
            static double D(JsonNode? n) => (double)n!;
            var w = world!;
            return (string)q[0]! switch
            {
                "ground" => w.Ground(D(q[1]), D(q[2])) is double h ? JsonValue.Create(h) : null,
                "surface" => w.SurfaceAt(D(q[1]), D(q[2])) is Surface s ? new JsonObject { ["height"] = s.Height, ["id"] = s.Id, ["tags"] = Tags(s.Tags) } : null,
                "ray" => w.Ray(V(q[1]), V(q[2]), D(q[3])) is Hit hit ? new JsonObject { ["at"] = Json(hit.At), ["normal"] = Json(hit.Normal), ["tags"] = Tags(hit.Tags), ["data"] = (hit.Data as JsonNode)?.DeepClone(), ["id"] = hit.Id,
                    ["frame"] = hit.Placement is Placement p ? Json(p) : null } : null,
                "frame" => w.PlacementOf((long)D(q[1])) is Placement f ? Json(f) : null,
                "sweep" => w.Sweep(D(q[1]), V(q[2]), V(q[3])) is Contact c ? new JsonObject { ["at"] = Json(c.At), ["normal"] = Json(c.Normal) } : null,
                "markup" => new JsonArray(w.Markup(V(q[1]), D(q[2])).Select((m) => (JsonNode)new JsonObject { ["at"] = Json(m.At), ["tags"] = Tags(m.Tags), ["name"] = m.Name,
                    ["centre"] = Json(m.Centre), ["size"] = Json(m.Size), ["yaw"] = m.Yaw, ["pitch"] = m.Pitch }).ToArray()),
                "overlap" => w.Overlap(V(q[1]), V(q[2]), D(q[3]), Things(q.Count > 4 ? q[4] as JsonObject : null)) is Depth d
                    ? new JsonObject { ["depth"] = d.Amount, ["into"] = d.Into, ["at"] = Json(d.At), ["normal"] = Json(d.Normal) } : null,
                "props" => Laid(q[1]!.AsArray()),
                var name => throw new ArgumentException($"no query {name}"),
            };

            JsonNode? Laid(JsonArray props)
            {
                w.Props(props.Select((p) =>
                {
                    var (shape, turn) = (p!["shape"]!, p["rotation"]!);
                    var points = shape["points"]!.AsArray();
                    var corners = shape["triangles"]!.AsArray().Select((i) => { var k = 3 * (int)i!; return new Vec3((double)points[k]!, (double)points[k + 1]!, (double)points[k + 2]!); }).ToArray();
                    return new Prop((string)p["id"]!, (string)p["name"]!, p["tags"]!.AsArray().Select((t) => (string)t!).ToArray(), p["data"]?.DeepClone(), corners,
                        V(p["at"]), new Quat(D(turn[0]), D(turn[1]), D(turn[2]), D(turn[3])), V(p["scale"]));
                }).ToArray());
                return null;
            }

            static Thing[] Things(JsonObject? things) => things?.Select((t) => new Thing(t.Key, V(t.Value!["at"]), (double?)t.Value["yaw"] ?? 0,
                t.Value["size"] is JsonNode size ? V(size) : null)).ToArray() ?? Array.Empty<Thing>();
        }

        static JsonArray Json(Vec3 v) => new(v.X, v.Y, v.Z);
        static JsonObject Json(Placement p) => new() { ["at"] = Json(p.At), ["turn"] = new JsonArray(p.Turn.W, p.Turn.X, p.Turn.Y, p.Turn.Z) };
        static JsonArray Tags(string[] tags) => new(tags.Select((t) => (JsonNode)t).ToArray());
    }
}
