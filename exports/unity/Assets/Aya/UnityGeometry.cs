// A Character's Body geometry on a model glTFast made (BodyGeometry): its cloth and braids simulated on the Device its
// project sets, each drawn as a mesh of its own in its mesh's material, the region it takes left out of that mesh. A
// cloth its store draws is its submesh of the store's drawn mesh (ClothMesh), placed at its Body's origin. Unity's axes are the runtime's engine axes and glTFast's meshes face as its own do, so nothing crosses.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using Aya.Api;
using Aya.Js;
using UnityEngine;

namespace Aya
{
    public sealed class UnityGeometry
    {
        // (made once its meshes are read, a mesh a step)
        BodyGeometry geometry = null!;
        readonly List<BodyGeometry.Mesh> given = new();
        readonly Character character;
        readonly SkinnedMeshRenderer[] skins;
        // (its parts, once its Body is built, and each its store drew at the last step, null where drawn here)
        (Mesh Mesh, MeshRenderer Renderer)[] parts = Array.Empty<(Mesh, MeshRenderer)>();
        BodyGeometry.Stored?[] stored = Array.Empty<BodyGeometry.Stored?>();
        bool built;
        // (one store each for the GPU and the CPU, shared by every Character of the game: their cloth steps in one store's dispatches)
        static ComputeStore? store;
        static BurstStore? cpu;
        static int users;
        // (glTFast negates glTF's X, flips its V and winds its triangles the other way)
        static readonly BodyGeometry.Imported IMPORTED = new(true, true, true);

        /** Its GPU a compute store where Unity has compute shaders, and its CPU Burst's, for the project's Device to choose. Its Body is made by Build. */
        public UnityGeometry(Character character, Transform model)
        {
            skins = model.GetComponentsInChildren<SkinnedMeshRenderer>(true).Where((r) => r.sharedMesh != null && r.bones.Length > 0).ToArray();
            if (users++ == 0) (cpu, store) = (new BurstStore { Drawn = new BurstDraw(true) }, SystemInfo.supportsComputeShaders ? Gpu() : null);
            this.character = character;
        }

        // (a GPU store that cannot be made leaves the cloth on the CPU, saying why, as a GPU lost mid-play does)
        static ComputeStore? Gpu()
        {
            try
            {
                var gpu = new ComputeStore();
                gpu.Drawn = new ComputeDraw(gpu, true);
                return gpu;
            }
            catch (Exception e)
            {
                Debug.LogError($"Aya cloth on the CPU, the GPU store failed: {e.Message}");
                return null;
            }
        }

        /** At most `ms` more of its Body made (all of it where not given), as a game spreads it over frames while its Character waits hidden; whether any is left. */
        public bool Build(double ms = double.PositiveInfinity)
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            for (; geometry is null && watch.Elapsed.TotalMilliseconds <= ms; )
                if (given.Count < skins.Length) given.Add(MeshOf(BodyGeometry.ModelOf(character), skins[given.Count]));
                else geometry = new BodyGeometry(character, given, IMPORTED, store, cpu);
            if (geometry is null) return true;
            // (once its entries are made, its parts' meshes a step at a time, while its pool's store is still being made)
            while (!built && geometry.PartsMade && watch.Elapsed.TotalMilliseconds <= ms)
            {
                (making ??= new Queue<Action>(Made())).Dequeue()();
                built = making.Count == 0;
            }
            return watch.Elapsed.TotalMilliseconds > ms || geometry.Build(ms - watch.Elapsed.TotalMilliseconds) || !built;
        }
        Queue<Action>? making;

        // its parts' meshes, once its entries are made: a mesh cut or a part's mesh a step
        IEnumerable<Action> Made()
        {
            foreach (var r in skins) yield return () => { if (geometry.Left(r.name) is { } left) LeaveOut(r, left); };
            var all = geometry.Parts;
            parts = new (Mesh, MeshRenderer)[all.Length];
            stored = new BodyGeometry.Stored?[all.Length];
            for (var k = 0; k < all.Length; k++)
            {
                var at = k;
                yield return () => parts[at] = PartOf(all[at]);
            }
        }

