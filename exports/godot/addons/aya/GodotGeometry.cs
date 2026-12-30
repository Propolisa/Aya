// A Character's Body geometry on a Godot model (BodyGeometry): its cloth and braids simulated on the Device its project
// sets, each drawn as a mesh of its own in its mesh's material, the region it takes left out of that mesh (a cloth the
// GPU store draws from the vertices it drew, read on the GPU by ClothMaterial, about its Body's origin). The runtime
// works in its engine axes: the skin crosses into them and the parts' vertices cross back (GodotCamera.Crossed). Godot's
// front faces wind the other way to the runtime's and the crossing mirrors them back, so no mesh is mirrored.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using Aya.Api;
using Aya.Js;
using Godot;

namespace Aya
{
    public sealed class GodotGeometry
    {
        // (made once its meshes are read, a mesh a step)
        BodyGeometry geometry = null!;
        readonly List<BodyGeometry.Mesh> given = new();
        readonly Character character;
        // (its skins and parts, once its Body is built)
        (string Name, Skeleton3D Skeleton, Skin Skin, int[] Bones)[] skins = Array.Empty<(string, Skeleton3D, Skin, int[])>();
        (MeshInstance3D Node, ArrayMesh Mesh, Godot.Collections.Array Arrays, Material? Material)[] parts = Array.Empty<(MeshInstance3D, ArrayMesh, Godot.Collections.Array, Material?)>();
        // (each part's vertex stream once its surface is made, written a frame: its positions, then its normals from byte `Normals`)
        Stream?[] streams = Array.Empty<Stream?>();
        bool built;
        sealed record Stream(byte[] Data, int Stride, int Normals, int NormalStride);
        // (one store each for the GPU and the CPU, shared by every Character of the game: their cloth steps in one store's dispatches)
        static RdStore? store;
        static CpuStore? cpu;
        static int users;
        // (the GPU store's drawn vertices, as every part it draws reads them)
        static readonly Texture2Drd drawnOnGpu = new();
        // (a part's bounds about its origin, as its vertices are only on the GPU)
        static readonly Aabb REACH = new(new Vector3(-2.5f, -2.5f, -2.5f), new Vector3(5, 5, 5));
        /** Its GPU a store on the renderer's device, where Godot has one, and its CPU .NET's, for the project's Device to choose; each draws its cloth. Its Body is made by Build. */
        public GodotGeometry(Character character, Node3D model)
        {
            var meshes = model.FindChildren("*", nameof(MeshInstance3D)).OfType<MeshInstance3D>().Where((m) => m.Skin is not null && m.Mesh is not null && m.GetNodeOrNull<Skeleton3D>(m.Skeleton) is not null).ToArray();
            var read = meshes.SelectMany((m) => Enumerable.Range(0, m.Mesh.GetSurfaceCount()).Select((s) => (Node: m, Surface: s, Name: m.Mesh.GetSurfaceCount() > 1 ? $"{m.Name}_primitive{s}" : (string)m.Name))).ToArray();
            if (users++ == 0) (store, cpu) = (RenderingServer.GetRenderingDevice() is not null ? new RdStore() : null, new CpuStore { Drawn = new CpuDraw() });
            if (store is { Drawn: null }) store.Drawn = new RdDraw(store);
            (this.character, this.model, this.meshes, this.read) = (character, model, meshes, read);
            RenderingServer.FramePreDraw += PreDraw;
        }
        readonly Node3D model;
        // (Godot's importer keeps glTF's axes and UVs and winds its triangles the other way)
        static readonly BodyGeometry.Imported IMPORTED = new(false, false, true);
        readonly MeshInstance3D[] meshes;
        readonly (MeshInstance3D Node, int Surface, string Name)[] read;

        /** A piece prop's mesh and the material it is drawn with, in the frame of the bone it moves with; null until the Body is made. */
        public (ArrayMesh Mesh, Material? Material)? Piece(Api.Prop prop)
        {
            if (geometry?.Piece(prop) is not { } p || p.Indices.Length == 0) return null;
            var arrays = new Godot.Collections.Array();
            arrays.Resize((int)Mesh.ArrayType.Max);
            Vector3[] Points(float[] a) => Enumerable.Range(0, a.Length / 3).Select((i) => new Vector3(a[3 * i], a[3 * i + 1], a[3 * i + 2])).ToArray();
            (arrays[(int)Mesh.ArrayType.Vertex], arrays[(int)Mesh.ArrayType.Normal], arrays[(int)Mesh.ArrayType.Index]) = (Points(p.Positions), Points(p.Normals), p.Indices);
            arrays[(int)Mesh.ArrayType.TexUV] = Enumerable.Range(0, p.Uvs.Length / 2).Select((i) => new Vector2(p.Uvs[2 * i], p.Uvs[2 * i + 1])).ToArray();
            var mesh = new ArrayMesh();
            mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
            var source = read.FirstOrDefault((r) => r.Name == p.Mesh);
            return (mesh, source.Node?.GetActiveMaterial(source.Surface));
        }

