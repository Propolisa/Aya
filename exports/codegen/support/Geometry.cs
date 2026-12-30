// A Character's Body geometry for an engine (exports/runtime/geometry.js): its skinned meshes' arrays handed in once,
// each frame their skin written into Skin(mesh) and stepped, each part's vertices and normals read back. Places are in
// the runtime's engine axes (handedness.js), as the skin gives them.
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using Aya.Api;

namespace Aya.Js
{
  public sealed class BodyGeometry
  {
    /** A skinned mesh as the model holds it: 4 joints and weights a vertex, Bones its skin's joints. Mirrored: its
     * triangles, as given, face inward once its skin places them in the world. Names: each joint's bone, for its pieces. */
    public sealed record Mesh(string Name, float[] Positions, float[] Normals, int[] Indices, float[] Joints, float[] Weights, float[]? Uvs, int Bones, bool Mirrored, string[]? Names = null);
    /** A part drawn: the mesh it is drawn as (its material), that mesh's triangles without it (null: kept whole), its
     * vertices' triangles and UVs, a braid's own colour (empty: its mesh's material), and a Wearable's baked look as
     * albedo and normal PNG files (null: its mesh's own maps). */
    public sealed record Part(string Name, string Mesh, int[]? Left, int Vertices, int[] Indices, float[]? Uvs, string Colour, byte[]? Albedo, byte[]? Normal);
    /** How an engine's importer reads glTF, so a Wearable fitted in glTF's terms is read as its meshes are: X negated,
     * V as 1 - V, triangles wound the other way. */
    public sealed record Imported(bool Mirror, bool FlipV, bool Reversed);
    /** A part its store drew this frame (NativeStore.Drawn): its place among the drawn parts, its first vertex there, the
     * origin its vertices are about, and its bounds about that origin. */
    public sealed record Stored(int Part, int Base, Vec3 Origin, Vec3 Lo, Vec3 Hi);

    readonly V raw;
    readonly Dictionary<string, F64> skins = new();
    readonly V skinOf;
    Part[]? parts;

    public BodyGeometry(Character character, IReadOnlyList<Mesh> meshes, Imported imported, NativeStore? gpu = null, NativeStore? cpu = null)
    {
      var list = new JsArray();
      foreach (var m in meshes)
      {
        list.Push(given.GetValue(m, Given));
        skins[m.Name] = new F64(16 * m.Bones);
      }
      skinOf = new V(R.Fn("skinOf", (V name) => new V(skins[R.Str(name)])));
      var how = new JsObject();
      how.Define("mirror", imported.Mirror);
      how.Define("flipV", imported.FlipV);
      how.Define("reversed", imported.Reversed);
      raw = R.Call(R.Get(Runtime.Module, "createGeometry"), default(V), character.Raw, list, gpu is null ? V.Null : gpu.Value(), cpu is null ? V.Null : cpu.Value(), how);
    }

    /** What a Character's meshes are read once by: its package's model (a game may load that model afresh for each). */
    public static string ModelOf(Character character) => R.Str(R.Get(R.Get(R.Get(R.Get(character.Raw, "pkg"), "data"), "body"), "model"));

    // (a mesh handed in once: the same mesh given again is the same to the runtime, which keeps its cloth's asset by it)
    static readonly System.Runtime.CompilerServices.ConditionalWeakTable<Mesh, JsObject> given = new();
    static JsObject Given(Mesh m)
    {
      var o = new JsObject();
      o.Define("name", m.Name);
      o.Define("positions", Doubles(m.Positions));
      o.Define("normals", Doubles(m.Normals));
      o.Define("indices", new I32(m.Indices, 0, m.Indices.Length));
      o.Define("joints", Doubles(m.Joints));
      o.Define("weights", Doubles(m.Weights));
      o.Define("uvs", m.Uvs is null ? V.Null : Doubles(m.Uvs));
      o.Define("mirrored", m.Mirrored);
      var names = new JsArray();
      foreach (var n in m.Names ?? Array.Empty<string>()) names.Push(n);
      o.Define("bones", names);
      return o;
    }

    /** At most `ms` more of its stack's entries made (all of them where not given), as a game spreads them over frames
     * while its Character waits hidden; whether any is left. */
    public bool Build(double ms = double.PositiveInfinity)
    {
      var watch = System.Diagnostics.Stopwatch.StartNew();
      return R.Truthy(R.Invoke(raw, "build", R.Fn("until", () => (V)(watch.Elapsed.TotalMilliseconds > ms))));
    }

    /** Whether its entries are made, so Parts are known, while its pool's store may still be being made. */
    public bool PartsMade => R.Truthy(R.Invoke(raw, "made"));