        (Mesh, MeshRenderer) PartOf(BodyGeometry.Part p)
        {
            var source = skins.First((r) => r.name == p.Mesh);
            var mesh = new Mesh { name = $"{p.Mesh} {p.Name}", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.MarkDynamic();
            mesh.SetVertices(new Vector3[p.Vertices]);
            mesh.SetNormals(new Vector3[p.Vertices]);
            if (p.Uvs is { } uv) mesh.SetUVs(0, Enumerable.Range(0, p.Vertices).Select((i) => new Vector2(uv[2 * i], uv[2 * i + 1])).ToArray());
            mesh.SetTriangles(p.Indices, 0);
            var part = new GameObject(mesh.name);
            part.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = part.AddComponent<MeshRenderer>();
            // (shown by its first step, once its Character is)
            renderer.enabled = false;
            renderer.sharedMaterial = p.Colour != "" ? Hair(source.sharedMaterial, p.Colour) : p.Albedo is { } albedo ? Look(source.sharedMaterial, albedo, p.Normal) : source.sharedMaterial;
            (renderer.shadowCastingMode, renderer.receiveShadows, part.layer) = (source.shadowCastingMode, source.receiveShadows, source.gameObject.layer);
            return (mesh, renderer);
        }

        // a Wearable's look: its mesh's material with its baked maps
        static Material Look(Material own, byte[] albedo, byte[]? normal)
        {
            static Texture2D Map(byte[] png, bool linear) { var t = new Texture2D(2, 2, TextureFormat.RGBA32, true, linear); t.LoadImage(png); return t; }
            var look = new Material(own);
            look.mainTexture = Map(albedo, false);
            // (glTFast's shaders name it normalTexture, Unity's own _BumpMap)
            if (normal is not null && new[] { "normalTexture", "_BumpMap" }.FirstOrDefault(look.HasProperty) is { } map) { look.SetTexture(map, Map(normal, true)); look.EnableKeyword("_NORMALMAP"); }
            return look;
        }

        /** A frame, once the model is posed: each mesh's skin given, the Body stepped and its parts drawn in the world. */
        public void Step(double dt)
        {
            foreach (var r in skins) Write(geometry.Skin(r.name), r);
            var drawn = geometry.Step(dt);
            foreach (var (mesh, indices) in geometry.Shown()) LeaveOut(skins.First((s) => s.name == mesh), indices);
            var cloth = Drawn();
            for (var k = 0; k < parts.Length; k++)
            {
                var (mesh, renderer) = parts[k];
                stored[k] = cloth is null ? null : drawn[k].Stored;
                renderer.enabled = stored[k] is null;
                if (!renderer.enabled) continue;
                mesh.SetVertices(Vectors(drawn[k].Positions, geometry.Parts[k].Vertices));
                mesh.SetNormals(Vectors(drawn[k].Normals, geometry.Parts[k].Vertices));
                mesh.RecalculateBounds();
            }
        }

        /** Each frame: the parts its store draws, each its submesh of the drawn mesh at its Body's origin. */
        public void Show()
        {
            if (Drawn() is not { } cloth) return;
            for (var k = 0; k < parts.Length; k++)
            {
                if (stored[k] is not { } at) continue;
                var r = parts[k].Renderer;
                var origin = V(at.Origin);
                var bounds = new Bounds(origin + (V(at.Lo) + V(at.Hi)) / 2, V(at.Hi) - V(at.Lo));
                var look = new RenderParams(r.sharedMaterial) { worldBounds = bounds, shadowCastingMode = r.shadowCastingMode, receiveShadows = r.receiveShadows, layer = r.gameObject.layer };
                Graphics.RenderMesh(look, cloth, at.Part, Matrix4x4.Translate(origin));
            }
        }

        static Vector3 V(Vec3 v) => new((float)v.X, (float)v.Y, (float)v.Z);

        // the drawn mesh of the store the pool is on
        static Mesh? Drawn() => store is { Drawing: true, Drawn: ComputeDraw gpu } ? gpu.Mesh : cpu is { Drawing: true, Drawn: BurstDraw burst } ? burst.Mesh : null;

        /** What it runs on and what a frame costs. */
        public string Run => geometry?.Run ?? "";

        /** An entry's values changed live (BodyGeometry.Edit). */
        public void Edit(string name, IReadOnlyDictionary<string, double>? settings = null, IReadOnlyDictionary<string, double>? fabric = null) => geometry?.Edit(name, settings, fabric);

        public void Destroy()
        {
            geometry?.Drop();
            if (--users == 0) { store?.Destroy(); cpu?.Destroy(); }
        }

        static Vector3[] Vectors(float[] a, int n)
        {
            var o = new Vector3[n];
            for (var i = 0; i < n; i++) o[i] = new Vector3(a[3 * i], a[3 * i + 1], a[3 * i + 2]);
            return o;
        }

        // (read once a model's mesh: every Character of the same model shares it, and its cloth's asset with it)
        static readonly Dictionary<string, BodyGeometry.Mesh> readMeshes = new();
        static BodyGeometry.Mesh MeshOf(string model, SkinnedMeshRenderer r)
        {
            var key = $"{model}/{r.name}";
            if (!readMeshes.TryGetValue(key, out var mesh) || mesh.Positions.Length != 3 * r.sharedMesh.vertexCount || mesh.Bones != r.bones.Length) readMeshes[key] = mesh = Read(r);
            return mesh;
        }

        // a mesh as the runtime reads it: 4 joints and weights a vertex, its first submesh's triangles
        static BodyGeometry.Mesh Read(SkinnedMeshRenderer r)
        {
            var m = r.sharedMesh;
            float[] Flat(Vector3[] v) => v.SelectMany((p) => new[] { p.x, p.y, p.z }).ToArray();
            var w = m.boneWeights;
            var joints = w.SelectMany((b) => new float[] { b.boneIndex0, b.boneIndex1, b.boneIndex2, b.boneIndex3 }).ToArray();
            var weights = w.SelectMany((b) => new[] { b.weight0, b.weight1, b.weight2, b.weight3 }).ToArray();
            var uvs = m.uv;
            return new BodyGeometry.Mesh(r.name, Flat(m.vertices), Flat(m.normals), m.GetTriangles(0), joints, weights, uvs.Length == m.vertexCount ? uvs.SelectMany((u) => new[] { u.x, u.y }).ToArray() : null, r.bones.Length, false, r.bones.Select((b) => b != null ? b.name : "").ToArray());
        }

        // each joint's skin, bind space to the world, column-major: as Unity skins it
        static void Write(Span<double> out_, SkinnedMeshRenderer r)
        {
            var bones = r.bones;
            var binds = r.sharedMesh.bindposes;
            for (var j = 0; j < bones.Length; j++)
            {
                var m = bones[j].localToWorldMatrix * binds[j];
                for (var e = 0; e < 16; e++) out_[16 * j + e] = m[e];
            }
        }

        // the mesh with the regions its parts draw or the pieces hidden left out of its first submesh, on its own copy
        static void LeaveOut(SkinnedMeshRenderer r, int[] left)
        {
            if (!r.sharedMesh.name.EndsWith("(Clone)")) r.sharedMesh = UnityEngine.Object.Instantiate(r.sharedMesh);
            r.sharedMesh.SetTriangles(left, 0);
        }

        /** A piece prop's mesh and the material it is drawn with, in the frame of the bone it moves with; null until the Body is made. */
        public (Mesh Mesh, Material? Material)? Piece(Api.Prop prop)
        {
            if (geometry?.Piece(prop) is not { } p || p.Indices.Length == 0) return null;
            Vector3[] Points(float[] a) => Enumerable.Range(0, a.Length / 3).Select((i) => new Vector3(a[3 * i], a[3 * i + 1], a[3 * i + 2])).ToArray();
            var mesh = new Mesh { vertices = Points(p.Positions), normals = Points(p.Normals), uv = Enumerable.Range(0, p.Uvs.Length / 2).Select((i) => new Vector2(p.Uvs[2 * i], p.Uvs[2 * i + 1])).ToArray() };
            mesh.SetTriangles(p.Indices, 0);
            mesh.RecalculateBounds();
            return (mesh, skins.FirstOrDefault((s) => s.name == p.Mesh)?.sharedMaterial);
        }

        // a braid in a colour of its own, lit as its mesh is
        static Material Hair(Material like, string colour)
        {
            var m = new Material(like) { mainTexture = null };
            if (ColorUtility.TryParseHtmlString(colour, out var c)) m.color = c;
            return m;
        }
    }
}
