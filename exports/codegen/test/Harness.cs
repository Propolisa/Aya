// Fuzz cases in, results out: each case names a module, an export and its arguments (as tagged JSON)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using Aya.Js;

namespace Aya.Test;

public static class Harness
{
  public static int Run(string[] args)
  {
    var cases = Json.Parse(File.ReadAllText(args[0]));
    var outPath = args[1];
    // a JS stack is deep where generated code recurses: run on a thread with room for it
    int code = 0; var t = new System.Threading.Thread(() => code = RunAll(cases, outPath), 256 * 1024 * 1024); t.Start(); t.Join(); return code;
  }
  // the modules Node imported up to a case's own, their code run in that order
  static void ImportThrough(string cls, List<string> imported, ref int next)
  {
    int upTo = imported.IndexOf(cls, next);
    // (a module failing here fails again at its own cases, which report it)
    for (; upTo >= 0 && next <= upTo; next++)
      try { typeof(Harness).Assembly.GetType("Aya.Gen." + imported[next])?.GetMethod("Exports")?.Invoke(null, null); } catch (TargetInvocationException) { }
  }
  static int RunAll(V cases, string outPath)
  {
    var results = new JsArray();
    var cache = new Dictionary<string, JsObject>();
    var imported = R.Iter(R.Get(cases, "imported")).Select(R.Str).ToList(); int next = 0;
    foreach (var c in R.Iter(R.Get(cases, "cases")))
    {
      var cls = R.Str(R.Get(c, "cls"));
      // a case that overflowed Node's stack would end this process (.NET cannot catch it): it counts as unrun
      if (R.Str(R.Get(c, "nodeError")).Contains("call stack")) continue;
      var r = new JsObject();
      r.Define("id", R.Get(c, "id"));
      try
      {
        var type = typeof(Harness).Assembly.GetType("Aya.Gen." + cls) ?? throw new Exception("no class " + cls);
        ImportThrough(cls, imported, ref next);
        if (!cache.TryGetValue(cls, out var exports)) cache[cls] = exports = (JsObject)type.GetMethod("Exports").Invoke(null, null);
        var callArgs = R.Iter(R.Get(c, "args")).Select(Tagged.From).ToArray();
        var iters = (int)R.Num(R.Get(c, "bench"));
        // (a function's typed overload, given the arguments through the casts its typed callers make)
        var overload = R.Truthy(R.Get(c, "typed")) ? Typed.Overload(type, R.Str(R.Get(c, "export")), callArgs.Length) : null;
        var fn = overload != null ? Typed.Fn(overload) : exports.Get(R.Str(R.Get(c, "export")));
        V result = default;
        if (iters > 0)
        {
          for (int i = 0; i < Math.Min(iters, 200); i++) R.Call(fn, Clone(callArgs));
          System.Threading.Thread.Sleep(30);
          var inputs = Enumerable.Range(0, iters).Select(_ => Clone(callArgs)).ToArray();
          // (an overload's arguments converted before the clock starts)
          var converted = overload == null ? null : inputs.Select(x => Typed.Args(overload, x)).ToArray();
          var call = overload == null ? null : Typed.Caller(overload);
          if (call != null) for (int i = 0; i < Math.Min(iters, 200); i++) call(Typed.Args(overload, Clone(callArgs)));
          var sw = Stopwatch.StartNew();
          if (call != null) for (int i = 0; i < iters; i++) call(converted[i]);
          else for (int i = 0; i < iters; i++) R.Call(fn, inputs[i]);
          r.Define("ms", sw.Elapsed.TotalMilliseconds / iters);
        }
        if (overload != null) r.Define("overload", string.Join(", ", overload.GetParameters().Select(p => p.ParameterType.Name)));
        var kind = R.Str(R.Get(c, "kind"));
        if (kind == "zod")
        {
          var p = R.Invoke(fn, "safeParse", new JsObject());
          var issues = R.Get(R.Get(p, "error"), "issues");
          result = R.Obj(new[] { "success", "data", "issues" }, new V[] { R.Get(p, "success"), R.Get(p, "data"), issues.IsUndefined ? default : R.Get(issues, "length") });
        }
        else result = kind == "value" ? fn : R.Call(fn, callArgs);
        r.Define("result", Tagged.To(result));
        r.Define("args", new JsArray(callArgs.Select(Tagged.To).ToArray()));
      }
      catch (Exception e)
      {
        var inner = e is TargetInvocationException t ? t.InnerException : e;
        if (inner is TypeInitializationException ti) inner = ti.InnerException;
        r.Define("error", (inner is JsThrow j ? R.ErrorText(j.Value) : inner.GetType().Name + ": " + inner.Message) + " @ " + string.Join(" | ", (inner.StackTrace ?? "").Split('\n').Take(int.TryParse(Environment.GetEnvironmentVariable("STACK"), out var sd) ? sd : 3).Select(s => s.Trim())));
      }
      results.Push(r);
    }
    File.WriteAllText(outPath, R.Str(Json.Stringify(results, default)));
    return 0;
  }
  // a fresh copy of the arguments each call, as the Node side makes them, so mutation in one call never feeds the next
  static V[] Clone(V[] a) => a.Select(x => Tagged.From(Tagged.To(x))).ToArray();
}

