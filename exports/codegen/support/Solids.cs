// The World's solids met in doubles as the reference World meets them (src/engines/babylon): boxes standing on the
// ground and triangle meshes. Each engine's World reads its colliders into these, so every engine meets them alike.
using System;

namespace Aya
{
  // a place and turn in doubles, its columns the axes: Point(p) = X * p.X + Y * p.Y + Z * p.Z + Origin
  public readonly struct Affine
  {
    public Vec3 X { get; }
    public Vec3 Y { get; }
    public Vec3 Z { get; }
    public Vec3 Origin { get; }
    public Affine(Vec3 x, Vec3 y, Vec3 z, Vec3 origin) { X = x; Y = y; Z = z; Origin = origin; }
    public Vec3 Direction(Vec3 d) => X * d.X + Y * d.Y + Z * d.Z;
    public Vec3 Point(Vec3 p) => Direction(p) + Origin;
    public double Determinant => X.Dot(Y.Cross(Z));
    public Affine Inverse()
    {
      var det = Determinant;
      Vec3 r0 = Y.Cross(Z) * (1 / det), r1 = Z.Cross(X) * (1 / det), r2 = X.Cross(Y) * (1 / det);
      return new Affine(new(r0.X, r1.X, r2.X), new(r0.Y, r1.Y, r2.Y), new(r0.Z, r1.Z, r2.Z), -new Vec3(r0.Dot(Origin), r1.Dot(Origin), r2.Dot(Origin)));
    }
  }

  // a box collider in the world: centre, unit axes, half sizes, its turn as an item's (its yaw, and its pitch where its up
  // is tipped)
  public readonly struct Box
  {
    public Vec3 Centre { get; }
    public Vec3 AxisX { get; }
    public Vec3 AxisY { get; }
    public Vec3 AxisZ { get; }
    public Vec3 Half { get; }
    public double Yaw { get; }
    public double Pitch { get; }
    public Box(Vec3 centre, Vec3 axisX, Vec3 axisY, Vec3 axisZ, Vec3 half, double yaw, double pitch = 0)
    {
      Centre = centre; AxisX = axisX; AxisY = axisY; AxisZ = axisZ; Half = half; Yaw = yaw; Pitch = pitch;
    }
    public Vec3 Local(Vec3 p) { var d = p - Centre; return new(d.Dot(AxisX), d.Dot(AxisY), d.Dot(AxisZ)); }
    public Vec3 World(Vec3 l) => AxisX * l.X + AxisY * l.Y + AxisZ * l.Z;
    public Vec3 Axis(int k) => k == 0 ? AxisX : k == 1 ? AxisY : AxisZ;
    public Box Widened(Vec3 by) => new(Centre, AxisX, AxisY, AxisZ, Half + by, Yaw, Pitch);
    // half its extent along each world axis
    public Vec3 Extent => new(Spread(0), Spread(1), Spread(2));
    double Spread(int i) => Math.Abs(AxisX[i]) * Half.X + Math.Abs(AxisY[i]) * Half.Y + Math.Abs(AxisZ[i]) * Half.Z;
    public static Box Yawed(Vec3 centre, double yaw, Vec3 size) =>
      new(centre, new(Math.Cos(yaw), 0, -Math.Sin(yaw)), new(0, 1, 0), new(Math.Sin(yaw), 0, Math.Cos(yaw)), size * 0.5, yaw);

    // its point nearest p
    public Vec3 Nearest(Vec3 p)
    {
      var l = Local(p);
      return Centre + World(new(Math.Clamp(l.X, -Half.X, Half.X), Math.Clamp(l.Y, -Half.Y, Half.Y), Math.Clamp(l.Z, -Half.Z, Half.Z)));
    }

    // standing on the ground: open below
    Vec3 Outside(Vec3 l) => new(Math.Abs(l.X) - Half.X, l.Y - Half.Y, Math.Abs(l.Z) - Half.Z);

    public double StandingDistance(Vec3 p)
    {
      var o = Outside(Local(p));
      return new Vec3(Math.Max(o.X, 0), Math.Max(o.Y, 0), Math.Max(o.Z, 0)).Length() + Math.Min(Math.Max(o.X, Math.Max(o.Y, o.Z)), 0);
    }

    // (inside a box, faces this near the nearest are as near: the normal on a tie between them is their mean)
    public const double Width = 1e-6;

    public Vec3 StandingNormal(Vec3 p)
    {
      var l = Local(p);
      var o = Outside(l);
      var most = Math.Max(o.X, Math.Max(o.Y, o.Z));
      var g = most < 0 ? new Vec3(o.X > most - Width ? 1 : 0, o.Y > most - Width ? 1 : 0, o.Z > most - Width ? 1 : 0) : new Vec3(Math.Max(o.X, 0), Math.Max(o.Y, 0), Math.Max(o.Z, 0));
      return World(new Vec3(g.X * Math.Sign(l.X), g.Y, g.Z * Math.Sign(l.Z))).Normalized();
    }

    // where a ray from outside first meets it, and that face's outward normal (the slab method)
    public (double, Vec3)? Entering(Vec3 from, Vec3 dir)
    {
      var o = Local(from);
      var d = new Vec3(dir.Dot(AxisX), dir.Dot(AxisY), dir.Dot(AxisZ));
      double near = double.NegativeInfinity, farthest = double.PositiveInfinity; var axis = -1;
      for (var k = 0; k < 3; k++)
      {
        if (Math.Abs(d[k]) < 1e-12) { if (Math.Abs(o[k]) > Half[k]) return null; continue; }
        double t1 = (-Half[k] - o[k]) / d[k], t2 = (Half[k] - o[k]) / d[k];
        if (t1 > t2) (t1, t2) = (t2, t1);
        if (t1 > near) { near = t1; axis = k; }
        farthest = Math.Min(farthest, t2);
      }
      return axis < 0 || near > farthest || near < 0 ? null : (near, Axis(axis) * -Math.Sign(d[axis]));
    }

    // where a ray from inside leaves it, and that face's outward normal
    public (double, Vec3)? Leaving(Vec3 from, Vec3 dir)
    {
      var o = Local(from);
      var d = new Vec3(dir.Dot(AxisX), dir.Dot(AxisY), dir.Dot(AxisZ));
      double t1 = double.PositiveInfinity; var axis = -1;
      for (var k = 0; k < 3; k++)
      {
        if (Math.Abs(d[k]) < 1e-12) continue;
        var t = (Math.Sign(d[k]) * Half[k] - o[k]) / d[k];
        if (t < t1) { t1 = t; axis = k; }
      }
      return axis < 0 ? null : (t1, Axis(axis) * Math.Sign(d[axis]));
    }

    // as the ground: a surface met from either side, a ray meeting its top, facing up
    public (double, Vec3)? OnTop(Vec3 from, Vec3 dir)
    {
      var top = Centre + AxisY * Half.Y;
      var across = dir.Dot(AxisY);
      return Math.Abs(across) < 1e-12 ? null : (Math.Max(0, (top - from).Dot(AxisY) / across), AxisY);
    }
  }

