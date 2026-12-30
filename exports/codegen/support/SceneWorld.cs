// The World (src/motion/contracts.js) answered from an engine's live scene, the same in every engine. Its behaviours are
// the reference World's (exports/README.md): a sweep is five rays, a box stands on the ground open below, a ray from
// inside a box meets the face it leaves by, the ground counts as markup. Boxes, heightfields and triangles are met in
// doubles (Solids.cs); an engine gathers its colliders near a point, reads their shapes and meets any other shape by
// its own ray. What is around a point is read once while the scene holds still, as a character controller gathers its
// surroundings once a step.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;

namespace Aya
{
  // what a query met: its collider, its box (null for any other shape), whether it is the ground or tagged at all, an area
  // and one standing for a solid, and where a ray met it
  public readonly struct Met
  {
    public long Id { get; }
    public Box? Box { get; }
    public bool Ground { get; }
    public bool Tagged { get; }
    public bool Area { get; }
    public bool Solid { get; }
    public Vec3 At { get; }
    public Vec3 Normal { get; }
    public Met(long id, Box? box, bool ground, bool tagged, bool area, bool solid, Vec3 at = default, Vec3 normal = default)
    {
      Id = id; Box = box; Ground = ground; Tagged = tagged; Area = area; Solid = solid; At = at; Normal = normal;
    }
  }

  public abstract class SceneWorld : IWorld
  {
    // (m a downward query starts from; m apart the ground is sampled along a capsule, m off it either end must come for it
    // to count; m off the ground an item's bottom is taken as resting; m a box's sides are widened by, so a point on its
    // edge stands on it)
    protected const double High = 1000, Sample = 0.1, Clear = 0.3, Resting = 0.05, Edge = 1e-6;
    // (m: a column's half width, wide enough for an engine's shape queries to meet a mesh in it; what it finds is then
    // met exactly)
    public const double Reach = 1e-3;
    // (m either side of a point the solids around it are gathered)
    protected const double Near = 2;
    // (m: hits a sweep's rays make this close are one distance, the earlier ray's taken)
    const double Tie = 1e-5;

    // ---- what an engine answers from its live scene

    // its frame: what was gathered is kept while it holds
    protected abstract (ulong, ulong) Frame { get; }
    // the solids in the column through (x, z), Near either side
    protected abstract Met[] Column(double x, double z);
    // the solids a sphere touches, areas too when asked, or only the ground's
    protected abstract Met[] Within(Vec3 centre, double radius, bool areas, bool groundOnly = false);
    // the solids a point is inside
    protected abstract Met[] Inside(Vec3 p);
    // the first solid a segment meets (front: only from the side its faces look to; only: that one collider)
    protected abstract Met? Cast(Vec3 from, Vec3 to, bool groundOnly = false, bool front = false, long only = 0);
    // a collider's heightfield, its triangles, or the bounds of its points where they are known; null for other shapes
    protected abstract Field? ReadField(long id);
    protected abstract Meshes? ReadMeshes(long id);
    protected abstract (Vec3 Lo, Vec3 Hi)? BoundsOf(long id);
    public abstract string[] TagsOf(long id);
    public abstract string NameOf(long id);
    // what a ray's hit on it carries, besides a prop's data
    protected abstract object? DataOf(long id);
    protected abstract Placement? PlaceOf(long id);
    // a prop laid as a static body of its triangles, scaled, with a box over them its markup and overlap read: its body
    protected abstract long Lay(Prop p);
    protected abstract void Unlay(long body);

    // the first solid under (x, z): found from High, then met again by a ray a metre either side of it, as a 32-bit ray
    // from High holds its point to a tenth of a millimetre only
    protected virtual Met? DownFrom(double x, double z, bool groundOnly) =>
      Cast(new Vec3(x, High, z), new Vec3(x, -High, z), groundOnly) is Met far ? Cast(new Vec3(x, far.At.Y + 1, z), new Vec3(x, far.At.Y - 1, z), groundOnly) ?? far : null;

