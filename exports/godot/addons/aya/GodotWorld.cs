// The World (SceneWorld) read from Godot's live physics space, in Godot's own axes. A collider's markup tags are its
// "tags" metadata, or a glTF node's extras.tags (a list or a comma list); what a ray's hit carries besides is its "data"
// metadata. Query parameters are made once and reused. Godot's queries are made natively when the aya_world library is
// loaded (NativeQueries), else in C#; either hands back the same floats, placed in doubles here.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Aya
{
    public sealed class GodotWorld : SceneWorld
    {
        readonly PhysicsDirectSpaceState3D space;
        readonly ulong spaceId;
        readonly bool native;
        readonly PhysicsRayQueryParameters3D rayQuery = new();
        readonly PhysicsPointQueryParameters3D pointQuery = new();
        readonly SphereShape3D sphere = new();
        readonly PhysicsShapeQueryParameters3D shapeQuery = new();
        readonly BoxShape3D column = new() { Size = new Vector3((float)(2 * Near), (float)(2 * High), (float)(2 * Near)) };
        readonly PhysicsShapeQueryParameters3D columnQuery = new();
        // (the props laid, under a node of their own in the scene given)
        readonly Node3D? props;

        public GodotWorld(PhysicsDirectSpaceState3D space, bool native = true, Node3D? scene = null)
        {
            this.space = space;
            if (scene is not null) scene.AddChild(props = new Node3D { Name = "Props" });
            spaceId = space.GetInstanceId();
            this.native = native && NativeQueries.Ready;
            shapeQuery.Shape = sphere;
            columnQuery.Shape = column;
        }

        static Vector3 ToGodot(Vec3 v) => new((float)v.X, (float)v.Y, (float)v.Z);
        static Vec3 Of(Vector3 v) => new(v.X, v.Y, v.Z);
        static uint Mask(bool groundOnly) => groundOnly ? Level.GroundLayer : uint.MaxValue;
        static GodotObject? Collider(long id) => GodotObject.InstanceFromId((ulong)id);

        public static string[] TagsOf(GodotObject? o)
        {
            if (o is null) return Array.Empty<string>();
            var tags = o.HasMeta("tags") ? o.GetMeta("tags") : default;
            if (tags.VariantType == Variant.Type.Nil && o.HasMeta("extras")) tags = o.GetMeta("extras").AsGodotDictionary().GetValueOrDefault("tags");
            return tags.VariantType switch
            {
                Variant.Type.String => tags.AsString().Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
                Variant.Type.Array or Variant.Type.PackedStringArray => tags.AsStringArray(),
                _ => Array.Empty<string>(),
            };
        }

        // a thing's name: its "name" metadata where the scene keeps one a node may not have (a dot in it), else its node's
        public static string NameOf(GodotObject o) => o.HasMeta("name") ? o.GetMeta("name").AsString() : ((Node)o).Name;

        public override string[] TagsOf(long id) => TagsOf(Collider(id));
        public override string NameOf(long id) => NameOf(Collider(id)!);
        protected override object? DataOf(long id) => Collider(id) is GodotObject c && c.HasMeta("data") ? c.GetMeta("data").Obj : null;

        protected override Placement? PlaceOf(long id)
        {
            if (Collider(id) is not Node3D node || !node.IsInsideTree()) return null;
            var q = node.GlobalBasis.GetRotationQuaternion();
            var at = node.GlobalPosition;
            return new Placement(new Vec3(at.X, Held(at.Y), at.Z), new Quat(q.W, q.X, q.Y, q.Z));
        }

        protected override (ulong, ulong) Frame => (Engine.GetProcessFrames(), Engine.GetPhysicsFrames());

        public static Box? BoxOf(GodotObject collider)
        {
            if (collider is not CollisionObject3D body) return null;
            foreach (var owner in body.GetShapeOwners())
                if (body.ShapeOwnerGetShape((uint)owner, 0) is BoxShape3D shape) return BoxFrom(body.GlobalTransform, body.ShapeOwnerGetTransform((uint)owner), shape.Size);
            return null;
        }

        static Box BoxFrom(Transform3D global, Transform3D owner, Vector3 size)
        {
            var t = global * owner;
            var axes = t.Basis.Orthonormalized();
            var flat = Math.Sqrt(axes.Y.X * axes.Y.X + axes.Y.Z * axes.Y.Z);
            var (yaw, pitch) = flat > 0.02 ? (Math.Atan2(axes.Y.X, axes.Y.Z), Math.Atan2(flat, axes.Y.Y)) : (Math.Atan2(-axes.X.Z, axes.X.X), 0);
            return new Box(Of(t.Origin), Of(axes.X), Of(axes.Y), Of(axes.Z), Of(size * t.Basis.Scale) * 0.5, yaw, pitch);
        }

        static Met Described(GodotObject c, ulong id, Vector3 at = default, Vector3 normal = default)
        {
            var tags = TagsOf(c);
            return new Met((long)id, BoxOf(c), tags.Contains("ground"), tags.Length > 0, c is Area3D, c.HasMeta("solid"), Of(at), Of(normal));
        }

        static unsafe Met Described(in NativeQueries.Met m)
        {
            Box? box = null;
            if (m.Flags.HasFlag(NativeQueries.Flag.Box))
                fixed (float* global = m.Global, owner = m.Owner) box = BoxFrom(NativeQueries.TransformOf(global), NativeQueries.TransformOf(owner), m.Size);
            var c = GodotObject.InstanceFromId(m.Id);
            return new Met((long)m.Id, box, m.Flags.HasFlag(NativeQueries.Flag.Ground), m.Flags.HasFlag(NativeQueries.Flag.Tagged), c is Area3D, c?.HasMeta("solid") ?? false, Of(m.At), Of(m.Normal));
        }

        Met[] Asked(NativeQueries.Query q)
        {
            Span<NativeQueries.Met> found = q.Max <= 64 ? stackalloc NativeQueries.Met[q.Max] : new NativeQueries.Met[q.Max];
            var n = NativeQueries.Ask(spaceId, q, found);
            var met = new Met[n];
            for (var i = 0; i < n; i++) met[i] = Described(found[i]);
            return met;
        }

        // (each answer freed as it is read, not left to the finalizer)
        static Met[] Listed(Godot.Collections.Array<Godot.Collections.Dictionary> found)
        {
            using ((Godot.Collections.Array)found)
            {
                var met = new Met[found.Count];
                for (var i = 0; i < met.Length; i++)
                {
                    using var f = found[i];
                    met[i] = Described(f["collider"].AsGodotObject(), f["collider_id"].AsUInt64());
                }
                return met;
            }
        }

        // (asked again for four times as many while the answer fills what was asked)
        protected override Met[] Column(double x, double z) => Column(x, z, 64);
        Met[] Column(double x, double z, int max)
        {
            var at = new Vector3((float)x, 0, (float)z);
            Met[] met;
            if (native) met = Asked(new() { Kind = NativeQueries.Kind.Column, Max = max, A = at, B = new(0, (float)High, 0), R = (float)Near });
            else
            {
                columnQuery.Transform = new Transform3D(Basis.Identity, at);
                met = Listed(space.IntersectShape(columnQuery, max));
            }
            return met.Length < max ? met : Column(x, z, 4 * max);
        }

        protected override Met[] Within(Vec3 centre, double radius, bool areas, bool groundOnly = false) => Within(ToGodot(centre), radius, areas, Mask(groundOnly), 64);
        Met[] Within(Vector3 p, double radius, bool areas, uint mask, int max)
        {
            Met[] met;
            if (native) met = Asked(new() { Kind = NativeQueries.Kind.Sphere, Max = max, A = p, R = (float)radius, Areas = areas ? 1 : 0, Mask = mask });
            else
            {
                sphere.Radius = (float)radius;
                shapeQuery.Transform = new Transform3D(Basis.Identity, p);
                shapeQuery.CollideWithAreas = areas;
                shapeQuery.CollisionMask = mask;
                met = Listed(space.IntersectShape(shapeQuery, max));
            }
            return met.Length < max ? met : Within(p, radius, areas, mask, 4 * max);
        }

        protected override Met[] Inside(Vec3 p)
        {
            if (native) return Asked(new() { Kind = NativeQueries.Kind.Point, Max = 8, A = ToGodot(p) });
            pointQuery.Position = ToGodot(p);
            return Listed(space.IntersectPoint(pointQuery, 8));
        }

        protected override Met? Cast(Vec3 from, Vec3 to, bool groundOnly = false, bool front = false, long only = 0)
        {
            var mask = Mask(groundOnly);
            if (native) return Asked(new() { Kind = NativeQueries.Kind.Ray, Max = 1, A = ToGodot(from), B = ToGodot(to), Mask = mask, Front = front ? 1 : 0, Only = (ulong)only }) is [var met] ? met : null;
            rayQuery.From = ToGodot(from);
            rayQuery.To = ToGodot(to);
            rayQuery.CollisionMask = mask;
            rayQuery.HitBackFaces = !front;
            var hit = space.IntersectRay(rayQuery);
            if (only != 0)
            {
                var passed = new Godot.Collections.Array<Rid>();
                for (; hit.Count > 0 && hit["collider_id"].AsUInt64() != (ulong)only; hit = space.IntersectRay(rayQuery))
                {
                    passed.Add(hit["rid"].AsRid());
                    rayQuery.Exclude = passed;
                }
                rayQuery.Exclude = [];
            }
            using (hit) return hit.Count > 0 ? Described(hit["collider"].AsGodotObject(), hit["collider_id"].AsUInt64(), hit["position"].AsVector3(), hit["normal"].AsVector3()) : null;
        }

        protected override Met? DownFrom(double x, double z, bool groundOnly) => native
            ? Asked(new() { Kind = NativeQueries.Kind.Down, Max = 1, A = new((float)x, (float)High, (float)z), B = new((float)x, (float)-High, (float)z), Mask = Mask(groundOnly) }) is [var hit] ? hit : null
            : base.DownFrom(x, z, groundOnly);

        // a body's bounds in the world, null unless each of its shapes' points are known (a mesh's triangles, a hull)
        protected override (Vec3 Lo, Vec3 Hi)? BoundsOf(long id)
        {
            if (Collider(id) is not CollisionObject3D body) return null;
            Aabb? all = null;
            foreach (var owner in body.GetShapeOwners())
            {
                var turn = body.GlobalTransform * body.ShapeOwnerGetTransform((uint)owner);
                for (var i = 0; i < body.ShapeOwnerGetShapeCount((uint)owner); i++)
                {
                    if (Extent(body.ShapeOwnerGetShape((uint)owner, i)).Box is not Aabb box) return null;
                    var placed = turn * box;
                    all = all?.Merge(placed) ?? placed;
                }
            }
            return all is Aabb b ? (Of(b.Position), Of(b.End)) : null;
        }

        // a shape's own bounds, kept until it changes
        sealed record Spread(Aabb? Box);
        static readonly System.Runtime.CompilerServices.ConditionalWeakTable<Shape3D, Spread> extents = new();
        static Spread Extent(Shape3D shape) => extents.GetValue(shape, (s) =>
        {
            s.Changed += () => extents.Remove(s);
            return new(s switch
            {
                ConcavePolygonShape3D mesh => Enclosing(mesh.Data),
                ConvexPolygonShape3D hull => Enclosing(hull.Points),
                _ => null,
            });
        });
        static Aabb? Enclosing(Vector3[] points) => points.Length == 0 ? null : points.Skip(1).Aggregate(new Aabb(points[0], Vector3.Zero), (box, p) => box.Expand(p));

        protected override Field? ReadField(long id) =>
            Collider(id) is StaticBody3D body && body.GetChildOrNull<CollisionShape3D>(0) is { Shape: HeightMapShape3D map } shape
                ? new Field(AffineOf(shape.GlobalTransform), map.MapWidth, map.MapDepth, map.MapData, mirrored: true) : null;

        // a body's triangles placed in the world, null unless each of its shapes is a mesh
        protected override Meshes? ReadMeshes(long id)
        {
            if (Collider(id) is not CollisionObject3D body) return null;
            var parts = new List<(Triangles, Affine)>();
            foreach (var owner in body.GetShapeOwners())
            {
                var toWorld = AffineOf(body.GlobalTransform * body.ShapeOwnerGetTransform((uint)owner));
                for (var i = 0; i < body.ShapeOwnerGetShapeCount((uint)owner); i++)
                {
                    if (body.ShapeOwnerGetShape((uint)owner, i) is not ConcavePolygonShape3D shape) return null;
                    parts.Add((TrianglesOf(shape), toWorld));
                }
            }
            return parts.Count > 0 ? new Meshes(parts.ToArray()) : null;
        }

        static Affine AffineOf(Transform3D t) => new(Of(t.Basis.X), Of(t.Basis.Y), Of(t.Basis.Z), Of(t.Origin));

        // a mesh shape's triangles, kept until it changes; Godot's faces wind clockwise, so each is read back the other way,
        // counter-clockwise as glTF's and the reference's
        static readonly System.Runtime.CompilerServices.ConditionalWeakTable<ConcavePolygonShape3D, Triangles> triangles = new();
        static Triangles TrianglesOf(ConcavePolygonShape3D shape) => triangles.GetValue(shape, (s) =>
        {
            s.Changed += () => triangles.Remove(s);
            var corners = s.Data.Select(Of).ToArray();
            for (var i = 0; i + 2 < corners.Length; i += 3) (corners[i + 1], corners[i + 2]) = (corners[i + 2], corners[i + 1]);
            return new(corners);
        });

        protected override long Lay(Prop p)
        {
            if (props is null) throw new InvalidOperationException("props laid in a World given no scene to lay them in");
            var corners = p.Triangles.Select((v) => new Vector3((float)(v.X * p.Scale.X), (float)(v.Y * p.Scale.Y), (float)(v.Z * p.Scale.Z))).ToArray();
            var lo = corners.Aggregate((a, b) => a.Min(b));
            var hi = corners.Aggregate((a, b) => a.Max(b));
            var turn = new Basis(new Quaternion((float)p.Turn.X, (float)p.Turn.Y, (float)p.Turn.Z, (float)p.Turn.W));
            var body = Level.Marked(new StaticBody3D { Name = "prop", Transform = new Transform3D(turn, ToGodot(p.At)) }, p.Tags, p.Name);
            body.AddChild(new CollisionShape3D { Shape = new ConcavePolygonShape3D { Data = corners, BackfaceCollision = true } });
            var bounds = Level.Marked(new Area3D { Name = "bounds", Monitoring = false }, p.Tags, p.Name);
            bounds.SetMeta("solid", true);
            bounds.AddChild(new CollisionShape3D { Position = (lo + hi) / 2, Shape = new BoxShape3D { Size = hi - lo } });
            body.AddChild(bounds);
            props.AddChild(body);
            return (long)body.GetInstanceId();
        }

        protected override void Unlay(long id)
        {
            var body = (Node)Collider(id)!;
            props!.RemoveChild(body);
            body.Free();
        }
    }
}