  // A mesh's triangles in its own space (each three corners), met by a ray as the reference meets them (Babylon's
  // Ray.intersectsTriangle): within Slack of each triangle's barycentric range, the nearest at or past the ray's start, the
  // first of a tie. A ray's distance is counted in its direction's length, so a ray placed in the mesh's space by its
  // inverse keeps the world's distances.
  public sealed class Triangles
  {
    // (Babylon's Ray.epsilon)
    const double Slack = 1e-3;
    readonly Vec3[] corners;
    readonly Vec3 lo, hi;

    public Triangles(Vec3[] corners)
    {
      this.corners = corners;
      lo = hi = corners.Length > 0 ? corners[0] : default;
      foreach (var c in corners) (lo, hi) = (new(Math.Min(lo.X, c.X), Math.Min(lo.Y, c.Y), Math.Min(lo.Z, c.Z)), new(Math.Max(hi.X, c.X), Math.Max(hi.Y, c.Y), Math.Max(hi.Z, c.Z)));
    }

    // its bounds in the world, placed there by toWorld: its own bounds' corners placed, in doubles, as the reference
    // bounds a mesh (so a point on an edge is in or out of both alike)
    public (Vec3 Lo, Vec3 Hi) Bounds(Affine toWorld)
    {
      Vec3 a = new(double.PositiveInfinity, double.PositiveInfinity, double.PositiveInfinity), b = -a;
      for (var k = 0; k < 8; k++)
      {
        var p = toWorld.Point(new((k & 1) == 0 ? lo.X : hi.X, (k & 2) == 0 ? lo.Y : hi.Y, (k & 4) == 0 ? lo.Z : hi.Z));
        (a, b) = (new(Math.Min(a.X, p.X), Math.Min(a.Y, p.Y), Math.Min(a.Z, p.Z)), new(Math.Max(b.X, p.X), Math.Max(b.Y, p.Y), Math.Max(b.Z, p.Z)));
      }
      return (a, b);
    }

