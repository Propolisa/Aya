// The equivalence server as Godot's (exports/godot/harness/EquivalenceServer.cs), in a Unity player built with IL2CPP and
// run in batch mode: requests on a local port, one JSON object a line, each answered with one line. level lays boxes on
// flat ground, scene a GLB scene (kept while its stamp is the same), play a standard scenario on what is laid.
// Unity's axes are the runtime's, so the World is handed over as it is. exports/equivalence/unity.mjs builds and runs it.
#nullable enable
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using Aya.Js;
using UnityEngine;

namespace Aya
{
    public sealed class Equivalence : MonoBehaviour
    {
        // (m the ground's thickness and size, as Godot's)
        const float GroundThickness = 2e-5f, GroundSize = 200;

        readonly BlockingCollection<(V Request, BlockingCollection<string> Reply)> requests = new();
        readonly Dictionary<string, V> models = new();
        Transform level = null!;
        UnityWorld world = null!;
        V asked;
        (Task Laying, V Request, BlockingCollection<string> Reply)? waiting;
        string? laid;

        void Start()
        {
            level = new GameObject("Level").transform;
            world = new UnityWorld(transform);
            asked = WorldValue.Of(world);
            var port = int.Parse(Environment.GetCommandLineArgs().FirstOrDefault((a) => a.StartsWith("--port="))?[7..] ?? "6768");
            var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            new Thread(() => { while (true) Serve(listener.AcceptTcpClient()); }) { IsBackground = true }.Start();
            Debug.Log($"aya equivalence server on {port}");
        }

        void Serve(TcpClient client)
        {
            using var stream = client.GetStream();
            using var reader = new StreamReader(stream);
            using var writer = new StreamWriter(stream) { AutoFlush = true, NewLine = "\n" };
            try
            {
                for (string? line; (line = reader.ReadLine()) is not null;)
                {
                    var reply = new BlockingCollection<string>();
                    requests.Add((Json.Parse(line), reply));
                    writer.WriteLine(reply.Take());
                }
            }
            catch (IOException) { }
        }

        // requests answered on the main thread, a scene's once it is laid
        void Update()
        {
            if (waiting is var (laying, held, heldReply) && laying.IsCompleted)
            {
                waiting = null;
                heldReply.Add(laying.Exception is { } e ? Error(e.InnerException?.Message ?? e.Message) : Answer(held));
            }
            while (waiting is null && requests.TryTake(out var r))
            {
                if (Op(r.Request) == "scene" && Scene(r.Request) is Task t) waiting = (t, r.Request, r.Reply);
                else r.Reply.Add(Answer(r.Request));
            }
        }

        static string Op(V request) => R.Str(R.Get(request, "op"));

        string Answer(V request)
        {
            try
            {
                return Op(request) switch
                {
                    "level" => Lay(R.Get(request, "boxes")),
                    "scene" => "{\"ok\":true}",
                    "play" => Play(request),
                    "quit" => Quit(),
                    var op => Error($"no op {op}"),
                };
            }
            catch (Exception e) { return Error(e.Message); }
        }

        static V Aya => Api.Runtime.Module;

        string Play(V request)
        {
            var url = R.Str(R.Get(request, "package"));
            var pkg = R.Await(R.Call(R.Get(Aya, "readPackage"), default(V), url, models.TryGetValue(url, out var model) ? model : V.Null));
            models[url] = R.Get(pkg, "model");
            var scenario = R.Get(request, "given");
            if (scenario.IsNullish) scenario = R.Get(R.Get(Aya, "SCENARIOS"), R.Str(R.Get(request, "scenario")));
            return R.Str(Json.Stringify(R.Call(R.Get(Aya, "steady"), default(V), R.Get(Aya, "GameCharacter"), pkg, asked, scenario), default));
        }

        static string Error(string message) => R.Str(Json.Stringify(R.Obj(new[] { "error" }, new V[] { message }), default));
        static string Quit() { Application.Quit(); return "{\"ok\":true}"; }

        void Clear()
        {
            laid = null;
            foreach (Transform child in level.Cast<Transform>().ToArray()) DestroyImmediate(child.gameObject);
        }

        // a GLB scene laid in place of the level, unless it is the one laid: the task laying it, or null
        Task? Scene(V request)
        {
            var which = $"{R.Str(R.Get(request, "path"))} {R.Str(R.Get(request, "stamp"))}";
            if (which == laid) return null;
            Clear();
            laid = which;
            return Level.Gltf(R.Str(R.Get(request, "path")), level);
        }

        string Lay(V boxes)
        {
            Clear();
            Box("ground", new Vector3(0, -GroundThickness / 2, 0), 0, new Vector3(GroundSize, GroundThickness, GroundSize), new[] { "ground" });
            foreach (var b in R.Iter(boxes))
            {
                var height = (float)R.Num(R.Get(b, "height"));
                var tags = R.Get(b, "tags");
                Box(R.Str(R.Get(b, "name")), new Vector3((float)R.Num(R.Get(b, "x")), height / 2, (float)R.Num(R.Get(b, "z"))), R.Get(b, "yaw").IsNullish ? 0 : (float)R.Num(R.Get(b, "yaw")),
                    new Vector3((float)R.Num(R.Get(b, "width")), height, (float)R.Num(R.Get(b, "depth"))), tags.IsNullish ? Array.Empty<string>() : R.Iter(tags).Select(R.Str).ToArray());
            }
            Physics.SyncTransforms();
            return "{\"ok\":true}";
        }

        // a box standing on its base, turned yaw (rad) about y as Babylon turns one, with its tags
        void Box(string name, Vector3 at, float yaw, Vector3 size, string[] tags)
        {
            var body = new GameObject(name);
            body.transform.SetParent(level, false);
            body.transform.SetPositionAndRotation(at, Quaternion.Euler(0, yaw * Mathf.Rad2Deg, 0));
            body.AddComponent<BoxCollider>().size = size;
            var mark = body.AddComponent<Marked>();
            (mark.Tags, mark.Called, mark.Solid) = (tags, name, true);
            if (tags.Contains("ground")) body.layer = UnityWorld.GroundLayer;
        }
    }
}