        /** At most `ms` more of its Body made (all of it where not given), as a game spreads it over frames while its Character waits hidden; whether any is left. */
        public bool Build(double ms = double.PositiveInfinity)
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            for (; geometry is null && watch.Elapsed.TotalMilliseconds <= ms; )
                if (given.Count < read.Length) given.Add(MeshOf(BodyGeometry.ModelOf(character), read[given.Count].Name, read[given.Count].Node, read[given.Count].Surface, BoneNames(character)));
                else geometry = new BodyGeometry(character, given, IMPORTED, store, cpu);
            if (geometry is null) return true;
            // (once its entries are made, its parts' nodes a step at a time, while its pool's store is still being made)
            while (!built && geometry.PartsMade && watch.Elapsed.TotalMilliseconds <= ms)
            {
                (making ??= new Queue<Action>(Made())).Dequeue()();
                built = making.Count == 0;
            }
            return watch.Elapsed.TotalMilliseconds > ms || geometry.Build(ms - watch.Elapsed.TotalMilliseconds) || !built;
        }
        Queue<Action>? making;

        // its skins and its parts' nodes, once its entries are made: a mesh cut or a part's node a step
        IEnumerable<Action> Made()
        {
            yield return () => skins = read.Select((r) => (r.Name, r.Node.GetNode<Skeleton3D>(r.Node.Skeleton), r.Node.Skin, BonesOf(r.Node))).ToArray();
            foreach (var node in meshes) yield return () => LeaveOut(node, read.Where((r) => r.Node == node).Select((r) => geometry.Left(r.Name)).ToArray());
            var all = geometry.Parts;
            parts = new (MeshInstance3D, ArrayMesh, Godot.Collections.Array, Material?)[all.Length];
            streams = new Stream?[all.Length];
            for (var k = 0; k < all.Length; k++)
            {
                var at = k;
                yield return () => parts[at] = PartOf(all[at]);
            }
        }

        (MeshInstance3D, ArrayMesh, Godot.Collections.Array, Material?) PartOf(BodyGeometry.Part p)
        {
            var source = read.First((r) => r.Name == p.Mesh);
            var arrays = new Godot.Collections.Array();
            arrays.Resize((int)Mesh.ArrayType.Max);
            arrays[(int)Mesh.ArrayType.Index] = p.Indices;
            if (p.Uvs is { } uv) arrays[(int)Mesh.ArrayType.TexUV] = Enumerable.Range(0, uv.Length / 2).Select((i) => new Vector2(uv[2 * i], uv[2 * i + 1])).ToArray();
            var own = source.Node.GetActiveMaterial(source.Surface);
            var material = p.Colour != "" ? new StandardMaterial3D { AlbedoColor = Color.FromHtml(p.Colour), Roughness = 0.6f } : p.Albedo is { } albedo && own is BaseMaterial3D m ? Look(m, albedo, p.Normal) : own;
            var node = new MeshInstance3D { Name = $"{p.Mesh} {p.Name}", TopLevel = true, CastShadow = source.Node.CastShadow, Layers = source.Node.Layers };
            model.AddChild(node);
            return (node, new ArrayMesh(), arrays, (Material?)material);
        }

        // a Wearable's look: its mesh's material with its baked maps
        static BaseMaterial3D Look(BaseMaterial3D own, byte[] albedo, byte[]? normal)
        {
            static ImageTexture Map(byte[] png) { var image = new Image(); image.LoadPngFromBuffer(png); image.GenerateMipmaps(); return ImageTexture.CreateFromImage(image); }
            var look = (BaseMaterial3D)own.Duplicate();
            look.AlbedoTexture = Map(albedo);
            if (normal is not null) (look.NormalEnabled, look.NormalTexture) = (true, Map(normal));
            return look;
        }