    public (double Distance, Vec3 Normal)? Meet(Vec3 from, Vec3 dir, double far)
    {
      (double Distance, Vec3 Normal)? best = null;
      for (var i = 0; i + 2 < corners.Length; i += 3)
      {
        Vec3 a = corners[i], e1 = corners[i + 1] - a, e2 = corners[i + 2] - a, p = dir.Cross(e2);
        var det = e1.Dot(p);
        if (det == 0) continue;
        Vec3 s = from - a, q = s.Cross(e1);
        double inv = 1 / det, u = s.Dot(p) * inv, v = dir.Dot(q) * inv, t = e2.Dot(q) * inv;
        if (u < -Slack || u > 1 + Slack || v < -Slack || u + v > 1 + Slack || t < 0 || t > far) continue;
        if (best is null || t < best.Value.Distance) best = (t, e1.Cross(e2));
      }
      return best;
    }
  }

  // A collider's triangle meshes placed in the world, met as the reference meets a mesh (Babylon's Mesh.intersects): a ray
  // first meets their bounds, then the nearest of their triangles, each in its own space. A hit's normal is its face's by
  // its winding, turned with its place, outward where that place mirrors it.
  public sealed class Meshes
  {
    readonly (Triangles Triangles, Affine ToLocal, Affine ToWorld)[] parts;
    readonly Vec3 lo, hi;

    public Meshes((Triangles Triangles, Affine ToWorld)[] placed)
    {
      parts = Array.ConvertAll(placed, (p) => (p.Triangles, p.ToWorld.Inverse(), p.ToWorld));
      lo = new(double.PositiveInfinity, double.PositiveInfinity, double.PositiveInfinity);
      hi = -lo;
      foreach (var (triangles, toWorld) in placed)
      {
        var (a, b) = triangles.Bounds(toWorld);
        (lo, hi) = (new(Math.Min(lo.X, a.X), Math.Min(lo.Y, a.Y), Math.Min(lo.Z, a.Z)), new(Math.Max(hi.X, b.X), Math.Max(hi.Y, b.Y), Math.Max(hi.Z, b.Z)));
      }
    }

    // the nearest meeting within `far` of a ray from `from` along the unit `dir`, and its face's normal
    public (double Distance, Vec3 Normal)? Meet(Vec3 from, Vec3 dir, double far)
    {
      if (!Crosses(from, dir)) return null;
      (double Distance, Vec3 Normal)? best = null;
      foreach (var (triangles, toLocal, toWorld) in parts)
        if (triangles.Meet(toLocal.Point(from), toLocal.Direction(dir), far) is var (t, n) && (best is null || t < best.Value.Distance))
          best = (t, (toWorld.Direction(n) * Math.Sign(toWorld.Determinant)).Normalized());
      return best;
    }

    // the highest point of them under (x, z), met by a ray down from `high`, and its face's normal there
    public (double Height, Vec3 Normal)? Down(double x, double z, double high) => Meet(new(x, high, z), new(0, -1, 0), 2 * high) is var (t, n) ? (high - t, n) : null;

    // whether a ray meets their bounds at or past its start (Babylon's Ray.intersectsBoxMinMax)
    bool Crosses(Vec3 from, Vec3 dir)
    {
      double near = 0, far = double.MaxValue;
      for (var k = 0; k < 3; k++)
      {
        if (Math.Abs(dir[k]) < 1e-7) { if (from[k] < lo[k] || from[k] > hi[k]) return false; continue; }
        double inv = 1 / dir[k], a = (lo[k] - from[k]) * inv, b = (hi[k] - from[k]) * inv;
        if (b == double.NegativeInfinity) b = double.PositiveInfinity;
        if (a > b) (a, b) = (b, a);
        near = Math.Max(a, near);
        far = Math.Min(b, far);
        if (near > far) return false;
      }
      return true;
    }
  }

  public static class Solids
  {
    // the least of a convex f along a segment `span` m long, and where on [0, 1], by thirds until Box.Width m wide
    // (src/motion/least.js)
    public static (double Value, double At) Least(Func<double, double> f, double span)
    {
      double lo = 0, hi = 1;
      while ((hi - lo) * span > Box.Width)
      {
        double a = lo + (hi - lo) / 3, c = hi - (hi - lo) / 3;
        if (f(a) < f(c)) hi = c; else lo = a;
      }
      var t = (lo + hi) / 2;
      return (f(t), t);
    }
  }
}
