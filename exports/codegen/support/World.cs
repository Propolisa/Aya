// The World contract (src/motion/contracts.js) as an engine implements it by hand: the scene queries the runtime asks,
// answered from the engine's live scene. Plain structs, no engine types, in the axes the runtime is handed.
#nullable enable
namespace Aya
{
    public readonly struct Vec3
    {
        public double X { get; }
        public double Y { get; }
        public double Z { get; }
        public Vec3(double x, double y, double z) { X = x; Y = y; Z = z; }
        public static Vec3 From(double[] a) => new(a[0], a[1], a[2]);
        public double[] ToArray() => new[] { X, Y, Z };
        public static Vec3 operator +(Vec3 a, Vec3 b) => new(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
        public static Vec3 operator -(Vec3 a, Vec3 b) => new(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
        public static Vec3 operator -(Vec3 a) => new(-a.X, -a.Y, -a.Z);
        public static Vec3 operator *(Vec3 a, double k) => new(a.X * k, a.Y * k, a.Z * k);
        public double this[int k] => k == 0 ? X : k == 1 ? Y : Z;
        public double Dot(Vec3 b) => X * b.X + Y * b.Y + Z * b.Z;
        public Vec3 Cross(Vec3 b) => new(Y * b.Z - Z * b.Y, Z * b.X - X * b.Z, X * b.Y - Y * b.X);
        public double Length() => System.Math.Sqrt(Dot(this));
        public Vec3 Normalized() { var l = Length(); return l == 0 ? this : this * (1 / l); }
        public Vec3 Lerp(Vec3 b, double t) => this + (b - this) * t;
    }

    // a turn as [w, x, y, z]
    public readonly struct Quat
    {
        public double W { get; }
        public double X { get; }
        public double Y { get; }
        public double Z { get; }
        public Quat(double w, double x, double y, double z) { W = w; X = x; Y = y; Z = z; }
    }

    // where a thing is now: its place and turn
    public readonly struct Placement
    {
        public Vec3 At { get; }
        public Quat Turn { get; }
        public Placement(Vec3 at, Quat turn) { At = at; Turn = turn; }
    }

    public readonly struct Surface
    {
        public double Height { get; }
        public long Id { get; }
        public string[] Tags { get; }
        public Surface(double height, long id, string[] tags) { Height = height; Id = id; Tags = tags; }
    }

    public readonly struct Hit
    {
        public Vec3 At { get; }
        public Vec3 Normal { get; }
        public string[] Tags { get; }
        public object? Data { get; }
        public long Id { get; }
        public Placement? Placement { get; }
        public Hit(Vec3 at, Vec3 normal, string[] tags, object? data, long id, Placement? placement) { At = at; Normal = normal; Tags = tags; Data = data; Id = id; Placement = placement; }
    }

    public readonly struct Contact
    {
        public Vec3 At { get; }
        public Vec3 Normal { get; }
        public Contact(Vec3 at, Vec3 normal) { At = at; Normal = normal; }
    }

    // a tagged thing near a point, at its nearest point to it
    public readonly struct Mark
    {
        public Vec3 At { get; }
        public string[] Tags { get; }
        public string Name { get; }
        public Vec3 Centre { get; }
        public Vec3 Size { get; }
        public double Yaw { get; }
        public double Pitch { get; }
        public Mark(Vec3 at, string[] tags, string name, Vec3 centre, Vec3 size, double yaw, double pitch) { At = at; Tags = tags; Name = name; Centre = centre; Size = size; Yaw = yaw; Pitch = pitch; }
    }

    // how deep a capsule passes into what it is in, and the way out there
    public readonly struct Depth
    {
        public double Amount { get; }
        public string Into { get; }
        public Vec3 At { get; }
        public Vec3 Normal { get; }
        public Depth(double amount, string into, Vec3 at, Vec3 normal) { Amount = amount; Into = into; At = at; Normal = normal; }
    }

    // an item where the runtime has it, standing in the world with its size
    public readonly struct Thing
    {
        public string Name { get; }
        public Vec3 At { get; }
        public double Yaw { get; }
        public Vec3? Size { get; }
        public Thing(string name, Vec3 at, double yaw, Vec3? size) { Name = name; At = at; Yaw = yaw; Size = size; }
    }

    // a prop a Character lays in the scene (src/motion/shapes.js laidProps): its shape's triangles about its centre, three
    // corners each, wound as Babylon's front faces in the runtime's axes, placed by its turn and scale
    public readonly struct Prop
    {
        public string Id { get; }
        public string Name { get; }
        public string[] Tags { get; }
        public object? Data { get; }
        public Vec3[] Triangles { get; }
        public Vec3 At { get; }
        public Quat Turn { get; }
        public Vec3 Scale { get; }
        public Prop(string id, string name, string[] tags, object? data, Vec3[] triangles, Vec3 at, Quat turn, Vec3 scale) { Id = id; Name = name; Tags = tags; Data = data; Triangles = triangles; At = at; Turn = turn; Scale = scale; }
    }

    public interface IWorld
    {
        double? Ground(double x, double z);
        Surface? SurfaceAt(double x, double z);
        Hit? Ray(Vec3 from, Vec3 dir, double far);
        Placement? PlacementOf(long id);
        Contact? Sweep(double radius, Vec3 from, Vec3 to);
        Mark[] Markup(Vec3 at, double radius);
        Depth? Overlap(Vec3 a, Vec3 b, double radius, Thing[] things);
        // the props laid this frame, in place of the last frame's
        void Props(Prop[] laid);
    }
}
