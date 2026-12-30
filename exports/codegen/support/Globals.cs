// The global bindings: constructors and namespaces (Object, Array, JSON, the typed arrays, Map, Set, Error...)
using System;
using System.Collections.Generic;
using System.Linq;

namespace Aya.Js
{

  public static partial class G
  {
    static V A(V[] a, int i) => i < a.Length ? a[i] : default;
    // Object.is on numbers: every NaN alike (whatever its sign bit), 0 and -0 apart
    static bool SameValue(double x, double y) => double.IsNaN(x) ? double.IsNaN(y) : x == y && double.IsNegative(x) == double.IsNegative(y);
    static JsFunction F(string name, Fn f) => new(name, f);
    static JsObject NS(params (string, Fn)[] fns) { var o = new JsObject(); foreach (var (n, f) in fns) o.DefineHidden(n, F(n, f)); return o; }
    static void Static(V ctor, params (string, Fn)[] fns) { foreach (var (n, f) in fns) ctor.Obj.DefineHidden(n, F(n, f)); }
    static JsObject Check(V v) => v.Obj ?? throw new JsThrow(R.MakeError("TypeError", "Cannot convert " + R.Str(v) + " to object"));
    // ToObject for reading keys: a string's indexes, a number or boolean has none
    static JsObject Keyed(V v) => v.O is string s ? new JsArray(s.Select(c => new V(c.ToString())).ToArray()) : v.IsNum || v.IsBool ? new JsObject() : Check(v);
    public static int Length(double d) { if (double.IsNaN(d) || d <= 0) return 0; return (int)global::System.Math.Min(d, int.MaxValue); }
    static int Index(double d) { var t = global::System.Math.Truncate(double.IsNaN(d) ? 0 : d); if (t < 0 || t > int.MaxValue) throw new JsThrow(R.MakeError("RangeError", "Invalid typed array length: " + Num.Str(d))); return (int)t; }
    static IEnumerable<string> OwnEnumerable(JsObject o) => o.EnumKeys();
    // Array.from of a typed array: its length known, so the array is made at its size
    static JsArray FromTyped(JsTypedArray t, JsFunction f)
    {
      var r = new JsArray(t.Length);
      for (int i = 0; i < t.Length; i++) r.Push(f == null ? t[i] : R.Call(f, default, t[i], i));
      return r;
    }
    static V KeyValue(string k) => JsSymbol.FromKey(k);

    public static readonly V undefined = default, NaN = double.NaN, Infinity = double.PositiveInfinity;
    public static V Object, Array, JSON, Number, String, Boolean, Map, Set, WeakMap, WeakSet, Error, TypeError, RangeError, Promise, Date, performance, console,
      Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray, ArrayBuffer, DataView,
      TextEncoder, TextDecoder, RegExp, URLSearchParams, globalThis, Math, structuredClone, parseFloat, parseInt, isFinite, isNaN, fetch, URL, btoa, atob;