    /** Its parts, once built. */
    public Part[] Parts => parts ??= PartsOf((JsArray)R.Invoke(raw, "parts").O);

    static Part[] PartsOf(JsArray parts) => parts.Items.Take(parts.Length).Select((p) => new Part(R.Str(R.Get(p, "name")), R.Str(R.Get(p, "mesh")), Ints(R.Get(p, "left")),
      (int)R.Num(R.Get(p, "vertices")), Ints(R.Get(p, "indices"))!, Floats(R.Get(p, "uvs")), R.Str(R.Get(p, "colour")), Bytes(R.Get(p, "albedo")), Bytes(R.Get(p, "normal")))).ToArray();

    /** A mesh's own triangles without what its entries draw or hide, once its parts are made; null where it is kept whole. */
    public int[]? Left(string mesh) => Ints(R.Invoke(raw, "left", mesh));

    /** Each joint's skin matrix of a mesh, to write before Step: bind space to the world, 16 column-major a joint. */
    public Span<double> Skin(string mesh) => skins[mesh].Span;

    /** A frame: each part's vertices and normals in the world, 3 a vertex (the runtime's own arrays, kept until the next),
     * or where its store drew it. */
    public (float[] Positions, float[] Normals, Stored? Stored)[] Step(double dt)
    {
      // (what the frames before left to run: a store's switch, a read back)
      JsPromise.Drain();
      var drawn = (JsArray)R.Invoke(raw, "step", dt, skinOf).O;
      return drawn.Items.Take(drawn.Length).Select((d) => (((F32)R.Get(d, "positions").O).A, ((F32)R.Get(d, "normals").O).A, StoredOf(R.Get(d, "stored")))).ToArray();
    }

    /** The meshes whose triangles changed after Step as the Character's nodes hide model pieces, each its triangles now. */
    public (string Mesh, int[] Indices)[] Shown()
    {
      var shown = (JsArray)R.Invoke(raw, "shown").O;
      return shown.Items.Take(shown.Length).Select((s) => (R.Str(R.Get(s, "mesh")), Ints(R.Get(s, "indices"))!)).ToArray();
    }

    /** A piece prop's mesh: its pieces' triangles in their bone's frame, in the engine's axes, and the mesh whose
     * material it is drawn with; null where the engine found the pieces itself. */
    public (string Mesh, float[] Positions, float[] Normals, float[] Uvs, int[] Indices)? Piece(Api.Prop prop)
    {
      var p = R.Invoke(raw, "piece", prop.Raw);
      if (p.IsNullish) return null;
      return (R.Str(R.Get(p, "mesh")), Floats(R.Get(p, "positions"))!, Floats(R.Get(p, "normals"))!, Floats(R.Get(p, "uvs"))!, Ints(R.Get(p, "indices"))!);
    }

    static Stored? StoredOf(V s)
    {
      if (s.IsNullish) return null;
      Vec3 At(string name) => Vec3.From(NativeDraw.Numbers(R.Get(s, name)));
      return new Stored((int)R.Num(R.Get(s, "part")), (int)R.Num(R.Get(s, "base")), At("origin"), At("lo"), At("hi"));
    }

    /** What it runs on and what a frame costs. */
    public string Run => R.Str(R.Invoke(raw, "run"));

    /** An entry's values changed live, as the Body panel edits them: its own (quality) and its Fabric's (stretchModulus, bendRigidity,
     * damping...), every entry's where name is "". */
    public void Edit(string name, IReadOnlyDictionary<string, double>? settings = null, IReadOnlyDictionary<string, double>? fabric = null) =>
      R.Invoke(raw, "edit", name, ObjectOf(settings), ObjectOf(fabric));

    /** Out of its pool for good, as its Character leaves the game. */
    public void Drop() => R.Invoke(raw, "drop");

    static V ObjectOf(IReadOnlyDictionary<string, double>? values)
    {
      var o = new JsObject();
      foreach (var (key, value) in values ?? new Dictionary<string, double>()) o.Define(key, value);
      return new V(o);
    }

    static F64 Doubles(float[] a) => new(Array.ConvertAll(a, (x) => (double)x), 0, a.Length);
    static byte[]? Bytes(V file) => file.O is U8 u ? u.A.AsSpan(u.Off, u.Length).ToArray() : null;
    static int[]? Ints(V list) => list.IsNullish ? null : Array.ConvertAll(NumbersOf(list), (x) => (int)x);
    static float[]? Floats(V list) => list.IsNullish ? null : Array.ConvertAll(NumbersOf(list), (x) => (float)x);
    static double[] NumbersOf(V list) => list.O is JsTypedArray t ? Enumerable.Range(0, t.Length).Select((i) => t[i]).ToArray() : NativeDraw.Numbers(list);
  }
}