        /** A frame, once the model is posed: each mesh's skin given, the Body stepped and its parts drawn. */
        public void Step(double dt)
        {
            foreach (var (name, skeleton, skin, bones) in skins) Write(geometry.Skin(name), skeleton, skin, bones);
            drawn = geometry.Step(dt);
            foreach (var (mesh, indices) in geometry.Shown())
            {
                var r = read.First((r) => r.Name == mesh);
                LeaveOut(r.Node, Enumerable.Range(0, r.Node.Mesh.GetSurfaceCount()).Select((s) => s == r.Surface ? indices : null).ToArray());
            }
            stepped = true;
        }
        // (drawn once a rendered frame, as drawing interpolates between the last two steps: a catch-up frame's earlier steps
        // are never seen)
        bool stepped;
        void PreDraw()
        {
            if (!stepped) return;
            stepped = false;
            Show();
        }
        (float[] Positions, float[] Normals, BodyGeometry.Stored? Stored)[] drawn = Array.Empty<(float[], float[], BodyGeometry.Stored?)>();

        // (once every Character has stepped, so the store has drawn this frame's step)
        void Show()
        {
            var vertices = Drawn();
            var onGpu = store is { Drawing: true } && store.Drawn is RdDraw gpu ? gpu : null;
            for (var k = 0; k < drawn.Length; k++)
            {
                var (node, mesh, arrays, material) = parts[k];
                int n = geometry.Parts[k].Vertices;
                var stored = vertices is null && onGpu is null ? null : drawn[k].Stored;
                node.Position = stored is null ? Vector3.Zero : GodotCamera.Crossed(stored.Origin);
                if (onGpu is not null && stored is not null)
                {
                    ShowOnGpu(k, onGpu, stored.Base);
                    continue;
                }
                var (a, at, stride) = stored is null ? (drawn[k].Positions, 0, 3) : (vertices!, 8 * stored.Base, 8);
                var (normals, normalAt) = stored is null ? (drawn[k].Normals, 0) : (vertices!, 8 * stored.Base + 4);
                if (streams[k] is not { } s)
                {
                    arrays[(int)Mesh.ArrayType.Vertex] = Crossed(a, at, stride, n);
                    arrays[(int)Mesh.ArrayType.Normal] = Crossed(normals, normalAt, stride, n);
                    mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
                    mesh.SurfaceSetMaterial(0, material);
                    node.Mesh = mesh;
                    var format = (RenderingServer.ArrayFormat)mesh.SurfaceGetFormat(0);
                    int size = (int)RenderingServer.MeshSurfaceGetFormatVertexStride(format, n);
                    streams[k] = new((byte[])RenderingServer.MeshGetSurface(mesh.GetRid(), 0)["vertex_data"], size, (int)RenderingServer.MeshSurfaceGetFormatOffset(format, n, (int)Mesh.ArrayType.Normal), (int)RenderingServer.MeshSurfaceGetFormatNormalTangentStride(format, n));
                    continue;
                }
                mesh.CustomAabb = Write(s, a, at, normals, normalAt, stride, n);
                RenderingServer.MeshSurfaceUpdateVertexRegion(mesh.GetRid(), 0, 0, s.Data);
            }
        }

        // a part its GPU store draws: a surface of n vertices placed by its material from the store's drawn vertices
        void ShowOnGpu(int k, RdDraw draw, int at)
        {
            var (node, mesh, arrays, material) = parts[k];
            if (drawnOnGpu.TextureRdRid != draw.Texture) drawnOnGpu.TextureRdRid = draw.Texture;
            if (node.Mesh != mesh)
            {
                if (material is not BaseMaterial3D source) throw new NotSupportedException($"{node.Name}: its material is no glTF material");
                arrays[(int)Mesh.ArrayType.Vertex] = new Vector3[geometry.Parts[k].Vertices];
                mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
                mesh.SurfaceSetMaterial(0, ClothMaterial.Of(source, drawnOnGpu, at, GodotCamera.Crossing));
                mesh.CustomAabb = REACH;
                node.Mesh = mesh;
            }
            var made = (ShaderMaterial)mesh.SurfaceGetMaterial(0);
            if ((int)made.GetShaderParameter("aya_base") != at) made.SetShaderParameter("aya_base", at);
        }

        // n positions and normals crossed into a part's vertex stream (positions as floats, normals and the tangents Godot
        // makes for them after them octahedral in two 16-bit units, as Godot keeps them), giving their bounds
        static Aabb Write(Stream s, float[] a, int at, float[] normals, int normalAt, int stride, int n)
        {
            float lx = float.PositiveInfinity, ly = lx, lz = lx, hx = float.NegativeInfinity, hy = hx, hz = hx;
            var data = s.Data.AsSpan();
            for (int i = 0; i < n; i++, at += stride, normalAt += stride)
            {
                float px = -a[at], py = a[at + 1], pz = a[at + 2];
                (lx, ly, lz, hx, hy, hz) = (Math.Min(lx, px), Math.Min(ly, py), Math.Min(lz, pz), Math.Max(hx, px), Math.Max(hy, py), Math.Max(hz, pz));
                MemoryMarshal.Write(data.Slice(i * s.Stride), new Vector3(px, py, pz));
                float nx = -normals[normalAt], ny = normals[normalAt + 1], nz = normals[normalAt + 2];
                var o = s.Normals + i * s.NormalStride;
                MemoryMarshal.Write(data.Slice(o), Packed(Octahedron(nx, ny, nz)));
                MemoryMarshal.Write(data.Slice(o + 4), Tangent(nx, ny, nz));
            }
            return new Aabb(new Vector3(lx, ly, lz), new Vector3(hx - lx, hy - ly, hz - lz));
        }