    static G()
    {
      B.Init();
      Object = Ctor("Object", (s, a) => A(a, 0).IsNullish ? new JsObject() : a[0], JsObject.ObjectPrototype);
      Static(Object,
        ("keys", (s, a) => new JsArray(OwnEnumerable(Keyed(A(a, 0))).Select(k => new V(k)).ToArray())),
        ("values", (s, a) => { var o = Keyed(A(a, 0)); return new JsArray(OwnEnumerable(o).Select(k => o.Get(k)).ToArray()); }),
        ("entries", (s, a) => { var o = Keyed(A(a, 0)); return new JsArray(OwnEnumerable(o).Select(k => new V(R.Arr(k, o.Get(k)))).ToArray()); }),
        ("fromEntries", (s, a) => { var o = new JsObject(); foreach (var e in R.Iter(A(a, 0))) o.Define(R.Key(R.Get(e, 0.0)), R.Get(e, 1.0)); return o; }),
        ("assign", (s, a) => { var t = Check(A(a, 0)); for (int i = 1; i < a.Length; i++) if (a[i].O is JsRecord r && r.FieldsOnly) { for (int j = 0; j < r.Layout.Count; j++) t.Set(r.Layout.Keys[j], r.Read(j)); } else if (a[i].O is JsObject src) foreach (var k in OwnEnumerable(src)) t.Set(k, src.Get(k, a[i])); return t; }),
        ("freeze", (s, a) => { if (a[0].O is JsObject o) o.Frozen = true; return a[0]; }),
        ("isFrozen", (s, a) => a[0].O is not JsObject o || o.Frozen),
        ("seal", (s, a) => { if (a[0].O is JsObject o) o.Sealed = true; return a[0]; }),
        ("hasOwn", (s, a) => Check(A(a, 0)).HasOwn(R.Key(A(a, 1)))),
        ("create", (s, a) => { var o = new JsObject(A(a, 0).Obj); if (A(a, 1).O is JsObject ds) foreach (var k in ds.OwnKeys()) R.DefineProperty(o, k, ds.Get(k)); return o; }),
        ("getPrototypeOf", (s, a) => R.ProtoOf(A(a, 0)).Proto is JsObject p ? p : V.Null),
        ("setPrototypeOf", (s, a) => { Check(A(a, 0)).Proto = A(a, 1).Obj; return a[0]; }),
        ("getOwnPropertyNames", (s, a) => new JsArray(Check(A(a, 0)).OwnKeys().Where(k => !JsSymbol.IsKey(k)).Select(k => new V(k)).ToArray())),
        ("getOwnPropertyDescriptor", (s, a) => R.DescriptorOf(Check(A(a, 0)), R.Key(A(a, 1)))),
        ("getOwnPropertyDescriptors", (s, a) => { var o = Check(A(a, 0)); var r = new JsObject(); foreach (var k in o.OwnKeys()) r.Define(k, R.DescriptorOf(o, k)); return r; }),
        ("defineProperties", (s, a) => { var o = Check(A(a, 0)); var ds = Check(A(a, 1)); foreach (var k in ds.EnumKeys()) R.DefineProperty(o, k, ds.Get(k)); return o; }),
        ("defineProperty", (s, a) => { var o = Check(A(a, 0)); R.DefineProperty(o, R.Key(A(a, 1)), A(a, 2)); return o; }),
        ("is", (s, a) => A(a, 0).IsNum && A(a, 1).IsNum ? SameValue(a[0].N, a[1].N) : R.StrictEq(A(a, 0), A(a, 1))));

      Array = Ctor("Array", (s, a) => a.Length == 1 && a[0].IsNum ? Sized(a[0].N) : new JsArray(a), JsArray.ArrayPrototype);
      Static(Array,
        ("isArray", (s, a) => A(a, 0).O is JsArray),
        ("of", (s, a) => new JsArray(a)),
        ("from", (s, a) =>
        {
          var src = A(a, 0); var f = A(a, 1).O as JsFunction;
          if (src.O is JsTypedArray typed) return FromTyped(typed, f);
          var r = new JsArray(); var args = new V[2];
          IEnumerable<V> items = src.O is JsArray or JsTypedArray or string or JsMap or JsSet or JsIterator ? R.Iter(src) : Enumerable.Range(0, Length(R.Num(R.Get(src, "length")))).Select(i => R.Get(src, (double)i));
          int i = 0;
          foreach (var x in items) { if (f != null) { args[0] = x; args[1] = i++; r.Push(f.F(default, args)); } else r.Push(x); }
          return r;
        }));

      JSON = NS(("parse", (s, a) => Json.Parse(R.Str(A(a, 0)))), ("stringify", (s, a) => Json.Stringify(A(a, 0), A(a, 2))));
      Math = MathObject();
      Number = Ctor("Number", (s, a) => a.Length == 0 ? 0 : R.Num(a[0]), B.NumberPrototype);
      Static(Number,
        ("isFinite", (s, a) => A(a, 0).IsNum && double.IsFinite(a[0].N)),
        ("isInteger", (s, a) => A(a, 0).IsNum && double.IsFinite(a[0].N) && global::System.Math.Floor(a[0].N) == a[0].N),
        ("isNaN", (s, a) => A(a, 0).IsNum && double.IsNaN(a[0].N)),
        ("parseFloat", (s, a) => Num.ParseFloat(R.Str(A(a, 0)))));
      Number.Obj.DefineHidden("EPSILON", global::System.Math.Pow(2, -52));
      Number.Obj.DefineHidden("MAX_SAFE_INTEGER", 9007199254740991); Number.Obj.DefineHidden("MIN_SAFE_INTEGER", -9007199254740991);
      Number.Obj.DefineHidden("MAX_VALUE", double.MaxValue); Number.Obj.DefineHidden("POSITIVE_INFINITY", double.PositiveInfinity); Number.Obj.DefineHidden("NEGATIVE_INFINITY", double.NegativeInfinity);
      String = Ctor("String", (s, a) => a.Length == 0 ? "" : R.Str(a[0]), B.StringPrototype);
      Static(String, ("fromCharCode", (s, a) => new string(a.Select(x => (char)Num.I32(R.Num(x))).ToArray())));
      Boolean = Ctor("Boolean", (s, a) => R.Truthy(A(a, 0)), B.BooleanPrototype);
      parseFloat = F("parseFloat", (s, a) => Num.ParseFloat(R.Str(A(a, 0))));
      parseInt = F("parseInt", (s, a) => { var t = R.Str(A(a, 0)).Trim(); int radix = A(a, 1).IsUndefined ? 10 : (int)R.Num(a[1]); try { return radix == 16 ? Convert.ToInt64(t.Replace("0x", ""), 16) : new string(t.TakeWhile((c, i) => char.IsDigit(c) || (i == 0 && (c == '-' || c == '+'))).ToArray()) is var d && d.Length > 0 && d != "-" ? double.Parse(d) : double.NaN; } catch { return double.NaN; } });
      // (a string of bytes, one a char, as base64 and back)
      btoa = F("btoa", (s, a) => Convert.ToBase64String(R.Str(A(a, 0)).Select(c => c < 256 ? (byte)c : throw new Unsupported("btoa of a character beyond Latin-1")).ToArray()));
      atob = F("atob", (s, a) => new string(Convert.FromBase64String(R.Str(A(a, 0))).Select(b => (char)b).ToArray()));
      isFinite = F("isFinite", (s, a) => double.IsFinite(R.Num(A(a, 0))));
      isNaN = F("isNaN", (s, a) => double.IsNaN(R.Num(A(a, 0))));

      Map = Builtin("Map", a => { var m = new JsMap(); if (!A(a, 0).IsNullish) foreach (var e in R.Iter(a[0])) m.SetKey(R.Get(e, 0.0), R.Get(e, 1.0)); return m; }, JsMap.MapPrototype);
      Set = Builtin("Set", a => { var m = new JsSet(); if (!A(a, 0).IsNullish) foreach (var e in R.Iter(a[0])) m.M.SetKey(e, e); return m; }, JsSet.SetPrototype);
      WeakMap = Builtin("WeakMap", a => new JsWeakMap(), JsWeakMap.WeakMapPrototype);
      WeakSet = Builtin("WeakSet", a => new JsWeakMap(JsWeakMap.WeakSetPrototype), JsWeakMap.WeakSetPrototype);
      Error = ErrorCtor("Error"); TypeError = ErrorCtor("TypeError"); RangeError = ErrorCtor("RangeError");
      Promise = Builtin("Promise", a => throw new Unsupported("new Promise"), JsPromise.PromisePrototype);
      Static(Promise,
        ("resolve", (s, a) => A(a, 0).O is JsPromise ? a[0] : new JsPromise(A(a, 0))),
        ("reject", (s, a) => new JsPromise(A(a, 0), true)),
        ("all", (s, a) => R.Async(() => new JsArray(R.Iter(A(a, 0)).Select(R.Await).ToArray()))));
      Date = Builtin("Date", a => throw new Unsupported("new Date"), new JsObject());
      Static(Date, ("now", (s, a) => (double)DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
      var clock = System.Diagnostics.Stopwatch.StartNew();
      performance = NS(("now", (s, a) => clock.Elapsed.TotalMilliseconds));
      console = NS(("log", Log), ("warn", Log), ("error", Log), ("info", Log));
      structuredClone = F("structuredClone", (s, a) => Clone(A(a, 0), new Dictionary<object, V>(Identity.Instance)));
      fetch = F("fetch", (s, a) => Host.Fetch(R.Str(A(a, 0))));

      Float64Array = TypedCtor("Float64Array", F64.Prototype, n => new F64(n), (b, o, n) => b.Backing is double[] d ? new F64(d, o / 8, n) : Copy(new F64(n), b, o));
      Float32Array = TypedCtor("Float32Array", F32.Prototype, n => new F32(n), (b, o, n) => b.Backing is float[] d ? new F32(d, o / 4, n) : Copy(new F32(n), b, o));
      Int32Array = TypedCtor("Int32Array", I32.Prototype, n => new I32(n), (b, o, n) => b.Backing is int[] d ? new I32(d, o / 4, n) : Copy(new I32(n), b, o));
      Uint32Array = TypedCtor("Uint32Array", U32.Prototype, n => new U32(n), (b, o, n) => b.Backing is uint[] d ? new U32(d, o / 4, n) : Copy(new U32(n), b, o));
      Int16Array = TypedCtor("Int16Array", I16.Prototype, n => new I16(n), (b, o, n) => b.Backing is short[] d ? new I16(d, o / 2, n) : Copy(new I16(n), b, o));
      Uint16Array = TypedCtor("Uint16Array", U16.Prototype, n => new U16(n), (b, o, n) => b.Backing is ushort[] d ? new U16(d, o / 2, n) : Copy(new U16(n), b, o));
      Int8Array = TypedCtor("Int8Array", I8.Prototype, n => new I8(n), (b, o, n) => b.Backing is sbyte[] d ? new I8(d, o, n) : Copy(new I8(n), b, o));
      Uint8Array = TypedCtor("Uint8Array", U8.Prototype, n => new U8(n), (b, o, n) => b.Backing is byte[] d ? new U8(d, o, n) : Copy(new U8(n), b, o));
      Uint8ClampedArray = Uint8Array;
      ArrayBuffer = Builtin("ArrayBuffer", a => new JsArrayBuffer(new byte[(int)R.Num(A(a, 0))]), JsArrayBuffer.BufferPrototype);
      Static(ArrayBuffer, ("isView", (s, a) => A(a, 0).O is JsTypedArray or JsDataView));
      DataView = Builtin("DataView", a =>
      {
        var buf = A(a, 0).O as JsArrayBuffer ?? throw new Unsupported("DataView over " + R.Str(A(a, 0)));
        int off = A(a, 1).IsUndefined ? 0 : (int)R.Num(a[1]);
        return new JsDataView(buf, off, A(a, 2).IsUndefined ? buf.ByteLength - off : (int)R.Num(a[2]));
      }, JsDataView.DataViewPrototype);
      TextDecoder = Builtin("TextDecoder", a => { var d = new JsObject(); d.Define("decode", F("decode", (s, b) => A(b, 0).O is JsTypedArray t ? System.Text.Encoding.UTF8.GetString(new JsArrayBuffer(t.Raw).Bytes().Slice(t.Off * t.BytesPer, t.Length * t.BytesPer)) : A(b, 0).O is JsArrayBuffer ab ? System.Text.Encoding.UTF8.GetString(ab.Bytes()) : "")); return d; }, new JsObject());
      TextEncoder = Builtin("TextEncoder", a => { var d = new JsObject(); d.Define("encode", F("encode", (s, b) => { var bytes = System.Text.Encoding.UTF8.GetBytes(R.Str(A(b, 0))); return new U8(bytes, 0, bytes.Length); })); return d; }, new JsObject());
      RegExp = Builtin("RegExp", a => new JsRegExp(R.Str(A(a, 0)), A(a, 1).IsUndefined ? "" : R.Str(a[1])), JsRegExp.RegExpPrototype);
      URL = Builtin("URL", a => { var u = new JsObject(); var href = A(a, 1).IsUndefined ? R.Str(A(a, 0)) : Host.Resolve(R.Str(a[1]), R.Str(a[0])); u.Define("href", href); u.Define("toString", F("toString", (s, b) => href)); return u; }, new JsObject());
      URLSearchParams = Builtin("URLSearchParams", a => { var p = new JsObject(); p.DefineHidden("get", F("get", (s, b) => V.Null)); return p; }, new JsObject());
      globalThis = new JsObject();
    }

    static V Log(V s, V[] a) { Console.Error.WriteLine(string.Join(" ", a.Select(R.Str))); return default; }
    static JsArray Sized(double d) { if (d < 0 || d != global::System.Math.Floor(d) || d > uint.MaxValue) throw new JsThrow(R.MakeError("RangeError", "Invalid array length")); int n = (int)d; var r = new JsArray(n); r.SetLength(n); return r; }

    static V Ctor(string name, Fn call, JsObject proto)
    {
      var f = new BuiltinCtor(name, call, a => call(default, a));
      f.DefineHidden("prototype", proto); proto.DefineHidden("constructor", f);
      return f;
    }
    static V Builtin(string name, Func<V[], V> make, JsObject proto)
    {
      var f = new BuiltinCtor(name, (s, a) => throw new JsThrow(R.MakeError("TypeError", $"Constructor {name} requires 'new'")), make);
      f.DefineHidden("prototype", proto); proto.DefineHidden("constructor", f);
      return f;
    }
    static V ErrorCtor(string name)
    {
      var proto = name == "Error" ? JsError.ErrorPrototype : new JsObject(JsError.ErrorPrototype);
      if (name != "Error") proto.DefineHidden("name", name);
      var f = new BuiltinCtor(name, (s, a) => Make(name, a), a => Make(name, a), (o, a) => { if (!A(a, 0).IsUndefined) o.Define("message", R.Str(a[0])); });
      f.DefineHidden("prototype", proto); proto.DefineHidden("constructor", f);
      return f;
      static V Make(string name, V[] a) { var e = new JsError(A(a, 0).IsUndefined ? "" : R.Str(a[0])); if (name != "Error") e.Proto = ((JsFunction)(name == "TypeError" ? TypeError : RangeError).O).Prototype.Obj; return e; }
    }

    static JsTypedArray Copy(JsTypedArray into, JsArrayBuffer b, int off)
    {
      b.Bytes().Slice(off, into.Length * into.BytesPer).CopyTo(new JsArrayBuffer(into.Raw).Bytes());
      return into;
    }
    static V TypedCtor(string name, JsObject proto, Func<int, JsTypedArray> make, Func<JsArrayBuffer, int, int, JsTypedArray> over)
    {
      JsTypedArray From(V src, JsFunction f)
      {
        if (src.O is JsTypedArray t && f == null) { var r = make(t.Length); for (int i = 0; i < t.Length; i++) r[i] = t[i]; return r; }
        var items = src.O is JsArray or JsTypedArray or JsSet or JsMap or JsIterator ? R.Iter(src).ToList() : Enumerable.Range(0, Length(R.Num(R.Get(src, "length")))).Select(i => R.Get(src, (double)i)).ToList();
        var into = make(items.Count); var args = new V[2];
        for (int i = 0; i < items.Count; i++) { if (f != null) { args[0] = items[i]; args[1] = i; into[i] = R.Num(f.F(default, args)); } else into[i] = R.Num(items[i]); }
        return into;
      }
      var bytes = make(0).BytesPer;
      var ctor = new BuiltinCtor(name, (s, a) => throw new JsThrow(R.MakeError("TypeError", $"Constructor {name} requires 'new'")), a =>
      {
        var x = A(a, 0);
        if (x.IsNullish || x.IsBool) return make(x.IsBool ? (int)x.N : 0);
        if (x.O is string xs) return make(Index(R.Num(x)));
        if (x.IsNum) return make(Index(x.N));
        if (x.O is JsArrayBuffer buf) { int off = A(a, 1).IsUndefined ? 0 : (int)R.Num(a[1]); return over(buf, off, A(a, 2).IsUndefined ? (buf.ByteLength - off) / bytes : (int)R.Num(a[2])); }
        return From(x, null);
      });
      ctor.DefineHidden("prototype", proto); proto.DefineHidden("constructor", ctor); ctor.DefineHidden("BYTES_PER_ELEMENT", bytes);
      ctor.DefineHidden("from", F("from", (s, a) => From(A(a, 0), A(a, 1).O as JsFunction)));
      ctor.DefineHidden("of", F("of", (s, a) => From(new JsArray(a), null)));
      return ctor;
    }

    static JsObject MathObject()
    {
      var m = new JsObject();
      void D1(string n, Func<double, double> f) => m.DefineHidden(n, F(n, (s, a) => f(R.Num(A(a, 0)))));
      void D2(string n, Func<double, double, double> f) => m.DefineHidden(n, F(n, (s, a) => f(R.Num(A(a, 0)), R.Num(A(a, 1)))));
      void DN(string n, Func<double[], double> f) => m.DefineHidden(n, F(n, (s, a) => f(a.Select(R.Num).ToArray())));
      D1("abs", JsMath.abs); D1("sqrt", JsMath.sqrt); D1("sin", JsMath.sin); D1("cos", JsMath.cos); D1("tan", JsMath.tan); D1("asin", JsMath.asin); D1("acos", JsMath.acos); D1("atan", JsMath.atan);
      D1("exp", JsMath.exp); D1("log", JsMath.log); D1("log2", JsMath.log2); D1("log10", JsMath.log10); D1("floor", JsMath.floor); D1("ceil", JsMath.ceil); D1("round", JsMath.round);
      D1("trunc", JsMath.trunc); D1("sign", JsMath.sign); D1("fround", JsMath.fround); D1("cbrt", JsMath.cbrt); D1("sinh", JsMath.sinh); D1("cosh", JsMath.cosh); D1("tanh", JsMath.tanh); D1("expm1", JsMath.expm1); D1("log1p", JsMath.log1p);
      D2("atan2", JsMath.atan2); D2("pow", JsMath.pow); D2("imul", JsMath.imul);
      DN("max", (xs) => JsMath.max(xs)); DN("min", (xs) => JsMath.min(xs)); DN("hypot", (xs) => JsMath.hypot(xs));
      m.DefineHidden("random", F("random", (s, a) => JsMath.random()));
      m.DefineHidden("PI", JsMath.PI); m.DefineHidden("E", JsMath.E); m.DefineHidden("LN2", JsMath.LN2); m.DefineHidden("LN10", JsMath.LN10); m.DefineHidden("SQRT2", JsMath.SQRT2); m.DefineHidden("SQRT1_2", JsMath.SQRT1_2); m.DefineHidden("LOG2E", JsMath.LOG2E); m.DefineHidden("LOG10E", JsMath.LOG10E);
      return m;
    }

    static V Clone(V v, Dictionary<object, V> seen)
    {
      if (v.O is not JsObject o) return v;
      if (seen.TryGetValue(o, out var done)) return done;
      switch (o)
      {
        case JsArray a: { var r = new JsArray(a.Length); seen[o] = r; for (int i = 0; i < a.Length; i++) r.Push(Clone(a.Items[i], seen)); return r; }
        case JsTypedArray t: { var r = t.Make(t.Length); for (int i = 0; i < t.Length; i++) r[i] = t[i]; seen[o] = r; return r; }
        case JsMap m: { var r = new JsMap(); seen[o] = r; foreach (var e in m.Entries) if (e.live) r.SetKey(Clone(e.k, seen), Clone(e.v, seen)); return r; }
        case JsSet st: { var r = new JsSet(); seen[o] = r; foreach (var e in st.M.Entries) if (e.live) { var c = Clone(e.k, seen); r.M.SetKey(c, c); } return r; }
        case JsFunction: throw new JsThrow(R.MakeError("DataCloneError", "function could not be cloned"));
        default: { var r = new JsObject(); seen[o] = r; foreach (var k in o.EnumKeys()) r.Define(k, Clone(o.Get(k), seen)); return r; }
      }
    }
  }

  // What the host supplies: file reads for fetch
  public static class Host
  {
    public static Func<string, byte[]> Read = path => System.IO.File.Exists(path) ? System.IO.File.ReadAllBytes(path) : null;
    public static string Resolve(string b, string rel) => new Uri(new Uri(b), rel).ToString();
    public static V Fetch(string url)
    {
      var path = url.StartsWith("file:///") ? Uri.UnescapeDataString(new Uri(url.Split('?')[0]).LocalPath) : url.Split('?')[0];
      var bytes = Read(path);
      var res = new JsObject();
      res.Define("ok", bytes != null); res.Define("status", bytes != null ? 200 : 404);
      res.Define("json", new JsFunction("json", (s, a) => new JsPromise(Json.Parse(System.Text.Encoding.UTF8.GetString(bytes)))));
      res.Define("text", new JsFunction("text", (s, a) => new JsPromise(System.Text.Encoding.UTF8.GetString(bytes))));
      res.Define("arrayBuffer", new JsFunction("arrayBuffer", (s, a) => new JsPromise(new JsArrayBuffer(bytes))));
      return new JsPromise(res);
    }
  }
}