// JSON with tags for what JSON cannot hold: {"$f64":[...]}, {"$f32":[...]}, {"$i32":[...]}, {"$u8":[...]}, {"$num":"NaN"}, {"$undef":1}
public static class Tagged
{
  public static V From(V v)
  {
    if (v.O is JsArray a) return new JsArray(a.ToArray().Select(From).ToArray());
    if (v.O is not JsObject o || v.O is JsFunction) return v;
    if (o.HasOwn("$f64")) return Typed(o.Get("$f64"), n => new F64(n));
    if (o.HasOwn("$f32")) return Typed(o.Get("$f32"), n => new F32(n));
    if (o.HasOwn("$i32")) return Typed(o.Get("$i32"), n => new I32(n));
    if (o.HasOwn("$u8")) return Typed(o.Get("$u8"), n => new U8(n));
    if (o.HasOwn("$num")) return Num.Parse(R.Str(o.Get("$num")));
    if (o.HasOwn("$undef")) return default;
    var r = new JsObject();
    foreach (var k in o.EnumKeys()) r.Define(k, From(o.Get(k)));
    return r;
  }
  static V Typed(V items, Func<int, JsTypedArray> make)
  {
    var a = (JsArray)items.O; var t = make(a.Length);
    for (int i = 0; i < a.Length; i++) t[i] = Tagged.From(a.Items[i]).N;
    return t;
  }
  public static V To(V v) => To(v, 0, new HashSet<object>(ReferenceEqualityComparer.Instance));
  // (an object holding one it is within is "$cycle", as tagged.mjs writes it)
  static V To(V v, int depth, HashSet<object> seen)
  {
    if (depth > 12) return "$deep";
    if (v.IsUndefined) return R.Obj(new[] { "$undef" }, new V[] { 1 });
    if (v.IsNum && !double.IsFinite(v.N)) return R.Obj(new[] { "$num" }, new V[] { Num.Str(v.N) });
    if (v.O is not JsObject within) return v;
    if (!seen.Add(within)) return "$cycle";
    try { return Tag(v, depth, seen); } finally { seen.Remove(within); }
  }
  static V Tag(V v, int depth, HashSet<object> seen)
  {
    V To(V x, int d) => Tagged.To(x, d, seen);
    switch (v.O)
    {
      case F64 f: return R.Obj(new[] { "$f64" }, new V[] { Arr(f, depth) });
      case F32 f: return R.Obj(new[] { "$f32" }, new V[] { Arr(f, depth) });
      case I32 f: return R.Obj(new[] { "$i32" }, new V[] { Arr(f, depth) });
      case U8 f: return R.Obj(new[] { "$u8" }, new V[] { Arr(f, depth) });
      case JsTypedArray t: return R.Obj(new[] { "$" + t.Kind }, new V[] { Arr(t, depth) });
      case JsArray a: return new JsArray(a.ToArray().Select(x => To(x, depth + 1)).ToArray());
      case JsFunction: return R.Obj(new[] { "$fn" }, new V[] { 1 });
      case JsMap m: return R.Obj(new[] { "$map" }, new V[] { new JsArray(m.Entries.Where(e => e.live).Select(e => new V(R.Arr(To(e.k, depth + 1), To(e.v, depth + 1)))).ToArray()) });
      case JsSet s: return R.Obj(new[] { "$set" }, new V[] { new JsArray(s.M.Entries.Where(e => e.live).Select(e => To(e.k, depth + 1)).ToArray()) });
      case JsObject o when o.HasOwn("_zod"): return R.Obj(new[] { "$schema" }, new V[] { 1 });
      case JsObject o:
        {
          var r = new JsObject();
          foreach (var k in o.EnumKeys()) r.Define(k, To(o.Get(k, v), depth + 1));
          return r;
        }
    }
    return v;
  }
  static V Arr(JsTypedArray t, int depth) { var r = new JsArray(t.Length); for (int i = 0; i < t.Length; i++) r.Push(double.IsFinite(t[i]) ? t[i] : R.Obj(new[] { "$num" }, new V[] { Num.Str(t[i]) })); return r; }
}