    // a scene keeps its points as 32-bit floats: heights answered to the hundredth of a millimetre they hold
    protected static double Held(double v) => Math.Round(v * 1e5) / 1e5;
    static Vec3 HeldUp(Vec3 p) => new(p.X, Held(p.Y), p.Z);
    static Vec3 HeldAll(Vec3 p) => new(Held(p.X), Held(p.Y), Held(p.Z));

    // ---- kept while the scene holds still, until props are laid (a Character's update ends laying them) or it steps

    readonly List<(double X, double Z, Met[] Met, (Vec3 Lo, Vec3 Hi)?[] Others)> near = new();
    readonly Dictionary<(float, float, bool), Met?> under = new();
    readonly Dictionary<long, Field?> fields = new();
    readonly Dictionary<long, Meshes?> meshes = new();
    (ulong, ulong) still;
    // (the props laid, each by its own id: its body and where it stands; and their data by body)
    readonly Dictionary<string, (long Body, Placed Key)> laid = new();
    readonly Dictionary<long, object?> data = new();

    void Settle()
    {
      var now = Frame;
      if (now == still) return;
      still = now;
      Stir();
    }

    void Stir()
    {
      near.Clear();
      under.Clear();
      fields.Clear();
      meshes.Clear();
    }

    Field? FieldOf(Met m)
    {
      Settle();
      if (fields.TryGetValue(m.Id, out var known)) return known;
      return fields[m.Id] = m.Box is null ? ReadField(m.Id) : null;
    }

    Meshes? MeshesOf(Met m)
    {
      Settle();
      if (meshes.TryGetValue(m.Id, out var known)) return known;
      return meshes[m.Id] = m.Box is null ? ReadMeshes(m.Id) : null;
    }

    // a shape met by rays alone: not a box, a heightfield or triangles
    bool Other(Met m) => m.Box is null && FieldOf(m) is null && MeshesOf(m) is null;

    // the solids around (x, z), and the bounds of those met by rays alone (null where unknown)
    (Met[] Met, (Vec3 Lo, Vec3 Hi)?[] Others) Around(double x, double z)
    {
      Settle();
      foreach (var n in near)
        if (Math.Abs(x - n.X) <= Near - Reach && Math.Abs(z - n.Z) <= Near - Reach) return (n.Met, n.Others);
      var met = Column(x, z);
      var others = met.Where(Other).Select((m) => BoundsOf(m.Id)).ToArray();
      near.Add((x, z, met, others));
      return (met, others);
    }

    // whether bounds stand over (x, z), a column's width either side
    static bool Over((Vec3 Lo, Vec3 Hi)? bounds, double x, double z) => !(bounds is var (lo, hi))
      || (x >= lo.X - Reach && x <= hi.X + Reach && z >= lo.Z - Reach && z <= hi.Z + Reach);

    // the highest solid over (x, z): boxes in doubles, a hair wider than they are, heightfields and triangles in doubles,
    // any other shape as the engine meets it; the ground loses a tie
    (double Height, Met Met)? Top(double x, double z, bool groundOnly = false)
    {
      (double Height, Met Met)? best = null;
      void Offer(double h, Met m)
      {
        if (groundOnly && !m.Ground) return;
        if (best is null || h > best.Value.Height || (h == best.Value.Height && best.Value.Met.Ground)) best = (h, m);
      }
      var down = new Vec3(0, -1, 0);
      var (around, others) = Around(x, z);
      foreach (var m in around)
      {
        if (FieldOf(m) is Field field) { if (field.Covers(x, z)) Offer(Held(field.Height(x, z)), m); }
        else if (m.Box is Box b && b.Widened(new Vec3(Edge, 0, Edge)).Entering(new Vec3(x, High, z), down) is var (t, _)) Offer(Held(High - t), m);
        else if (MeshesOf(m)?.Down(x, z, High) is var (h, _)) Offer(Held(h), m);
      }
      // (a shape met by rays alone over the point is met by a ray, as the engine meets it)
      var over = others.Where((o) => Over(o, x, z)).ToArray();
      if (over.Length > 0 && Through(x, z, groundOnly, over) is Met hit && Other(hit)) Offer(Held(hit.At.Y), hit);
      return best;
    }

