// The World (SceneWorld) read from Unity's live physics scene. Unity's axes are the engine's the runtime is handed, as
// Babylon's: glTFast mirrors a glTF's x as Babylon's loader does, so answers go back as they are. A collider's tags and
// name are its Marked component's; a trigger is an area. Ground colliders are on GroundLayer too, so the terrain under
// a point is asked alone.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace Aya
{
    public sealed class UnityWorld : SceneWorld
    {
        // (the layer a ground collider is on, so the terrain under a point is asked alone)
        public const int GroundLayer = 6;
        readonly Transform? props;
        readonly Dictionary<Collider, long> ids = new();
        readonly Dictionary<long, Collider> colliders = new();
        ulong steps;
        long next;

        // scene: where laid props go
        public UnityWorld(Transform? scene = null)
        {
            if (scene != null) (props = new GameObject("Props").transform).SetParent(scene, false);
        }

        // a frame played: what was gathered is read afresh
        public void Stepped() => steps++;

        protected override (ulong, ulong) Frame => ((ulong)Time.frameCount, steps);

        static Vector3 ToUnity(Vec3 v) => new((float)v.X, (float)v.Y, (float)v.Z);
        static Vec3 Of(Vector3 v) => new(v.x, v.y, v.z);
        static int Mask(bool groundOnly) => groundOnly ? 1 << GroundLayer : ~0;
        static QueryTriggerInteraction Areas(bool areas) => areas ? QueryTriggerInteraction.Collide : QueryTriggerInteraction.Ignore;

        long IdOf(Collider c)
        {
            if (ids.TryGetValue(c, out var id)) return id;
            ids[c] = id = ++next;
            colliders[id] = c;
            return id;
        }

        Collider? Collider(long id) => colliders.TryGetValue(id, out var c) && c != null ? c : null;
        static Marked? MarkOf(Component? c) => c == null ? null : c.GetComponent<Marked>();

        public override string[] TagsOf(long id) => MarkOf(Collider(id))?.Tags ?? Array.Empty<string>();
        public override string NameOf(long id) => MarkOf(Collider(id)) is Marked m && m.Called.Length > 0 ? m.Called : Collider(id)!.name;
        protected override object? DataOf(long id) => null;

        protected override Placement? PlaceOf(long id)
        {
            if (Collider(id) is not Collider c) return null;
            var (at, q) = (c.transform.position, c.transform.rotation);
            return new Placement(new Vec3(at.x, Held(at.y), at.z), new Quat(q.w, q.x, q.y, q.z));
        }

        // a box collider as a Box: its axes and half size in the world, its yaw, and its pitch where its up is tipped
        static Box? BoxOf(Collider c)
        {
            if (c is not BoxCollider box) return null;
            var m = c.transform.localToWorldMatrix;
            Vec3 x = Of(m.GetColumn(0)), y = Of(m.GetColumn(1)), z = Of(m.GetColumn(2));
            Vec3 ax = x.Normalized(), ay = y.Normalized(), az = z.Normalized();
            var flat = Math.Sqrt(ay.X * ay.X + ay.Z * ay.Z);
            var (yaw, pitch) = flat > 0.02 ? (Math.Atan2(ay.X, ay.Z), Math.Atan2(flat, ay.Y)) : (Math.Atan2(-ax.Z, ax.X), 0);
            var half = new Vec3(box.size.x * x.Length(), box.size.y * y.Length(), box.size.z * z.Length()) * 0.5;
            return new Box(Of(c.transform.TransformPoint(box.center)), ax, ay, az, half, yaw, pitch);
        }

        Met Described(Collider c, Vector3 at = default, Vector3 normal = default)
        {
            var mark = MarkOf(c);
            var tags = mark?.Tags ?? Array.Empty<string>();
            return new Met(IdOf(c), BoxOf(c), tags.Contains("ground"), tags.Length > 0, c.isTrigger, mark?.Solid ?? false, Of(at), Of(normal));
        }

        Met[] Listed(Collider[] found) => found.Select((c) => Described(c)).ToArray();

        protected override Met[] Column(double x, double z) =>
            Listed(Physics.OverlapBox(new Vector3((float)x, 0, (float)z), new Vector3((float)Near, (float)High, (float)Near), Quaternion.identity, ~0, QueryTriggerInteraction.Ignore));

        protected override Met[] Within(Vec3 centre, double radius, bool areas, bool groundOnly = false) =>
            Listed(Physics.OverlapSphere(ToUnity(centre), (float)radius, Mask(groundOnly), Areas(areas)));

        protected override Met[] Inside(Vec3 p) => Listed(Physics.OverlapSphere(ToUnity(p), 0, ~0, QueryTriggerInteraction.Ignore));

        protected override Met? Cast(Vec3 from, Vec3 to, bool groundOnly = false, bool front = false, long only = 0)
        {
            Vector3 a = ToUnity(from), d = ToUnity(to) - a;
            var far = d.magnitude;
            if (far == 0) return null;
            var was = Physics.queriesHitBackfaces;
            Physics.queriesHitBackfaces = !front;
            try
            {
                if (only == 0) return Physics.Raycast(a, d / far, out var hit, far, Mask(groundOnly), QueryTriggerInteraction.Ignore) ? Described(hit.collider, hit.point, hit.normal) : null;
                foreach (var h in Physics.RaycastAll(a, d / far, far, Mask(groundOnly), QueryTriggerInteraction.Ignore).OrderBy((h) => h.distance))
                    if (IdOf(h.collider) == only) return Described(h.collider, h.point, h.normal);
                return null;
            }
            finally { Physics.queriesHitBackfaces = was; }
        }

        // a mesh collider's bounds in the world; null for any other shape, whose points are unknown
        protected override (Vec3 Lo, Vec3 Hi)? BoundsOf(long id) => Collider(id) is MeshCollider c ? (Of(c.bounds.min), Of(c.bounds.max)) : null;

        protected override Field? ReadField(long id) => Collider(id) is Collider c && c.GetComponent<Heightfield>() is Heightfield h ? h.Field : null;

        // a mesh collider's triangles placed in the world. glTFast mirrors a glTF's x and winds its faces back, which leaves
        // their normals as the reference's.
        protected override Meshes? ReadMeshes(long id) => Collider(id) is MeshCollider { sharedMesh: Mesh mesh } c && !c.convex
            ? new Meshes(new[] { (TrianglesOf(mesh), AffineOf(c.transform.localToWorldMatrix)) }) : null;

        static Affine AffineOf(Matrix4x4 m) => new(Of(m.GetColumn(0)), Of(m.GetColumn(1)), Of(m.GetColumn(2)), Of(m.GetColumn(3)));

        // a mesh's triangles, kept while it lives
        static readonly System.Runtime.CompilerServices.ConditionalWeakTable<Mesh, Triangles> triangles = new();
        static Triangles TrianglesOf(Mesh mesh) => triangles.GetValue(mesh, (m) =>
        {
            var points = m.vertices;
            return new(m.triangles.Select((i) => Of(points[i])).ToArray());
        });

        // a prop as a static mesh collider of its triangles, scaled, with a trigger box over them its markup and overlap
        // read; its faces wound back, as glTFast winds a glTF's, so their normals are the reference's
        protected override long Lay(Prop p)
        {
            if (props == null) throw new InvalidOperationException("props laid in a World given no scene to lay them in");
            var corners = p.Triangles.Select((v) => new Vector3((float)(v.X * p.Scale.X), (float)(v.Y * p.Scale.Y), (float)(v.Z * p.Scale.Z))).ToArray();
            var order = Enumerable.Range(0, corners.Length).Select((i) => i - i % 3 + new[] { 0, 2, 1 }[i % 3]).ToArray();
            var mesh = new Mesh { vertices = corners, triangles = order };
            var body = new GameObject("prop");
            body.transform.SetParent(props, false);
            body.transform.SetPositionAndRotation(ToUnity(p.At), new Quaternion((float)p.Turn.X, (float)p.Turn.Y, (float)p.Turn.Z, (float)p.Turn.W));
            var mark = body.AddComponent<Marked>();
            (mark.Tags, mark.Called, mark.Solid) = (p.Tags, p.Name, true);
            body.AddComponent<MeshCollider>().sharedMesh = mesh;
            var bounds = body.AddComponent<BoxCollider>();
            (bounds.isTrigger, bounds.center, bounds.size) = (true, mesh.bounds.center, mesh.bounds.size);
            Physics.SyncTransforms();
            return IdOf(body.GetComponent<MeshCollider>());
        }

        protected override void Unlay(long id)
        {
            var body = Collider(id)!.gameObject;
            foreach (var c in body.GetComponents<Collider>()) if (ids.Remove(c, out var k)) colliders.Remove(k);
            UnityEngine.Object.DestroyImmediate(body);
            Physics.SyncTransforms();
        }
    }
}
