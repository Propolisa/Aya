// An IWorld (an engine's SceneWorld) handed to the generated runtime as the World value it asks
// (src/motion/contracts.js): each query read from the runtime's values and answered in its shapes
using System.Linq;
using Aya.Js;

namespace Aya
{
    public static class WorldValue
    {
        static V Arr(params double[] xs) { var a = new JsArray(); foreach (var x in xs) a.Push(x); return a; }
        static V Of(Vec3 v) => Arr(v.X, v.Y, v.Z);
        static V Of(string[] tags) { var a = new JsArray(); foreach (var t in tags) a.Push(t); return a; }
        static V Of(Placement? p) => p is Placement f ? Obj(("at", Of(f.At)), ("turn", Arr(f.Turn.W, f.Turn.X, f.Turn.Y, f.Turn.Z))) : V.Null;
        static V Obj(params (string Key, V Value)[] fields) { var o = new JsObject(); foreach (var (k, v) in fields) o.Define(k, v); return o; }
        static Vec3 Vec(V v) => new(R.GetNum(v, 0.0), R.GetNum(v, 1.0), R.GetNum(v, 2.0));
        static V Fn(string name, System.Func<V[], V> f) => R.Fn(name, (self, a) => f(a));

        // an item as the runtime holds it, [name, { at, yaw, size }]
        static Thing ThingOf(V entry)
        {
            var t = R.Get(entry, 1.0);
            var size = R.Get(t, "size");
            var yaw = R.Get(t, "yaw");
            return new Thing(R.Str(R.Get(entry, 0.0)), Vec(R.Get(t, "at")), yaw.IsNullish ? 0 : R.Num(yaw), size.IsNullish ? null : Vec(size));
        }

        // a laid prop as the runtime hands it, its shape's corners read once a shape
        static readonly System.Runtime.CompilerServices.ConditionalWeakTable<object, Vec3[]> shapes = new();
        static Vec3[] CornersOf(V shape) => shapes.GetValue(shape.O!, (_) =>
        {
            var points = R.Get(shape, "points");
            return R.Iter(R.Get(shape, "triangles")).Select((i) => { var k = 3 * R.Num(i); return new Vec3(R.GetNum(points, k), R.GetNum(points, k + 1), R.GetNum(points, k + 2)); }).ToArray();
        });
        static Prop PropOf(V p)
        {
            var turn = R.Get(p, "rotation");
            return new Prop(R.Str(R.Get(p, "id")), R.Str(R.Get(p, "name")), R.Iter(R.Get(p, "tags")).Select((t) => R.Str(t)).ToArray(), R.Get(p, "data"), CornersOf(R.Get(p, "shape")),
                Vec(R.Get(p, "at")), new Quat(R.GetNum(turn, 0.0), R.GetNum(turn, 1.0), R.GetNum(turn, 2.0), R.GetNum(turn, 3.0)), Vec(R.Get(p, "scale")));
        }

        public static V Of(IWorld w) => Obj(
            ("ground", Fn("ground", (a) => w.Ground(R.Num(a[0]), R.Num(a[1])) is double h ? h : V.Null)),
            ("surface", Fn("surface", (a) => w.SurfaceAt(R.Num(a[0]), R.Num(a[1])) is Surface s ? Obj(("height", s.Height), ("id", s.Id), ("tags", Of(s.Tags))) : V.Null)),
            ("ray", Fn("ray", (a) => w.Ray(Vec(a[0]), Vec(a[1]), R.Num(a[2])) is Hit h
                ? Obj(("at", Of(h.At)), ("normal", Of(h.Normal)), ("tags", Of(h.Tags)), ("data", h.Data is V data ? data : V.Null), ("id", h.Id), ("frame", Of(h.Placement))) : V.Null)),
            ("frame", Fn("frame", (a) => Of(w.PlacementOf((long)R.Num(a[0]))))),
            ("sweep", Fn("sweep", (a) => w.Sweep(R.Num(a[0]), Vec(a[1]), Vec(a[2])) is Contact c ? Obj(("at", Of(c.At)), ("normal", Of(c.Normal))) : V.Null)),
            ("markup", Fn("markup", (a) =>
            {
                var list = new JsArray();
                foreach (var m in w.Markup(Vec(a[0]), R.Num(a[1])))
                    list.Push(Obj(("at", Of(m.At)), ("tags", Of(m.Tags)), ("name", m.Name), ("centre", Of(m.Centre)), ("size", Of(m.Size)), ("yaw", m.Yaw), ("pitch", m.Pitch)));
                return list;
            })),
            ("overlap", Fn("overlap", (a) =>
            {
                var things = a.Length > 3 && a[3].O is JsObject ? R.Iter(R.Invoke(G.Object, "entries", a[3])).Select(ThingOf).ToArray() : System.Array.Empty<Thing>();
                return w.Overlap(Vec(a[0]), Vec(a[1]), R.Num(a[2]), things) is Depth d ? Obj(("depth", d.Amount), ("into", d.Into), ("at", Of(d.At)), ("normal", Of(d.Normal))) : V.Null;
            })),
            ("props", Fn("props", (a) => { w.Props(R.Iter(a[0]).Select(PropOf).ToArray()); return default(V); })));
    }
}
