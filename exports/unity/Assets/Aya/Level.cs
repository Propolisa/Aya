// A glTF scene as Aya's exporter writes one (exports/scenes) in Unity's scene, drawn, its nodes' extras read as the World
// reads them: a node whose extras say collider gets a mesh collider of its triangles (a heightfield's grid kept too, met
// as the app meets it), and every node with extras a trigger box over its mesh, the bounds markup and overlap read
// ("solid" when it collides). Each keeps its tags and name. A model is loaded the same way, with no colliders.
#nullable enable
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Aya.Js;
using GLTFast;
using UnityEngine;

namespace Aya
{
    public static class Level
    {
        // a GLB under `parent`, drawn: its root, and each glTF node's object by index
        public static async Task<(GameObject Root, Func<uint, GameObject?> Node, ISet<GameObject> Nodes)> Load(string path, Transform parent)
        {
            var import = new GltfImport(deferAgent: new UninterruptedDeferAgent());
            if (!await import.LoadFile(path)) throw new IOException($"{path}: glTFast could not load it");
            var root = new GameObject(Path.GetFileNameWithoutExtension(path));
            root.transform.SetParent(parent, false);
            var nodes = new Nodes(import, root.transform);
            if (!await import.InstantiateMainSceneAsync(nodes)) throw new IOException($"{path}: glTFast could not lay out its scene");
            return (root, nodes.Of, nodes.All);
        }

        // glTFast's instantiator, its node objects kept by index
        sealed class Nodes : GameObjectInstantiator
        {
            public Nodes(IGltfReadable gltf, Transform parent) : base(gltf, parent) { }
            public GameObject? Of(uint index) => m_Nodes.TryGetValue(index, out var o) ? o : null;
            public ISet<GameObject> All => new HashSet<GameObject>(m_Nodes.Values);
        }

        public static async Task<GameObject> Gltf(string path, Transform parent)
        {
            var (root, node, all) = await Load(path, parent);
            var json = Js.Json.Parse(GlbJson(path));
            var nodes = R.Iter(R.Get(json, "nodes")).ToArray();
            for (var i = 0; i < nodes.Length; i++)
            {
                var extras = R.Get(nodes[i], "extras");
                if (extras.IsNullish || !(node((uint)i) is GameObject o) || Shape(o, all) is not Mesh mesh) continue;
                var tags = TagsOf(R.Get(extras, "tags"));
                var mark = o.AddComponent<Marked>();
                (mark.Tags, mark.Called, mark.Solid) = (tags, R.Str(R.Get(nodes[i], "name")), R.Truthy(R.Get(extras, "collider")));
                if (mark.Solid)
                {
                    o.AddComponent<MeshCollider>().sharedMesh = mesh;
                    if (tags.Contains("ground")) o.layer = UnityWorld.GroundLayer;
                    if (!R.Get(extras, "heightfield").IsNullish) o.AddComponent<Heightfield>().Field = Heightfield(o.transform, mesh, R.Get(extras, "heightfield"));
                }
                var bounds = o.AddComponent<BoxCollider>();
                (bounds.isTrigger, bounds.center, bounds.size) = (true, mesh.bounds.center, mesh.bounds.size);
            }
            Physics.SyncTransforms();
            return root;
        }

        // a node's mesh, its primitives in one, as glTFast makes them: on the node, and any it splits off under it
        static Mesh? Shape(GameObject o, ISet<GameObject> nodes)
        {
            var filters = new[] { o.transform }.Concat(Enumerable.Range(0, o.transform.childCount).Select((k) => o.transform.GetChild(k)).Where((c) => !nodes.Contains(c.gameObject)))
                .Select((t) => t.GetComponent<MeshFilter>()).Where((f) => f != null && f.sharedMesh != null).ToArray();
            if (filters.Length <= 1) return filters.FirstOrDefault()?.sharedMesh;
            var mesh = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.CombineMeshes(filters.Select((f) => new CombineInstance { mesh = f.sharedMesh, transform = Matrix4x4.identity }).ToArray(), true, false);
            return mesh;
        }

        // the tags as the exporter writes them: a list or a comma list
        static string[] TagsOf(V tags) => tags.IsNullish ? Array.Empty<string>() : tags.IsStr
            ? R.Str(tags).Split(',').Select((t) => t.Trim()).Where((t) => t.Length > 0).ToArray() : R.Iter(tags).Select(R.Str).ToArray();

        // A ground mesh's heights as a Field over its grid ({ size: [width, depth], cells: [x, z] }), the grid's cell a step
        // along x and z from the node's place. Its rows run as Babylon's ground's, so each cell splits along its diagonal.
        static Field Heightfield(Transform node, Mesh mesh, V grid)
        {
            double width = R.Num(R.Get(R.Get(grid, "size"), 0.0)), depth = R.Num(R.Get(R.Get(grid, "size"), 1.0));
            int across = (int)R.Num(R.Get(R.Get(grid, "cells"), 0.0)), deep = (int)R.Num(R.Get(R.Get(grid, "cells"), 1.0));
            double cell = width / across;
            if (Math.Abs(depth / deep - cell) > 1e-6) throw new ArgumentException($"{node.name}: a heightfield's cells must be square");
            var centre = node.position;
            var heights = new float[(across + 1) * (deep + 1)];
            foreach (var v in mesh.vertices)
            {
                var p = node.TransformPoint(v);
                var col = (int)Math.Round((p.x - centre.x + width / 2) / cell);
                var row = (int)Math.Round((p.z - centre.z + depth / 2) / cell);
                heights[row * (across + 1) + col] = p.y;
            }
            return new Field(new Affine(new Vec3(cell, 0, 0), new Vec3(0, 1, 0), new Vec3(0, 0, cell), new Vec3(centre.x, 0, centre.z)), across + 1, deep + 1, heights, mirrored: false);
        }

        // a GLB's JSON chunk
        static string GlbJson(string path)
        {
            using var reader = new BinaryReader(File.OpenRead(path));
            if (reader.ReadUInt32() != 0x46546C67) throw new IOException($"{path}: not a GLB");
            reader.ReadUInt32();
            reader.ReadUInt32();
            var length = reader.ReadInt32();
            if (reader.ReadUInt32() != 0x4E4F534A) throw new IOException($"{path}: its first chunk is not JSON");
            return System.Text.Encoding.UTF8.GetString(reader.ReadBytes(length));
        }
    }
}