        // the tangent Godot makes for a normal when a mesh has none ((n.z, -n.x, n.y) across the unit normal), packed as it
        // packs tangents
        static uint Tangent(float nx, float ny, float nz)
        {
            var l = MathF.Sqrt(nx * nx + ny * ny + nz * nz);
            if (l != 0) (nx, ny, nz) = (nx / l, ny / l, nz / l);
            float tx = -nx * nz - ny * ny, ty = ny * nx - nz * nz, tz = nz * ny + nx * nx;
            var (x, y) = Octahedron(tx, ty, tz);
            var t = Packed((x, Math.Max(y, 1 / 32767f) * 0.5f + 0.5f));
            return t == 65535u << 16 ? uint.MaxValue : t;
        }

        // a direction on the octahedron, each unit 0 to 1 (its length does not matter)
        static (float, float) Octahedron(float x, float y, float z)
        {
            var d = Math.Abs(x) + Math.Abs(y) + Math.Abs(z);
            (x, y, z) = (x / d, y / d, z / d);
            (x, y) = z >= 0 ? (x, y) : ((1 - Math.Abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.Abs(x)) * (y >= 0 ? 1 : -1));
            return (x * 0.5f + 0.5f, y * 0.5f + 0.5f);
        }

        static uint Packed((float X, float Y) v)
        {
            static uint U(float u) => (uint)Math.Clamp(u * 65535, 0, 65535);
            return U(v.X) | U(v.Y) << 16;
        }

        // the drawn vertices of the CPU store, where the pool is on it ([x y z 1] [nx ny nz 0] a vertex)
        static float[]? Drawn() => cpu is { Drawing: true } ? cpu.Drawn.DO : null;

        /** What it runs on and what a frame costs. */
        public string Run => geometry?.Run ?? "";

        /** An entry's values changed live (BodyGeometry.Edit). */
        public void Edit(string name, IReadOnlyDictionary<string, double>? settings = null, IReadOnlyDictionary<string, double>? fabric = null) => geometry?.Edit(name, settings, fabric);

        public void Destroy()
        {
            RenderingServer.FramePreDraw -= PreDraw;
            geometry?.Drop();
            // (its parts no longer drawn, and the last to leave lets go of the store's texture before freeing it)
            foreach (var (node, _, _, _) in parts) node.Visible = false;
            if (--users > 0) return;
            drawnOnGpu.TextureRdRid = default;
            store?.Destroy();
            cpu?.Destroy();
        }

        // n vectors from a, the first at `from`, `stride` apart
        static Vector3[] Crossed(float[] a, int from, int stride, int n)
        {
            var o = new Vector3[n];
            for (int i = 0, at = from; i < n; i++, at += stride) o[i] = GodotCamera.Crossed(new Vec3(a[at], a[at + 1], a[at + 2]));
            return o;
        }