    Met? Down(double x, double z, bool groundOnly)
    {
      Settle();
      var key = ((float)x, (float)z, groundOnly);
      if (under.TryGetValue(key, out var met)) return met;
      return under[key] = DownFrom(key.Item1, key.Item2, groundOnly);
    }

    // the first solid under (x, z), met by one ray through the bounds over it where all are known
    Met? Through(double x, double z, bool groundOnly, (Vec3 Lo, Vec3 Hi)?[] over)
    {
      if (over.Any((o) => o is null)) return Down(x, z, groundOnly);
      Vec3 At(double y) => new(x, (float)y, z);
      return Cast(At(over.Max((o) => o!.Value.Hi.Y) + 1), At(over.Min((o) => o!.Value.Lo.Y) - 1), groundOnly);
    }

    public double? Ground(double x, double z) => Top(x, z)?.Height;

    public Surface? SurfaceAt(double x, double z) => Top(x, z) is var (h, m) ? new Surface(h, m.Id, TagsOf(m.Id)) : null;

    double Terrain(double x, double z) => Top(x, z, groundOnly: true)?.Height ?? 0;

    // the terrain's normal under (x, z): a box ground's up, a heightfield's or a mesh's its triangle's there
    Vec3 TerrainNormal(double x, double z) => !(Top(x, z, groundOnly: true) is var (_, m)) || m.Box is not null ? new Vec3(0, 1, 0)
      : FieldOf(m) is Field field ? field.Normal(x, z) : MeshesOf(m)?.Down(x, z, High) is var (_, n) ? n
      : Down(x, z, true) is Met hit ? hit.Normal : new Vec3(0, 1, 0);

    // the nearest meeting of a ray with a solid: meshes met by their triangles; any other shape found by the engine and
    // placed in doubles on a box's faces, entering it, or from inside a box, leaving it
    (double Distance, Vec3 At, Vec3 Normal, Met Met)? Pick(Vec3 from, Vec3 dir, double far)
    {
      (double Distance, Vec3, Vec3, Met)? best = null;
      foreach (var m in Within(from + dir * (far / 2), far / 2 + Reach, areas: false))
        if (MeshesOf(m)?.Meet(from, dir, far) is var (tm, nm) && (best is null || tm < best.Value.Distance)) best = (tm, from + dir * tm, nm, m);
      if (Cast(from, from + dir * far) is Met hit && FieldOf(hit) is null && MeshesOf(hit) is null)
      {
        var exact = hit.Box is Box box ? (hit.Ground ? box.OnTop(from, dir) : null) ?? box.Entering(from, dir) : null;
        var (t, n) = exact ?? Again(hit, from, dir);
        if (best is null || t < best.Value.Distance) best = (t, from + dir * t, n, hit);
      }
      foreach (var inside in Inside(from))
      {
        if (!(inside.Box is Box b) || inside.Ground) continue;
        // (leaving a box wins a tie with what the ray meets there, as the reference World has it)
        if (b.Leaving(from, dir) is var (t, n) && t <= far && (best is null || t <= best.Value.Distance + 1e-5)) best = (t, from + dir * t, n, inside);
      }
      if (Under(from, dir, far) is var (tu, nu, below) && (best is null || tu < best.Value.Distance)) best = (tu, from + dir * tu, nu, below);
      foreach (var ground in Within(from + dir * (far / 2), far / 2 + Reach, areas: false, groundOnly: true))
        if (FieldOf(ground) is Field field && field.Meet(from, dir, far) is double t && (best is null || t < best.Value.Distance))
        {
          var at = from + dir * t;
          best = (t, at, TerrainNormal(at.X, at.Z), ground);
        }
      return best;
    }

    // a heightfield is solid below its surface, as the app's ground meshes are: a ray starting under one meets it where it
    // enters its bounds
    (double, Vec3, Met)? Under(Vec3 from, Vec3 dir, double far)
    {
      if (!(Top(from.X, from.Z, groundOnly: true) is var (height, met)) || from.Y > height || !(FieldOf(met)?.Lowest is double lowest)) return null;
      var t = from.Y >= lowest - Edge ? 0 : dir.Y > 0 ? (lowest - Edge - from.Y) / dir.Y : double.PositiveInfinity;
      if (t > far) return null;
      var at = from + dir * t;
      return (t, TerrainNormal(at.X, at.Z), met);
    }

