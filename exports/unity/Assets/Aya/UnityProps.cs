// A Character's props drawn in Unity as Aya draws them (motion/props-placed.js): each a mesh made once and moved in place
// each frame, a unit shape (motion/shapes.js, the runtime's SHAPES) in its colour lit as the model's own material, a tube
// or a line through its points, a text facing the view, pieces of the Character's model (UnityGeometry.Piece) or a model
// file its package carries (propFile), loaded by glTFast. Unity's axes are Aya's, and its front faces wind as Babylon's,
// so shapes go as they are.
#nullable enable
using System.Collections.Generic;
using Aya.Api;
using Aya.Js;
using UnityEngine;

namespace Aya
{
    public sealed class UnityProps
    {
        // (a tube's sides around its path)
        const int SIDES = 6;
        readonly Transform root;
        readonly Material like;
        readonly Dictionary<string, (string Asset, GameObject Node)> shown = new();
        readonly Dictionary<string, Mesh> shapes = new();
        readonly Dictionary<string, Material> materials = new();
        readonly Dictionary<string, System.Threading.Tasks.Task<GameObject?>> models = new();
        readonly string package;
        readonly UnityGeometry? geometry;

        // like: the model's material, which a prop's takes its shading from; package: the folder its package is read from;
        // geometry: its Body's, which draws its model's pieces
        public UnityProps(Material like, string package, UnityGeometry? geometry)
        {
            (this.like, this.package, this.geometry) = (like, package, geometry);
            root = new GameObject("Props").transform;
        }

        public void Draw(PlacedPropList props)
        {
            var given = new HashSet<string>();
            foreach (var placed in props)
            {
                var prop = placed.Prop;
                var asset = prop.Asset == "piece" ? $"piece {string.Join(' ', prop.Pieces)} {prop.Stretch}" : prop.Asset;
                var key = R.Str(placed.Key);
                given.Add(key);
                if (!shown.TryGetValue(key, out var held) || held.Asset != asset)
                {
                    if (held.Node != null) Object.Destroy(held.Node);
                    var made = Made(prop.Asset, prop);
                    if (made == null) continue;
                    made.transform.SetParent(root, false);
                    shown[key] = held = (asset, made);
                }
                if (asset is "tube" or "line") { Path(held.Node, asset, placed.Points, prop.Radius ?? 0.01); continue; }
                var t = placed.Turn;
                held.Node.transform.SetPositionAndRotation(Of(placed.At), new Quaternion((float)t.X, (float)t.Y, (float)t.Z, (float)t.W));
                held.Node.transform.localScale = Of(placed.Scale);
                if (held.Node.GetComponent<TextMesh>() is TextMesh text)
                {
                    text.text = prop.Text ?? "";
                    if (Camera.main is Camera eye) held.Node.transform.rotation = eye.transform.rotation;
                }
            }
            foreach (var key in new List<string>(shown.Keys))
                if (!given.Contains(key)) { Object.Destroy(shown[key].Node); shown.Remove(key); }
        }

        // its object: a unit shape, a path's mesh or line drawn anew each frame, or a text
        GameObject? Made(string asset, Api.Prop prop)
        {
            var node = new GameObject("prop");
            if (asset == "line")
            {
                var line = node.AddComponent<LineRenderer>();
                line.widthMultiplier = 0.004f;
                line.material = Material(prop.Colour ?? "#ffffff");
                return node;
            }
            if (asset == "text")
            {
                var text = node.AddComponent<TextMesh>();
                (text.anchor, text.characterSize, text.fontSize, text.color) = (TextAnchor.MiddleCenter, 0.02f, 64, Colour(prop.Colour ?? "#ffffff"));
                return node;
            }
            if (asset == "piece")
            {
                if (geometry?.Piece(prop) is not { } piece) { Object.Destroy(node); return null; }
                node.AddComponent<MeshFilter>().sharedMesh = piece.Mesh;
                node.AddComponent<MeshRenderer>().sharedMaterial = piece.Material;
                return node;
            }
            var mesh = asset == "tube" ? new Mesh() : Shape(asset);
            if (mesh == null) { Model(asset, node.transform); return node; }
            node.AddComponent<MeshFilter>().sharedMesh = mesh;
            node.AddComponent<MeshRenderer>().sharedMaterial = Material(prop.Colour ?? "#888888");
            return node;
        }