        // a surface as the runtime reads a mesh: 4 joints and weights a vertex (a mesh of 8 keeps its first 4)
        // (read once a model's mesh: every Character of the same model shares it, and its cloth's asset with it)
        static readonly Dictionary<string, BodyGeometry.Mesh> readMeshes = new();
        static BodyGeometry.Mesh MeshOf(string model, string name, MeshInstance3D node, int surface, Dictionary<string, string> names)
        {
            var key = $"{model}/{name}";
            var vertices = node.Mesh is ArrayMesh a ? a.SurfaceGetArrayLen(surface) : -1;
            if (!readMeshes.TryGetValue(key, out var mesh) || mesh.Positions.Length != 3 * vertices) readMeshes[key] = mesh = Read(name, node, surface, names);
            return mesh;
        }
        static BodyGeometry.Mesh Read(string name, MeshInstance3D node, int surface, Dictionary<string, string> names)
        {
            var a = node.Mesh.SurfaceGetArrays(surface);
            var positions = a[(int)Mesh.ArrayType.Vertex].AsVector3Array();
            var normals = a[(int)Mesh.ArrayType.Normal].AsVector3Array();
            var bones = a[(int)Mesh.ArrayType.Bones].AsInt32Array();
            var weights = a[(int)Mesh.ArrayType.Weights].AsFloat32Array();
            var uvs = a[(int)Mesh.ArrayType.TexUV].AsVector2Array();
            int n = positions.Length, per = bones.Length / Math.Max(1, n);
            float[] Flat(Vector3[] v) => v.SelectMany((p) => new[] { p.X, p.Y, p.Z }).ToArray();
            float[] Four(Func<int, float> at) => Enumerable.Range(0, 4 * n).Select((i) => at(per * (i / 4) + i % 4)).ToArray();
            return new BodyGeometry.Mesh(name, Flat(positions), Flat(normals), a[(int)Mesh.ArrayType.Index].AsInt32Array(), Four((i) => bones[i]), Four((i) => weights[i]),
                uvs.Length == n ? uvs.SelectMany((u) => new[] { u.X, u.Y }).ToArray() : null, node.Skin.GetBindCount(), false, BonesOf(node).Select((b) => node.GetNode<Skeleton3D>(node.Skeleton).GetBoneName(b) is var n && names.TryGetValue(n, out var own) ? own : n).ToArray());
        }

        // each bone of the Character's Skeleton by the name Godot's glTF import gives it (':' and '/' written as '_')
        static Dictionary<string, string> BoneNames(Character character)
        {
            var bones = R.Get(R.Get(R.Get(R.Get(character.Raw, "pkg"), "data"), "skeleton"), "bones");
            var names = new Dictionary<string, string>();
            if (bones.O is JsArray list) foreach (var b in list.Items.Take(list.Length)) { var n = R.Str(R.Get(b, "name")); names[n.Replace(':', '_').Replace('/', '_')] = n; }
            return names;
        }

        static int[] BonesOf(MeshInstance3D node)
        {
            var skeleton = node.GetNode<Skeleton3D>(node.Skeleton);
            return Enumerable.Range(0, node.Skin.GetBindCount()).Select((i) => node.Skin.GetBindBone(i) is var b and >= 0 ? b : skeleton.FindBone(node.Skin.GetBindName(i))).ToArray();
        }

        // each joint's skin, bind space to the runtime's world, column-major: Godot's skinning crossed into its axes
        static void Write(Span<double> out_, Skeleton3D skeleton, Skin skin, int[] bones)
        {
            var into = new Transform3D(GodotCamera.Crossing, Vector3.Zero) * skeleton.GlobalTransform;
            for (var j = 0; j < bones.Length; j++)
            {
                var m = into * skeleton.GetBoneGlobalPose(bones[j]) * skin.GetBindPose(j);
                var o = 16 * j;
                (out_[o], out_[o + 1], out_[o + 2], out_[o + 3]) = (m.Basis.Column0.X, m.Basis.Column0.Y, m.Basis.Column0.Z, 0);
                (out_[o + 4], out_[o + 5], out_[o + 6], out_[o + 7]) = (m.Basis.Column1.X, m.Basis.Column1.Y, m.Basis.Column1.Z, 0);
                (out_[o + 8], out_[o + 9], out_[o + 10], out_[o + 11]) = (m.Basis.Column2.X, m.Basis.Column2.Y, m.Basis.Column2.Z, 0);
                (out_[o + 12], out_[o + 13], out_[o + 14], out_[o + 15]) = (m.Origin.X, m.Origin.Y, m.Origin.Z, 1);
            }
        }

        // a mesh's surfaces with the regions its parts draw left out (null: a surface kept whole), its materials and shapes kept
        static void LeaveOut(MeshInstance3D node, int[]?[] left)
        {
            if (left.All((l) => l is null)) return;
            var from = (ArrayMesh)node.Mesh;
            var mesh = new ArrayMesh { BlendShapeMode = from.BlendShapeMode };
            for (var b = 0; b < from.GetBlendShapeCount(); b++) mesh.AddBlendShape(from.GetBlendShapeName(b));
            for (var s = 0; s < from.GetSurfaceCount(); s++)
            {
                var arrays = from.SurfaceGetArrays(s);
                if (left[s] is { } kept) arrays[(int)Mesh.ArrayType.Index] = kept;
                mesh.AddSurfaceFromArrays(from.SurfaceGetPrimitiveType(s), arrays, from.SurfaceGetBlendShapeArrays(s));
                mesh.SurfaceSetMaterial(s, node.GetActiveMaterial(s));
            }
            node.Mesh = mesh;
        }
    }
}
