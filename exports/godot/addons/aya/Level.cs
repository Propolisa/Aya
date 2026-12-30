// A level in Godot's scene: boxes, each a static body standing on its base with its tags (World markup), drawn or not;
// or a glTF scene as Aya's exporter writes one (exports/scenes), its nodes' extras read as the World reads them
#nullable enable
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Aya
{
    public static class Level
    {
        public static StaticBody3D Box(Node3D parent, string name, Vector3 at, float yaw, Vector3 size, string[] tags, Material? look = null)
        {
            var body = new StaticBody3D { Name = name.Replace('.', '_'), Position = at, Rotation = new Vector3(0, yaw, 0) };
            body.SetMeta("tags", tags);
            body.SetMeta("name", name);
            body.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = size } });
            if (look is not null) body.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = size, Material = look } });
            parent.AddChild(body);
            return body;
        }

        // (the collision layer a ground collider is on besides the first, so the terrain under a point is asked alone)
        public const uint GroundLayer = 2;

        // A glTF scene added to `parent`, drawn. A node whose extras say collider gets a static body: a heightfield's grid
        // as a HeightMapShape3D of its heights, any other mesh as its triangles. Every node with extras gets an Area3D box
        // over its mesh, the bounds markup and overlap read ("solid" when it collides). Each keeps its tags and name.
        public static Node3D Gltf(Node3D parent, string path)
        {
            var state = new GltfState();
            // (its meshes uncompressed, so their points are the file's floats: compressed, a 1.7 m box's top moved 2e-5 m)
            if (new GltfDocument().AppendFromFile(path, state, (uint)GltfDocument.ImportFlags.ForceDisableMeshCompression) is var error && error != Error.Ok) throw new System.IO.IOException($"{path}: {error}");
            var scene = (Node3D)new GltfDocument().GenerateScene(state);
            parent.AddChild(scene);
            var nodes = state.GetNodes();
            for (var i = 0; i < nodes.Count; i++)
            {
                if (Drawn(scene.GetNodeOrNull(nodes[i].GetSceneNodePath(state))) is not MeshInstance3D mesh || !mesh.HasMeta("extras")) continue;
                var extras = mesh.GetMeta("extras").AsGodotDictionary();
                var tags = GodotWorld.TagsOf(mesh);
                var collider = extras.TryGetValue("collider", out var c) && c.AsBool();
                if (collider)
                {
                    var body = Marked(new StaticBody3D { Name = "collider" }, tags, nodes[i].OriginalName);
                    if (tags.Contains("ground")) body.CollisionLayer |= GroundLayer;
                    body.AddChild(extras.TryGetValue("heightfield", out var grid) ? Heightfield(mesh, grid.AsGodotDictionary()) : new CollisionShape3D { Shape = Triangles(mesh.Mesh) });
                    mesh.AddChild(body);
                }
                var aabb = mesh.GetAabb();
                var bounds = Marked(new Area3D { Name = "bounds", Monitoring = false }, tags, nodes[i].OriginalName);
                if (collider) bounds.SetMeta("solid", true);
                bounds.AddChild(new CollisionShape3D { Position = aabb.GetCenter(), Shape = new BoxShape3D { Size = aabb.Size } });
                mesh.AddChild(bounds);
            }
            return scene;
        }

        // a node as a scene draws it: an importer's mesh node (as the glTF importer makes them outside an export) replaced
        // by a MeshInstance3D of its mesh
        // a glTF node as drawn at runtime: an imported mesh made a mesh instance, its skin kept
        public static Node? Drawn(Node? node)
        {
            if (node is not ImporterMeshInstance3D imported) return node;
            // (its surfaces uncompressed, so its points are the file's floats)
            var surfaces = new ArrayMesh();
            for (var i = 0; i < imported.Mesh.GetSurfaceCount(); i++)
            {
                surfaces.AddSurfaceFromArrays(imported.Mesh.GetSurfacePrimitiveType(i), imported.Mesh.GetSurfaceArrays(i));
                surfaces.SurfaceSetMaterial(i, imported.Mesh.GetSurfaceMaterial(i));
            }
            var mesh = new MeshInstance3D { Name = imported.Name, Transform = imported.Transform, Mesh = surfaces, Skin = imported.Skin, Skeleton = imported.SkeletonPath };
            foreach (var key in imported.GetMetaList()) mesh.SetMeta(key, imported.GetMeta(key));
            imported.ReplaceBy(mesh);
            imported.QueueFree();
            return mesh;
        }

        // a mesh's triangles, met from either side as the World meets them, from its arrays (Mesh.GetFaces reads them back
        // from the renderer, which moved a 1.7 m box's top by 2e-5 m)
        static ConcavePolygonShape3D Triangles(Mesh mesh)
        {
            var faces = new List<Vector3>();
            for (var s = 0; s < mesh.GetSurfaceCount(); s++)
            {
                var arrays = mesh.SurfaceGetArrays(s);
                var points = arrays[(int)Mesh.ArrayType.Vertex].AsVector3Array();
                var indices = arrays[(int)Mesh.ArrayType.Index].AsInt32Array();
                faces.AddRange(indices.Length > 0 ? indices.Select((i) => points[i]) : points);
            }
            return new ConcavePolygonShape3D { Data = faces.ToArray(), BackfaceCollision = true };
        }

        public static T Marked<T>(T o, string[] tags, string name) where T : Node
        {
            o.SetMeta("tags", tags);
            o.SetMeta("name", name);
            return o;
        }

        // a ground mesh's heights as a HeightMapShape3D over its grid ({ size: [width, depth], cells: [x, z] }), the shape
        // scaled by the grid's cell (its heights by its inverse). Godot splits each cell along the other diagonal from the
        // mesh's (glTF's x is Babylon's mirrored), so the shape is turned a quarter about y, its rows the mesh's columns.
        static CollisionShape3D Heightfield(MeshInstance3D mesh, Godot.Collections.Dictionary grid)
        {
            var size = grid["size"].AsFloat32Array();
            var cells = grid["cells"].AsInt32Array();
            var cell = size[0] / cells[0];
            if (System.Math.Abs(size[1] / cells[1] - cell) > 1e-6) throw new System.ArgumentException($"{mesh.Name}: a heightfield's cells must be square");
            // (turned a quarter, the shape's x runs along the mesh's -z and its z along the mesh's x)
            int across = cells[1] + 1, deep = cells[0] + 1;
            var heights = new float[across * deep];
            foreach (var p in mesh.Mesh.SurfaceGetArrays(0)[(int)Mesh.ArrayType.Vertex].AsVector3Array())
            {
                var col = (int)System.Math.Round((size[1] / 2 - p.Z) / cell);
                var row = (int)System.Math.Round((p.X + size[0] / 2) / cell);
                heights[row * across + col] = p.Y / cell;
            }
            return new CollisionShape3D
            {
                Transform = new Transform3D(new Basis(Vector3.Up, Mathf.Pi / 2).Scaled(Vector3.One * cell), Vector3.Zero),
                Shape = new HeightMapShape3D { MapWidth = across, MapDepth = deep, MapData = heights },
            };
        }
    }
}