        // a model file its package carries, loaded once and copied under `node` once loaded; nothing where it carries none
        async void Model(string asset, Transform node)
        {
            if (!models.TryGetValue(asset, out var loading)) models[asset] = loading = Loaded(asset);
            if (await loading is GameObject model && node != null) Object.Instantiate(model, node, false).SetActive(true);
        }
        async System.Threading.Tasks.Task<GameObject?> Loaded(string asset)
        {
            var file = System.IO.Path.Combine(package, R.Str(R.Call(R.Get(Runtime.Module, "propFile"), default(V), asset)));
            if (!System.IO.File.Exists(file)) { Debug.LogWarning($"prop {asset}: not in its package"); return null; }
            var (model, _, _) = await Level.Load(file, root);
            model.SetActive(false);
            return model;
        }

        // a unit shape's mesh, made once from the runtime's points and triangles
        Mesh? Shape(string asset)
        {
            if (shapes.TryGetValue(asset, out var mesh)) return mesh;
            var shape = R.Get(R.Get(Runtime.Module, "SHAPES"), asset);
            if (shape.IsNullish) return null;
            V points = R.Get(shape, "points"), triangles = R.Get(shape, "triangles");
            var at = new Vector3[((JsArray)points.O).Length / 3];
            for (var i = 0; i < at.Length; i++) at[i] = new Vector3((float)R.Num(R.Get(points, 3d * i)), (float)R.Num(R.Get(points, 3d * i + 1)), (float)R.Num(R.Get(points, 3d * i + 2)));
            var corners = new int[((JsArray)triangles.O).Length];
            for (var k = 0; k < corners.Length; k++) corners[k] = (int)R.Num(R.Get(triangles, (double)k));
            mesh = new Mesh { vertices = at, triangles = corners };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return shapes[asset] = mesh;
        }

        // a tube's sides or a line through its points, in the world
        static void Path(GameObject node, string asset, Vec3List points, double radius)
        {
            var path = new Vector3[points.Count];
            for (var i = 0; i < path.Length; i++) path[i] = Of(points[i]);
            if (asset == "line")
            {
                var line = node.GetComponent<LineRenderer>();
                line.positionCount = path.Length;
                line.SetPositions(path);
                return;
            }
            var mesh = node.GetComponent<MeshFilter>().sharedMesh;
            mesh.Clear();
            if (path.Length < 2) return;
            var vertices = new Vector3[path.Length * SIDES];
            var normals = new Vector3[vertices.Length];
            for (var i = 0; i < path.Length; i++)
            {
                var along = (path[Mathf.Min(i + 1, path.Length - 1)] - path[Mathf.Max(i - 1, 0)]).normalized;
                var side = Vector3.Cross(Mathf.Abs(along.y) < 0.9f ? Vector3.up : Vector3.right, along).normalized;
                var up = Vector3.Cross(along, side);
                for (var s = 0; s < SIDES; s++)
                {
                    var a = 2 * Mathf.PI * s / SIDES;
                    normals[i * SIDES + s] = side * Mathf.Cos(a) + up * Mathf.Sin(a);
                    vertices[i * SIDES + s] = path[i] + normals[i * SIDES + s] * (float)radius;
                }
            }
            var corners = new List<int>();
            for (var i = 0; i + 1 < path.Length; i++)
                for (var s = 0; s < SIDES; s++)
                {
                    int a = i * SIDES + s, b = i * SIDES + (s + 1) % SIDES, c = a + SIDES, d = b + SIDES;
                    corners.AddRange(new[] { a, c, d, a, d, b });
                }
            mesh.vertices = vertices;
            mesh.normals = normals;
            mesh.SetTriangles(corners, 0);
            mesh.RecalculateBounds();
        }

        // (a colour's material, one each, the model's own shading with no maps, seen from both sides as a prop's winding is the host's)
        Material Material(string colour)
        {
            if (materials.TryGetValue(colour, out var m)) return m;
            m = new Material(like) { mainTexture = null, color = Colour(colour) };
            if (m.HasProperty("_Cull")) m.SetFloat("_Cull", 0);
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", Colour(colour));
            return materials[colour] = m;
        }

        static Color Colour(string hex) => ColorUtility.TryParseHtmlString(hex.Length > 7 ? hex[..7] : hex, out var c) ? c : Color.grey;
        static Vector3 Of(Vec3 v) => new((float)v.X, (float)v.Y, (float)v.Z);
    }
}