    // a hit's collider met again by a ray a centimetre either side of it, as a 32-bit ray holds its point to its length's
    // precision (another solid touching it there passed over). Its normal is its face's, as a mesh's winding has it: met
    // from behind (missed from the front), the engine's faces the ray.
    (double, Vec3) Again(Met hit, Vec3 from, Vec3 dir)
    {
      Vec3 a = hit.At - dir * 0.01, b = hit.At + dir * 0.01;
      var met = Cast(a, b, only: hit.Id) ?? hit;
      return ((met.At - from).Dot(dir), Cast(a, b, front: true, only: hit.Id) is null ? -met.Normal : met.Normal);
    }

    public Placement? PlacementOf(long id) => PlaceOf(id);

    public Hit? Ray(Vec3 from, Vec3 dir, double far)
    {
      if (!(Pick(from, dir.Normalized(), far) is var (_, at, normal, met))) return null;
      return new Hit(HeldUp(at), HeldAll(normal), TagsOf(met.Id), DataOf(met.Id) ?? data.GetValueOrDefault(met.Id), met.Id, PlaceOf(met.Id));
    }

    // five rays: the centre's and four around it at the radius; of hits at one distance, the earlier ray's
    public Contact? Sweep(double radius, Vec3 from, Vec3 to)
    {
      var d = to - from;
      var far = d.Length();
      if (far == 0) return null;
      var dir = d * (1 / far);
      var side = dir.Cross(Math.Abs(dir.Y) > 0.9 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0)).Normalized();
      var up = side.Cross(dir);
      var nearest = new[] { new Vec3(0, 0, 0), side * radius, -side * radius, up * radius, -up * radius }
        .Select((o) => Pick(from + o, dir, far + radius))
        .Aggregate(default((double Distance, Vec3, Vec3, Met)?), (best, h) => h is var (dh, _, _, _) && (best is null || dh < best.Value.Distance - Tie) ? h : best);
      return nearest is var (_, at, normal, _) ? new Contact(HeldUp(at), HeldAll(normal)) : null;
    }

    public Mark[] Markup(Vec3 at, double radius)
    {
      var marks = new List<Mark>();
      foreach (var m in Within(at, radius, areas: true))
      {
        if (!m.Tagged || !(m.Box is Box b)) continue;
        var tags = TagsOf(m.Id);
        var held = HeldUp(tags.Contains("water") ? new Vec3(at.X, b.Centre.Y + b.Half.Y, at.Z) : b.Nearest(at));
        if (Math.Sqrt(Math.Pow(held.X - at.X, 2) + Math.Pow(held.Y - at.Y, 2) + Math.Pow(held.Z - at.Z, 2)) <= radius)
          marks.Add(new Mark(held, tags, NameOf(m.Id), HeldUp(b.Centre), HeldAll(b.Half * 2), b.Yaw, b.Pitch));
      }
      return marks.ToArray();
    }

    // each prop kept while it is given where it was, laid again when it moves
    public void Props(Prop[] given)
    {
      Stir();
      var ids = new HashSet<string>(given.Select((p) => p.Id));
      foreach (var e in laid.Where((e) => !ids.Contains(e.Key)).ToArray()) Remove(e.Key, e.Value.Body);
      foreach (var p in given)
      {
        var key = new Placed(p.At, p.Turn, p.Scale, string.Join(" ", p.Tags), p.Triangles.Length);
        if (laid.TryGetValue(p.Id, out var had))
        {
          if (had.Key.Equals(key)) { data[had.Body] = p.Data; continue; }
          Remove(p.Id, had.Body);
        }
        var body = Lay(p);
        laid[p.Id] = (body, key);
        data[body] = p.Data;
      }
    }

    // where a prop was laid, as it was given
    sealed record Placed(Vec3 At, Quat Turn, Vec3 Scale, string Tags, int Corners);

