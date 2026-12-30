// A Character's props drawn in Godot as Aya draws them (motion/props-placed.js): each a mesh made once and moved in place
// each frame, a unit shape (motion/shapes.js, the runtime's SHAPES), a tube or a line through its points, a text facing
// the view, pieces of the Character's model (GodotGeometry.Piece) or a model file its package carries (propFile). Aya's
// axes cross to Godot's by x (GodotCamera.Crossed): a shape's points cross with them and keep their triangles' order, as
// Godot's front faces wind the other way.
#nullable enable
using System.Collections.Generic;
using Aya.Api;
using Aya.Js;
using Godot;

namespace Aya
{
    public sealed class GodotProps
    {
        // (a tube's sides around its path)
        const int SIDES = 6;
        readonly Node3D root;
        readonly Dictionary<string, (string Asset, Node3D Node)> shown = new();
        readonly Dictionary<string, Mesh> shapes = new();
        readonly Dictionary<string, StandardMaterial3D> materials = new();
        readonly Dictionary<string, Node3D?> models = new();
        readonly string package;
        readonly GodotGeometry? geometry;

        // package: the folder its package is read from; geometry: its Body's, which draws its model's pieces
        public GodotProps(Node parent, string package, GodotGeometry? geometry)
        {
            parent.AddChild(root = new Node3D { Name = "Props" });
            (this.package, this.geometry) = (package, geometry);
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
                    if (held.Node is not null) held.Node.QueueFree();
                    var made = Made(prop.Asset, prop);
                    if (made is null) continue;
                    root.AddChild(made);
                    shown[key] = held = (asset, made);
                }
                if (asset is "tube" or "line") { Path((MeshInstance3D)held.Node, asset, placed.Points, prop.Radius ?? 0.01, prop.Colour); continue; }
                var t = placed.Turn;
                var at = GodotCamera.Crossed(placed.At);
                var turn = new Quaternion((float)t.X, (float)-t.Y, (float)-t.Z, (float)t.W);
                var scale = new Vector3((float)placed.Scale.X, (float)placed.Scale.Y, (float)placed.Scale.Z);
                held.Node.Transform = new Transform3D(new Basis(turn).Scaled(scale), at);
                if (held.Node is Label3D label) label.Text = prop.Text ?? "";
            }
            foreach (var key in new List<string>(shown.Keys))
                if (!given.Contains(key)) { shown[key].Node.QueueFree(); shown.Remove(key); }
        }

        // its node: a unit shape, a path's mesh drawn anew each frame, or a text
        Node3D? Made(string asset, Api.Prop prop)
        {
            if (asset is "tube" or "line") return new MeshInstance3D { Mesh = new ImmediateMesh(), CastShadow = GeometryInstance3D.ShadowCastingSetting.On };
            if (asset == "text") return new Label3D { Billboard = BaseMaterial3D.BillboardModeEnum.Enabled, FontSize = 48, PixelSize = 0.004f, Modulate = Colour(prop.Colour ?? "#ffffff"), NoDepthTest = true };
            if (asset == "piece") return geometry?.Piece(prop) is { } piece ? new MeshInstance3D { Mesh = piece.Mesh, MaterialOverride = piece.Material } : null;
            if (Shape(asset) is { } mesh) return new MeshInstance3D { Mesh = mesh, MaterialOverride = Material(prop.Colour) };
            return Model(asset)?.Duplicate() as Node3D;
        }

        // a model file its package carries, read once; none where it carries none
        Node3D? Model(string asset)
        {
            if (models.TryGetValue(asset, out var model)) return model;
            var file = System.IO.Path.Combine(package, R.Str(R.Call(R.Get(Runtime.Module, "propFile"), default(V), asset)));
            var (gltf, state) = (new GltfDocument(), new GltfState());
            if (!System.IO.File.Exists(file) || gltf.AppendFromFile(file, state) != Error.Ok) { GD.PushWarning($"prop {asset}: not in its package"); return models[asset] = null; }
            return models[asset] = (Node3D)gltf.GenerateScene(state);
        }

        // a unit shape's mesh, made once from the runtime's points and triangles
        Mesh? Shape(string asset)
        {
            if (shapes.TryGetValue(asset, out var mesh)) return mesh;
            var shape = R.Get(R.Get(Runtime.Module, "SHAPES"), asset);
            if (shape.IsNullish) return null;
            V points = R.Get(shape, "points"), triangles = R.Get(shape, "triangles");
            var at = new Vector3[((JsArray)points.O).Length / 3];
            for (var i = 0; i < at.Length; i++) at[i] = GodotCamera.Crossed(new Vec3(R.Num(R.Get(points, 3d * i)), R.Num(R.Get(points, 3d * i + 1)), R.Num(R.Get(points, 3d * i + 2))));
            var tool = new SurfaceTool();
            tool.Begin(Mesh.PrimitiveType.Triangles);
            var n = ((JsArray)triangles.O).Length;
            for (var k = 0; k < n; k++) tool.AddVertex(at[(int)R.Num(R.Get(triangles, (double)k))]);
            tool.GenerateNormals();
            return shapes[asset] = tool.Commit();
        }

        // a tube's sides or a line's strip through its points, in the world
        void Path(MeshInstance3D node, string asset, Vec3List points, double radius, string? colour)
        {
            var mesh = (ImmediateMesh)node.Mesh;
            mesh.ClearSurfaces();
            var path = new Vector3[points.Count];
            for (var i = 0; i < path.Length; i++) path[i] = GodotCamera.Crossed(points[i]);
            if (path.Length < 2) return;
            if (asset == "line")
            {
                mesh.SurfaceBegin(Mesh.PrimitiveType.LineStrip, Unlit(colour));
                foreach (var p in path) mesh.SurfaceAddVertex(p);
                mesh.SurfaceEnd();
                return;
            }
            mesh.SurfaceBegin(Mesh.PrimitiveType.Triangles, Material(colour));
            var rings = new Vector3[path.Length, SIDES];
            var normals = new Vector3[path.Length, SIDES];
            for (var i = 0; i < path.Length; i++)
            {
                var along = (path[System.Math.Min(i + 1, path.Length - 1)] - path[System.Math.Max(i - 1, 0)]).Normalized();
                var side = (Mathf.Abs(along.Y) < 0.9f ? Vector3.Up : Vector3.Right).Cross(along).Normalized();
                var up = along.Cross(side);
                for (var s = 0; s < SIDES; s++)
                {
                    var a = Mathf.Tau * s / SIDES;
                    normals[i, s] = side * Mathf.Cos(a) + up * Mathf.Sin(a);
                    rings[i, s] = path[i] + normals[i, s] * (float)radius;
                }
            }
            for (var i = 0; i + 1 < path.Length; i++)
                for (var s = 0; s < SIDES; s++)
                {
                    var o = (s + 1) % SIDES;
                    foreach (var (r, q) in new[] { (i, s), (i + 1, s), (i + 1, o), (i, s), (i + 1, o), (i, o) })
                    {
                        mesh.SurfaceSetNormal(normals[r, q]);
                        mesh.SurfaceAddVertex(rings[r, q]);
                    }
                }
            mesh.SurfaceEnd();
        }

        StandardMaterial3D Material(string? colour) => Lit(colour ?? "#888888", false);
        StandardMaterial3D Unlit(string? colour) => Lit(colour ?? "#ffffff", true);

        // (a colour's material, one each, seen from both sides as a prop's winding is the host's)
        StandardMaterial3D Lit(string colour, bool unlit)
        {
            var name = unlit ? colour + " unlit" : colour;
            if (materials.TryGetValue(name, out var m)) return m;
            return materials[name] = new StandardMaterial3D { AlbedoColor = Colour(colour), CullMode = BaseMaterial3D.CullModeEnum.Disabled, Roughness = 0.8f, ShadingMode = unlit ? BaseMaterial3D.ShadingModeEnum.Unshaded : BaseMaterial3D.ShadingModeEnum.PerPixel };
        }

        static Color Colour(string hex) => Color.FromHtml(hex.Length > 7 ? hex[..7] : hex);
    }
}