// A generated function's typed overload (passes/call-site-types.mjs) called with JS values: each cast or built as its
// parameter's type, a record made from a plain object's keys through its constructor, so its own checks apply
public static class Typed
{
  public static MethodInfo Overload(Type cls, string name, int arity) =>
    cls.GetMethods(BindingFlags.Public | BindingFlags.Static).Where(m => m.Name == name && m.GetParameters().Length == arity)
      .OrderByDescending(m => m.GetParameters().Count(p => p.ParameterType != typeof(V))).FirstOrDefault(m => m.GetParameters().Any(p => p.ParameterType != typeof(V)))
      ?? throw new Exception("no typed overload of " + name);
  // a function value calling the overload: its arguments converted on each call (outside the timed loop when cloned first)
  public static V Fn(MethodInfo m) => new V(R.Fn(m.Name, (V s, V[] a) => Box(m.Invoke(null, Args(m, a)))));
  public static object[] Args(MethodInfo m, V[] a) => m.GetParameters().Select((p, i) => As(i < a.Length ? a[i] : default, p.ParameterType)).ToArray();
  // a compiled call taking its arguments as objects, so timing it costs no reflection
  public static Func<object[], object> Caller(MethodInfo m)
  {
    var a = System.Linq.Expressions.Expression.Parameter(typeof(object[]));
    var args = m.GetParameters().Select((p, i) => System.Linq.Expressions.Expression.Convert(System.Linq.Expressions.Expression.ArrayIndex(a, System.Linq.Expressions.Expression.Constant(i)), p.ParameterType));
    var body = System.Linq.Expressions.Expression.Convert(System.Linq.Expressions.Expression.Call(m, args), typeof(object));
    return System.Linq.Expressions.Expression.Lambda<Func<object[], object>>(body, a).Compile();
  }
  public static V Box(object o) => o switch { V v => v, double d => new V(d), bool b => V.Bool(b), null => default, _ => new V(o) };
  public static object As(V v, Type t)
  {
    if (t == typeof(V)) return v;
    if (t == typeof(double)) return R.Num(v);
    if (t == typeof(bool)) return R.Truthy(v);
    if (v.O == null || t.IsInstanceOfType(v.O)) return v.O;
    if (!typeof(JsRecord).IsAssignableFrom(t)) return Convert.ChangeType(v.O, t);
    var ctor = t.GetConstructors().First();
    var keys = ((JsRecord)System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(t)).Layout.Keys;
    var made = ctor.GetParameters();
    var rec = (JsRecord)ctor.Invoke(made.Select((p, i) => As(R.Get(v, keys[i]), p.ParameterType)).ToArray());
    for (int i = made.Length; i < keys.Length; i++) if (v.Obj is JsObject o && o.HasOwn(keys[i])) rec.Write(i, R.Get(v, keys[i]));
    return rec;
  }
}