    void Remove(string id, long body)
    {
      data.Remove(body);
      laid.Remove(id);
      Unlay(body);
    }

    public Depth? Overlap(Vec3 a, Vec3 b, double radius, Thing[] things)
    {
      Vec3 Along(double t) => a.Lerp(b, t);
      Depth? worst = null;
      if (Math.Min(a.Y - Terrain(a.X, a.Z), b.Y - Terrain(b.X, b.Z)) - radius <= Clear)
      {
        var n = Math.Max(1, (int)Math.Ceiling((b - a).Length() / Sample));
        double gap = double.PositiveInfinity; var lowest = a;
        for (var k = 0; k <= n; k++) { var q = Along((double)k / n); var h = q.Y - Terrain(q.X, q.Z); if (h < gap) { gap = h; lowest = q; } }
        // (its depth along the terrain's normal there)
        var normal = TerrainNormal(lowest.X, lowest.Z);
        worst = new Depth(radius - gap * normal.Y, "the ground", lowest, normal);
      }
      void Deeper(Box box, string into)
      {
        var (distance, t) = Solids.Least((s) => box.StandingDistance(Along(s)), (b - a).Length());
        if (worst is not null && radius - distance <= worst.Value.Amount) return;
        worst = new Depth(radius - distance, into, Along(t), box.StandingNormal(Along(t)));
      }
      // (a solid counts when its bounds come within the radius of the capsule's in x and z, its top over its lowest)
      Vec3 lo = new(Math.Min(a.X, b.X), Math.Min(a.Y, b.Y), Math.Min(a.Z, b.Z)), hi = new(Math.Max(a.X, b.X), Math.Max(a.Y, b.Y), Math.Max(a.Z, b.Z));
      var named = new HashSet<string>(things.Select((t) => t.Name));
      // (a mesh is read by its bounds, an area over it: a solid's, or an item's laid in the scene)
      foreach (var m in Within(Along(0.5), radius + (b - a).Length() / 2 + 1, areas: true))
      {
        if (!(m.Box is Box box) || m.Ground || (m.Area && !m.Solid && !TagsOf(m.Id).Contains("item"))) continue;
        var e = box.Extent;
        var close = box.Centre.X - e.X - radius <= hi.X && box.Centre.X + e.X + radius >= lo.X && box.Centre.Z - e.Z - radius <= hi.Z
          && box.Centre.Z + e.Z + radius >= lo.Z && lo.Y - radius <= box.Centre.Y + e.Y;
        if (close && NameOf(m.Id) is var name && !named.Contains(name)) Deeper(box, name);
      }
      foreach (var t in things)
      {
        if (!(t.Size is Vec3 size) || t.At.Y - size.Y / 2 - Terrain(t.At.X, t.At.Z) >= Resting) continue;
        Deeper(Box.Yawed(t.At, t.Yaw, size), t.Name);
      }
      return worst;
    }
  }

  // A heightfield, a grid of heights a cell apart about its centre placed by toWorld, met by a ray as the app meets its
  // ground meshes (engines/babylon groundHit): within its bounds, stepped March m across its heights until under them, then
  // halved to a tenth of a millimetre. An engine's own ray on a heightfield missed one grazing a 0.5 m cell 1.6 mm deep.
  public sealed class Field
  {
    const double March = 0.05, Hair = 1e-9, Edge = 1e-6;
    readonly Affine toWorld, toLocal;
    readonly int width, depth;
    readonly float[] heights;
    readonly double right;
    readonly Vec3 lo, hi;
    // (its lowest point's height)
    public double Lowest { get; }

    // heights: width a row, depth rows, in its own units; mirrored: the world's x the app's mirrored (canonical axes, Godot's)
    public Field(Affine toWorld, int width, int depth, float[] heights, bool mirrored)
    {
      (this.toWorld, this.width, this.depth, this.heights, right) = (toWorld, width, depth, heights, mirrored ? -1 : 1);
      toLocal = toWorld.Inverse();
      double least = heights.Min(), most = heights.Max();
      Lowest = toWorld.Point(new Vec3(0, least, 0)).Y;
      var corners = new[] { -1, 1 }.SelectMany((a) => new[] { -1, 1 }.SelectMany((b) => new[] { least, most }
        .Select((h) => toWorld.Point(new Vec3(a * (width - 1) / 2.0, h, b * (depth - 1) / 2.0))))).ToArray();
      lo = new(corners.Min((c) => c.X), corners.Min((c) => c.Y), corners.Min((c) => c.Z));
      hi = new(corners.Max((c) => c.X), corners.Max((c) => c.Y), corners.Max((c) => c.Z));
    }

    // whether (x, z) is over it
    public bool Covers(double x, double z) => x >= lo.X - SceneWorld.Reach && x <= hi.X + SceneWorld.Reach && z >= lo.Z - SceneWorld.Reach && z <= hi.Z + SceneWorld.Reach;

    // the cell under a point, where in it, and the point in its own space
    (int I, int J, double U, double V, Vec3 Local) Cell(Vec3 at)
    {
      var l = toLocal.Point(at);
      double u = Math.Max(0, Math.Min(l.X + (width - 1) / 2.0, width - 1 - 1e-9)), v = Math.Max(0, Math.Min(l.Z + (depth - 1) / 2.0, depth - 1 - 1e-9));
      int i = (int)u, j = (int)v;
      return (i, j, u - i, v - j, l);
    }

    // its height at (x, z), on the triangle of its cell there
    public double Height(double x, double z)
    {
      var (i, j, fu, fv, l) = Cell(new Vec3(x, 0, z));
      double h00 = heights[j * width + i], h10 = heights[j * width + i + 1], h01 = heights[(j + 1) * width + i], h11 = heights[(j + 1) * width + i + 1];
      var h = fu + fv <= 1 ? h00 + fu * (h10 - h00) + fv * (h01 - h00) : h11 + (1 - fu) * (h01 - h11) + (1 - fv) * (h10 - h11);
      return toWorld.Point(new Vec3(l.X, h, l.Z)).Y;
    }

    // the up normal at (x, z) of its triangle there; on a cell's edge or diagonal, as the app's ground lookup takes it:
    // the triangle toward the app's +x and -z, so looked up a hair that way
    public Vec3 Normal(double x, double z)
    {
      var (i, j, fu, fv, _) = Cell(new Vec3(x + right * 2 * Hair, 0, z - Hair));
      Vec3 At(int a, int b) => toWorld.Point(new Vec3(a - (width - 1) / 2.0, heights[b * width + a], b - (depth - 1) / 2.0));
      var (p, q, r) = fu + fv <= 1 ? (At(i, j), At(i + 1, j), At(i, j + 1)) : (At(i + 1, j + 1), At(i, j + 1), At(i + 1, j));
      var n = (q - p).Cross(r - p).Normalized();
      return n.Y < 0 ? -n : n;
    }

    // where a ray first comes under it, null if it never does within `far`
    public double? Meet(Vec3 from, Vec3 dir, double far)
    {
      double t0 = 0, t1 = far;
      for (var k = 0; k < 3; k++)
      {
        if (Math.Abs(dir[k]) < 1e-12) { if (from[k] < lo[k] - Edge || from[k] > hi[k] + Edge) return null; continue; }
        double a = (lo[k] - Edge - from[k]) / dir[k], b = (hi[k] + Edge - from[k]) / dir[k];
        t0 = Math.Max(t0, Math.Min(a, b));
        t1 = Math.Min(t1, Math.Max(a, b));
        if (t0 > t1) return null;
      }
      bool Under(double t) { var p = from + dir * t; return p.Y <= Height(p.X, p.Z); }
      var step = March / Math.Max(Math.Sqrt(dir.X * dir.X + dir.Z * dir.Z), 1e-9);
      for (double t = t0, last = t0; ; last = t, t = Math.Min(t + step, t1))
      {
        if (Under(t))
        {
          double a = last, b = t;
          while (b - a > 1e-4) { var c = (a + b) / 2; if (Under(c)) b = c; else a = c; }
          return b;
        }
        if (t >= t1) return null;
      }
    }
  }
}
