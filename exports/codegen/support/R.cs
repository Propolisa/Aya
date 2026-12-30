// The operations generated code calls: conversions, property access, calls, operators, iteration and literals
using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using System.Text;

namespace Aya.Js
{

  public static partial class R
  {
    // ---- conversions
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double Num(V v) => v.IsNum ? v.N : NumSlow(v);
    // a value from dynamic code added to a number: undefined, null and booleans as JS adds them, while a string or an
    // object, which JS would join as text, fails loudly
    // a value from dynamic code put into a typed record field, checked as JsRecord.Set checks it
    public static double NumField(V v, string k) => v.IsNum ? v.N : throw new Unsupported($"a {TypeOf(v)} written into the number field '{k}'");
    public static bool BoolField(V v, string k) => v.IsBool ? v.N != 0 : throw new Unsupported($"a {TypeOf(v)} written into the boolean field '{k}'");
    public static T ObjField<T>(V v, string k) where T : class => v.O as T ?? throw new Unsupported($"a {TypeOf(v)} written into the field '{k}' of another kind");
    // a record or null (R? in the generator): null is null, any other value must be the record
    public static T NullOr<T>(V v) where T : class => v.IsNull ? null : v.O as T ?? throw new Unsupported($"a {TypeOf(v)} where a record or null was proved");
    // a record read where it may not be null or undefined
    public static T Present<T>(T o) where T : class => o ?? throw new Unsupported("a record proved present is null or undefined");
    public static double CheckedNum(V v) => v.IsNum ? v.N : v.O is string || v.IsObj ? throw NotNumber(v) : Num(v);
    // an item of an array of numbers: anything else, past its end too, fails loudly
    public static double NumAt(V a, double i) => a.O is JsArray arr && i == (int)i && arr[(int)i] is { IsNum: true } x ? x.N : throw NotNumber(Get(a, i));
    // an item of an array of typed arrays of one kind: anything else, past its end too, fails loudly
    public static T ItemAt<T>(V a, double i) where T : class => a.O is JsArray arr && i == (int)i && arr[(int)i].O is T x ? x : throw new JsThrow(MakeError("TypeError", $"a {typeof(T).Name} was expected here, not " + TypeOf(Get(a, i))));
    static JsThrow NotNumber(V v) => new(MakeError("TypeError", "a number was expected here, not " + TypeOf(v)));
    static double NumSlow(V v) => v.O switch
    {
      null => double.NaN,
      Tag t when t == Tag.Null => 0,
      Tag t when t == Tag.Bool => v.N,
      string s => Js.Num.Parse(s),
      JsObject o => Js.Num.Parse(Str(ToPrimitive(o, "number"))),
      _ => double.NaN,
    };
    static V ToPrimitive(JsObject o, string hint)
    {
      foreach (var m in hint == "string" ? new[] { "toString", "valueOf" } : new[] { "valueOf", "toString" })
        if (o.Get(m).O is JsFunction f) { var r = f.Call(o); if (!r.IsObj) return r; }
      throw new JsThrow(MakeError("TypeError", "Cannot convert object to primitive value"));
    }
    public static string Str(V v) => v.O switch
    {
      null => "undefined",
      string s => s,
      Tag t when t == Tag.Num => Js.Num.Str(v.N),
      Tag t when t == Tag.Null => "null",
      Tag t when t == Tag.Bool => v.N != 0 ? "true" : "false",
      JsObject o => Str(ToPrimitive(o, "string")),
      JsSymbol sym => sym.ToString(),
      _ => "?",
    };
    public static string Str(double d) => Js.Num.Str(d);
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    // (a value typed code takes as a record, as a record list's item: anything else stops the run here, named)
    public static T As<T>(V v, string at) where T : class => v.O as T ?? (v.IsNullish ? null : throw new InvalidCastException($"{at}: {typeof(T).Name} expected, {v.O?.GetType().Name} given"));
    public static bool Truthy(V v) => v.IsNum ? (v.N != 0 && !double.IsNaN(v.N)) : TruthySlow(v);
    static bool TruthySlow(V v) => v.O switch { null => false, Tag t => t == Tag.Bool && v.N != 0, string s => s.Length > 0, _ => true };
    public static bool Truthy(double d) => d != 0 && !double.IsNaN(d);
    public static string TypeOf(V v) => v.O switch
    {
      null => "undefined",
      Tag t => t == Tag.Null ? "object" : t.Name,
      string => "string",
      JsObject o => o.IsCallable ? "function" : "object",
      JsSymbol => "symbol",
      _ => "object",
    };
    public static string Key(V k) => k.O is string s ? s : k.O is JsSymbol sym ? sym.Key : Str(k);
    public static bool IsIndexKey(string k, out uint n)
    {
      n = 0;
      if (k.Length == 0 || k.Length > 10 || (k[0] == '0' && k.Length > 1)) return false;
      ulong acc = 0;
      foreach (var c in k) { if (c < '0' || c > '9') return false; acc = acc * 10 + (uint)(c - '0'); }
      if (acc >= uint.MaxValue) return false;
      n = (uint)acc; return true;
    }

    // ---- objects reached from any value (primitives through their prototypes)
    public static JsObject ProtoOf(V v) => v.O switch
    {
      JsObject o => o,
      string => B.StringPrototype,
      Tag t when t == Tag.Num => B.NumberPrototype,
      Tag t when t == Tag.Bool => B.BooleanPrototype,
      _ => throw new JsThrow(MakeError("TypeError", "Cannot read properties of " + Str(v))),
    };

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static V Get(V o, string k)
    { Counts.Hit(Counts.Op.Get);
      if (o.O is JsObject obj) return obj.Get(k, o);
      if (o.O is string s) { if (k == "length") return s.Length; if (IsIndexKey(k, out var i)) return i < s.Length ? s[(int)i].ToString() : default; }
      return ProtoOf(o).Get(k, o);
    }
    // a read of a named property cached at its site: the slot the last object of the same shape had it in
    public struct IC { public Shape S; public int I; }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static V Get(V o, string k, ref IC ic)
    { Counts.Hit(Counts.Op.Get);
      if (o.O is JsObject obj && obj.P is Props p && ReferenceEquals(p.S, ic.S) && ic.S != null) return p.Vals[ic.I];
      if (o.O is JsRecord r && ReferenceEquals(r.Layout, ic.S)) return r.Read(ic.I);
      return Miss(o, k, ref ic);
    }
    static V Miss(V o, string k, ref IC ic)
    {
      if (o.O is JsRecord r)
      {
        int i = r.Layout.Find(k);
        if (i >= 0) { ic.S = r.Layout; ic.I = i; return r.Read(i); }
        // (a key added to the record is a property of its own)
        if (r.P is Props p && p.S != null && (i = p.S.Find(k)) >= 0) { ic.S = p.S; ic.I = i; return p.Vals[i]; }
      }
      else if (o.O is JsObject obj && obj.P is Props p && p.S != null && Plain(obj)) { int i = p.S.Find(k); if (i >= 0) { ic.S = p.S; ic.I = i; return p.Vals[i]; } }
      return Get(o, k);
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double GetNum(V o, string k, ref IC ic) => Num(Get(o, k, ref ic));
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static V Set(V o, string k, V v, ref IC ic)
    { Counts.Hit(Counts.Op.Set);
      if (o.O is JsRecord r && !r.Frozen)
      {
        if (ReferenceEquals(r.Layout, ic.S)) { r.Write(ic.I, v); return v; }
        if (r.P is Props a && ReferenceEquals(a.S, ic.S) && ic.S != null) { a.Vals[ic.I] = v; return v; }
        int i = r.Layout.Find(k);
        if (i >= 0) { ic.S = r.Layout; ic.I = i; r.Write(i, v); return v; }
        if (r.P is Props b && b.S != null && (i = b.S.Find(k)) >= 0 && (b.S.Attrs[i] & Props.W) != 0) { ic.S = b.S; ic.I = i; b.Vals[i] = v; return v; }
      }
      else if (o.O is JsObject obj && obj.P is Props p && ReferenceEquals(p.S, ic.S) && ic.S != null && !obj.Frozen) { p.Vals[ic.I] = v; return v; }
      if (o.O is JsObject ob && ob.P is Props q && q.S != null && Plain(ob)) { int i = q.S.Find(k); if (i >= 0 && (q.S.Attrs[i] & Props.W) != 0) { ic.S = q.S; ic.I = i; } }
      return Set(o, k, v);
    }
    public static double Set(V o, string k, double v, ref IC ic) { Set(o, k, new V(v), ref ic); return v; }
    // objects whose own named properties are all in their Props (not computed by their class)
    static bool Plain(JsObject o) => o.GetType() == typeof(JsObject) || o is JsArray || o is JsFunction;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static V Get(V o, double i)
    { Counts.Hit(Counts.Op.Get);
      if (o.O is JsArray a) { int n = (int)i; if (n == i && (uint)n < (uint)a.Length) return a.Items[n]; }
      else if (o.O is JsTypedArray t) { int n = (int)i; if (n == i && (uint)n < (uint)t.Length) return t[n]; }
      else if (o.O is string s) { int n = (int)i; return n == i && (uint)n < (uint)s.Length ? s[n].ToString() : default; }
      return o.O is JsObject obj ? obj.GetIndex(i) : Get(o, Js.Num.Str(i));
    }
    public static V Get(V o, V k) => k.IsNum ? Get(o, k.N) : Get(o, Key(k));
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double GetNum(V o, double i)
    {
      if (o.O is F64 f) { int n = (int)i; if (n == i && (uint)n < (uint)f.Length) return f.A[f.Off + n]; }
      else if (o.O is JsArray a) { int n = (int)i; if (n == i && (uint)n < (uint)a.Length) return Num(a.Items[n]); }
      else if (o.O is JsTypedArray t) { int n = (int)i; if (n == i && (uint)n < (uint)t.Length) return t[n]; }
      return Num(Get(o, i));
    }
    public static double GetNum(V o, string k) => Num(Get(o, k));
    // an item read into a vector (N3, N4): the generator lowered it on the proof that its uses read numbers, where JS reads
    // a string or an object differently (+ concatenates), so those are unsupported; the stack names the src line
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double VecItem(V o, double i)
    {
      if (o.O is F64 f) { int n = (int)i; if (n == i && (uint)n < (uint)f.Length) return f.A[f.Off + n]; }
      else if (o.O is JsArray a) { int n = (int)i; if (n == i && (uint)n < (uint)a.Length) return VecNum(a.Items[n]); }
      else if (o.O is JsTypedArray t) { int n = (int)i; if (n == i && (uint)n < (uint)t.Length) return t[n]; }
      return VecNum(Get(o, i));
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double VecNum(V x) => x.IsNum ? x.N : x.O is string || x.O is JsObject ? throw new Unsupported("a string or object read as a vector item") : Num(x);
    public static double GetNum(V o, V k) => Num(Get(o, k));

    public static V Set(V o, string k, V v)
    { Counts.Hit(Counts.Op.Set);
      if (o.O is JsObject obj) obj.Set(k, v);
      else if (o.IsNullish) throw new JsThrow(MakeError("TypeError", $"Cannot set properties of {Str(o)} (setting '{k}')"));
      return v;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double Set(V o, double i, double v)
    {
      if (o.O is F64 f) { int n = (int)i; if (n == i && (uint)n < (uint)f.Length) { f.A[f.Off + n] = v; return v; } }
      else if (o.O is F32 g) { int n = (int)i; if (n == i && (uint)n < (uint)g.Length) { g.A[g.Off + n] = (float)v; return v; } }
      else if (o.O is JsTypedArray t) { int n = (int)i; if (n == i && (uint)n < (uint)t.Length) { t[n] = v; return v; } }
      Set(o, i, new V(v));
      return v;
    }
    public static V Set(V o, double i, V v)
    { Counts.Hit(Counts.Op.Set);
      if (v.IsNum && o.O is JsTypedArray) { Set(o, i, v.N); return v; }
      if (o.O is JsObject obj) obj.SetIndex(i, v);
      else if (o.IsNullish) throw new JsThrow(MakeError("TypeError", $"Cannot set properties of {Str(o)}"));
      return v;
    }
    public static V Set(V o, V k, V v) => k.IsNum ? Set(o, k.N, v) : Set(o, Key(k), v);

    // ---- calls
    public static readonly V[] None = Array.Empty<V>();
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static V Arg(V[] a, int i) => i < a.Length ? a[i] : default;
    public static JsArray Rest(V[] a, int from) { var r = new JsArray(Math.Max(0, a.Length - from)); for (int i = from; i < a.Length; i++) r.Push(a[i]); return r; }

    public static JsFunction Callable(V f, string what)
    {
      if (f.O is JsFunction fn) return fn;
      throw new JsThrow(MakeError("TypeError", what + " is not a function"));
    }
    public static V Call(V f, V self, params V[] args) { Counts.Hit(Counts.Op.Call); if (Allocs.On) Allocs.Note(args); return Callable(f, "value").F(self, args); }
    // a call with as many arguments as the function's own parameters goes to it with no array of arguments
    public static V Call(V f, V self) { Counts.Hit(Counts.Op.Call); return Callable(f, "value") is { Fixed: Func<V> d } ? d() : Call(f, self, None); }
    public static V Call(V f, V self, V a) { Counts.Hit(Counts.Op.Call); return Callable(f, "value") is { Fixed: Func<V, V> d } ? d(a) : Call(f, self, new[] { a }); }
    public static V Call(V f, V self, V a, V b) { Counts.Hit(Counts.Op.Call); return Callable(f, "value") is { Fixed: Func<V, V, V> d } ? d(a, b) : Call(f, self, new[] { a, b }); }
    public static V Call(V f, V self, V a, V b, V c) { Counts.Hit(Counts.Op.Call); return Callable(f, "value") is { Fixed: Func<V, V, V, V> d } ? d(a, b, c) : Call(f, self, new[] { a, b, c }); }
    public static V Call(V f, V[] args) => Callable(f, "value").F(default, args);
    public static V Invoke(V o, string name, params V[] args) { Counts.Hit(Counts.Op.Invoke); if (Allocs.On) Allocs.Note(args); return Callable(Get(o, name), name).F(o, args); }
    public static V Invoke(V o, string name) { Counts.Hit(Counts.Op.Invoke); return Callable(Get(o, name), name) is { Fixed: Func<V> d } ? d() : Invoke(o, name, None); }
    public static V Invoke(V o, string name, V a) { Counts.Hit(Counts.Op.Invoke); return Callable(Get(o, name), name) is { Fixed: Func<V, V> d } ? d(a) : Invoke(o, name, new[] { a }); }
    public static V Invoke(V o, string name, V a, V b) { Counts.Hit(Counts.Op.Invoke); return Callable(Get(o, name), name) is { Fixed: Func<V, V, V> d } ? d(a, b) : Invoke(o, name, new[] { a, b }); }
    public static V Invoke(V o, string name, V a, V b, V c) { Counts.Hit(Counts.Op.Invoke); return Callable(Get(o, name), name) is { Fixed: Func<V, V, V, V> d } ? d(a, b, c) : Invoke(o, name, new[] { a, b, c }); }
    // an inlined array method's receiver that is not an array: JS's TypeError when it has no such method, else unsupported
    public static Exception NotLooped(V o, string name)
    {
      Callable(Get(o, name), name);
      return new Unsupported($"{name} inlined as a loop, called on a {(o.O as JsObject)?.Class ?? "value"}");
    }
    public static V Invoke(V o, V name, params V[] args) => Callable(Get(o, name), Key(name)).F(o, args);
    public static V New(V f, params V[] args)
    {
      if (f.O is JsFunction fn) return fn.Construct(args, fn);
      throw new JsThrow(MakeError("TypeError", Str(f) + " is not a constructor"));
    }
    public static JsFunction Fn(string name, Fn f) => new(name, f);
    public static JsFunction Fn(string name, Func<V> f) => new(name, (s, a) => f(), f);
    public static JsFunction Fn(string name, Func<V, V> f) => new(name, (s, a) => f(Arg(a, 0)), f);
    public static JsFunction Fn(string name, Func<V, V, V> f) => new(name, (s, a) => f(Arg(a, 0), Arg(a, 1)), f);
    public static JsFunction Fn(string name, Func<V, V, V, V> f) => new(name, (s, a) => f(Arg(a, 0), Arg(a, 1), Arg(a, 2)), f);
    public static JsFunction Fn(string name, Func<V, V, V, V, V> f) => new(name, (s, a) => f(Arg(a, 0), Arg(a, 1), Arg(a, 2), Arg(a, 3)), f);
    public static JsFunction Fn(string name, Func<V, V, V, V, V, V> f) => new(name, (s, a) => f(Arg(a, 0), Arg(a, 1), Arg(a, 2), Arg(a, 3), Arg(a, 4)), f);
    public static JsFunction Fn(string name, Func<V, V, V, V, V, V, V> f) => new(name, (s, a) => f(Arg(a, 0), Arg(a, 1), Arg(a, 2), Arg(a, 3), Arg(a, 4), Arg(a, 5)), f);

    // ---- operators
    public static V Add(V a, V b)
    { Counts.Hit(Counts.Op.Add);
      if (a.IsNum && b.IsNum) return a.N + b.N;
      if (a.IsObj) a = ToPrimitive(a.Obj, "default");
      if (b.IsObj) b = ToPrimitive(b.Obj, "default");
      if (a.IsStr || b.IsStr) return string.Concat(Str(a), Str(b));
      return Num(a) + Num(b);
    }
    public static V Add(V a, double b) => a.IsNum ? a.N + b : Add(a, new V(b));
    public static V Add(double a, V b) => b.IsNum ? a + b.N : Add(new V(a), b);
    public static double Mod(double a, double b) => a % b;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double Sq(double a) => a * a;
    public static double Pow(double a, double b) => (double.IsNaN(b) || ((a == 1 || a == -1) && double.IsInfinity(b))) ? double.NaN : Fdlibm.pow(a, b);
    public static double Neg(V a) => -Num(a);
    public static double BitAnd(double a, double b) => Js.Num.I32(a) & Js.Num.I32(b);
    public static double BitOr(double a, double b) => Js.Num.I32(a) | Js.Num.I32(b);
    public static double BitXor(double a, double b) => Js.Num.I32(a) ^ Js.Num.I32(b);
    public static double BitNot(double a) => ~Js.Num.I32(a);
    public static double Shl(double a, double b) => Js.Num.I32(a) << (int)(Js.Num.U32(b) & 31);
    public static double Shr(double a, double b) => Js.Num.I32(a) >> (int)(Js.Num.U32(b) & 31);
    public static double UShr(double a, double b) => Js.Num.U32(a) >> (int)(Js.Num.U32(b) & 31);

    public static bool StrictEq(V a, V b)
    {
      if (a.IsNum) return b.IsNum && a.N == b.N;
      if (a.O is string s) return b.O is string t && s == t;
      if (a.IsBool) return b.IsBool && a.N == b.N;
      return ReferenceEquals(a.O, b.O);
    }
    public static bool StrictEq(V a, double b) => a.IsNum && a.N == b;
    public static bool StrictEq(double a, V b) => b.IsNum && a == b.N;
    public static bool StrictEq(V a, string b) => a.O is string s && s == b;
    public static bool LooseEq(V a, V b)
    {
      if (a.IsNullish || b.IsNullish) return a.IsNullish && b.IsNullish;
      if (a.O.GetType() == b.O.GetType() && a.IsNum == b.IsNum && a.IsBool == b.IsBool) return StrictEq(a, b);
      if (a.IsObj && b.IsObj) return ReferenceEquals(a.O, b.O);
      if (a.IsObj) a = ToPrimitive(a.Obj, "default");
      if (b.IsObj) b = ToPrimitive(b.Obj, "default");
      if (a.IsStr && b.IsStr) return a.S == b.S;
      return Num(a) == Num(b);
    }
    // relational comparison: two strings by code units, else as numbers (NaN compares false)
    static int? CompareStrings(V a, V b) => a.O is string s && b.O is string t ? string.CompareOrdinal(s, t) : null;
    public static bool Lt(V a, V b) { if (a.IsObj) a = ToPrimitive(a.Obj, "number"); if (b.IsObj) b = ToPrimitive(b.Obj, "number"); return CompareStrings(a, b) is int c ? c < 0 : Num(a) < Num(b); }
    public static bool Gt(V a, V b) => Lt(b, a);
    public static bool Le(V a, V b) { if (a.IsObj) a = ToPrimitive(a.Obj, "number"); if (b.IsObj) b = ToPrimitive(b.Obj, "number"); return CompareStrings(a, b) is int c ? c <= 0 : Num(a) <= Num(b); }
    public static bool Ge(V a, V b) => Le(b, a);

    public static bool In(V key, V o)
    {
      if (o.O is not JsObject obj) throw new JsThrow(MakeError("TypeError", "Cannot use 'in' operator"));
      return obj.Has(Key(key));
    }
    public static bool InstanceOf(V o, V c)
    {
      if (c.O is JsObject co && co.Get(JsSymbol.HasInstance.Key).O is JsFunction h) return Truthy(h.Call(c, o));
      if (o.O is not JsObject obj || c.O is not JsFunction f) return false;
      var proto = f.Prototype.O;
      for (var p = obj.Proto; p != null; p = p.Proto) if (ReferenceEquals(p, proto)) return true;
      return false;
    }
    public static bool Delete(V o, V k) => o.O is not JsObject obj || obj.Delete(Key(k));

    // ---- update helpers for values held as V
    public static double PostInc(ref V x) { var n = Num(x); x = n + 1; return n; }
    public static double PostDec(ref V x) { var n = Num(x); x = n - 1; return n; }
    public static double PreInc(ref V x) { var n = Num(x) + 1; x = n; return n; }
    public static double PreDec(ref V x) { var n = Num(x) - 1; x = n; return n; }

    // ---- literals
    public static JsArray Arr(params V[] items) => new(items);
    public static JsObject Obj() => new();
    // an object literal of a known shape: its values are its slots
    public static JsObject Obj(Shape s, V[] vals) => vals.Length == s.Count ? new JsObject { P = new Props(s, vals) } : Obj(s.Keys, vals);
    public static JsObject Obj(string[] keys, V[] vals) { var o = new JsObject(); for (int i = 0; i < keys.Length; i++) o.Define(keys[i], vals[i]); return o; }
    public static JsObject DefineGet(JsObject o, string k, V get) { o.DefineAccessor(k, get, default); return o; }
    public static JsObject DefineSet(JsObject o, string k, V set) { o.DefineAccessor(k, default, set); return o; }
    public static JsObject Put(JsObject o, string k, V v) { o.Define(k, v); return o; }
    public static JsObject Put(JsObject o, V k, V v) { o.Define(Key(k), v); return o; }
    public static JsObject SpreadInto(JsObject o, V from)
    { Counts.Hit(Counts.Op.Spread);
      if (from.O is JsRecord r && r.FieldsOnly) { for (int i = 0; i < r.Layout.Count; i++) o.Define(r.Layout.Keys[i], r.Read(i)); return o; }
      if (from.O is JsObject src) foreach (var k in src.OwnKeys()) { if (!src.IsEnumerable(k)) continue; var v = src.Get(k, from); o.Define(k, v); }
      else if (from.O is string s) for (int i = 0; i < s.Length; i++) o.Define(Js.Num.Str(i), s[i].ToString());
      return o;
    }
    public static JsObject ObjectRest(V from, params string[] skip)
    {
      var o = new JsObject();
      if (from.O is JsObject src) foreach (var k in src.EnumKeys()) if (Array.IndexOf(skip, k) < 0) o.Define(k, src.Get(k, from));
      return o;
    }
    public static V Regex(string source, string flags) => new JsRegExp(source, flags);

    // an array built from pieces, some spread
    public struct Builder
    {
      public JsArray A;
      public Builder Add(V v) { (A ??= new JsArray()).Push(v); return this; }
      public Builder Spread(V v)
      {
        A ??= new JsArray();
        if (v.O is JsArray a) { Reserve(a.Length); Array.Copy(a.Items, 0, A.Items, A.Length, a.Length); A.Length += a.Length; }
        else if (v.O is JsTypedArray t) { Reserve(t.Length); for (int i = 0; i < t.Length; i++) A.Items[A.Length++] = t[i]; }
        else foreach (var x in Iter(v)) A.Push(x);
        return this;
      }
      public Builder Spread(N3 v) => Add(v.X0).Add(v.X1).Add(v.X2);
      public Builder Spread(N4 v) => Add(v.X0).Add(v.X1).Add(v.X2).Add(v.X3);
      void Reserve(int n) { if (A.Length + n > A.Items.Length) A.Grow(A.Length + n); }
      public JsArray Done() => A ?? new JsArray();
      // (the builder's array never escapes, so a full one is handed over as it is)
      public V[] Args() => A == null ? None : A.Length == A.Items.Length ? A.Items : A.ToArray();
    }
    public static Builder Build() => new();
    // a value spread into a call, indexable as its items: an array or typed array as it is, any other iterable as an array
    public static V Spreadable(V v) => v.O is JsArray || v.O is JsTypedArray ? v : new V(Build().Spread(v).Done());
    public static Builder Build(int capacity) => new() { A = new JsArray(capacity) };
    // [...v] and f(...v) alone: one copy at its exact length
    public static JsArray Copy(V v) { Counts.Hit(Counts.Op.Copy); return v.O is JsArray a ? new(a.ToArray()) : Build().Spread(v).Done(); }
    public static JsArray Copy(N3 v) => v.Box();
    public static JsArray Copy(N4 v) => v.Box();
    public static V[] ArgsOf(V v) { Counts.Hit(Counts.Op.Copy); return v.O is JsArray a ? a.ToArray() : Build().Spread(v).Args(); }
    public static V[] ArgsOf(N3 v) => new V[] { v.X0, v.X1, v.X2 };
    public static V[] ArgsOf(N4 v) => new V[] { v.X0, v.X1, v.X2, v.X3 };

    // ---- iteration (live over arrays, as for-of over a growing array sees its new items)
    // a for-of's iteration: an array or typed array by index (no enumerator made), anything else as Iter
    public static Each ForOf(V v) => new(v);
    public static IEnumerable<V> Iter(V v)
    {
      switch (v.O)
      {
        case JsArray a: for (int i = 0; i < a.Length; i++) yield return a.Items[i]; break;
        case JsTypedArray t: for (int i = 0; i < t.Length; i++) yield return t[i]; break;
        case string s: for (int i = 0; i < s.Length; i += char.IsSurrogatePair(s, i) ? 2 : 1) yield return s.Substring(i, char.IsSurrogatePair(s, i) ? 2 : 1); break;
        case JsMap m: for (int i = 0; i < m.Entries.Count; i++) if (m.Entries[i].live) yield return Arr(m.Entries[i].k, m.Entries[i].v); break;
        case JsSet s: for (int i = 0; i < s.M.Entries.Count; i++) if (s.M.Entries[i].live) yield return s.M.Entries[i].k; break;
        case JsIterator it: while (it.Next(out var x)) yield return x; break;
        default: throw new JsThrow(MakeError("TypeError", Str(v) + " is not iterable"));
      }
    }
    public static IEnumerable<string> ForIn(V v)
    {
      var seen = new HashSet<string>();
      for (var o = v.O as JsObject; o != null; o = o.Proto)
        foreach (var k in o.OwnKeys()) if (seen.Add(k) && !JsSymbol.IsKey(k) && o.IsEnumerable(k)) yield return k;
    }

    // ---- errors
    public static JsObject MakeError(string kind, string message)
    {
      var e = new JsError(message);
      if (kind != "Error") e.Define("name", kind);
      return e;
    }
    public static string ErrorText(V v) => v.O is JsObject o && o.Has("message") ? Str(o.Get("message")) : Str(v);
    public static V Caught(Exception e) => e switch
    {
      JsThrow t => t.Value,
      Unsupported u => MakeError("Error", u.Message),
      _ => MakeError(e is IndexOutOfRangeException or NullReferenceException or InvalidCastException ? "TypeError" : "Error", e.Message),
    };
    public static Exception Throw(V v) => new JsThrow(v);

    // ---- async run synchronously: a host's loads resolve at once, so await takes a settled promise's value
    public static V Await(V v)
    {
      if (v.O is JsPromise p) { p.Wait(); if (p.Rejected) { if (p.Cause != null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(p.Cause).Throw(); throw new JsThrow(p.Value); } return p.Value; }
      return v;
    }
    public static V Async(Func<V> body)
    {
      try { return new JsPromise(Await(body())); }
      catch (JsThrow t) { return new JsPromise(t.Value, true) { Cause = t }; }
    }
    public static Unsupported Unsupported(string what) => new(what);
    public static V NotSupported(string what) => throw new Unsupported(what);
  }

  // An iterator a builtin returns (Map.keys(), entries() and the like)
  public sealed class JsIterator : JsObject
  {
    public static JsObject IteratorPrototype = new();
    readonly IEnumerator<V> e;
    public JsIterator(IEnumerable<V> items) : base(IteratorPrototype) { e = items.GetEnumerator(); }
    public bool Next(out V v) { if (e.MoveNext()) { v = e.Current; return true; } v = default; return false; }
  }

  public static partial class R
  {
    // a step for its effect, then a value: (a, b) without boxing a
    public static T Then<A, T>(A a, T b) => b;
    // (generic, so a value discarded is not boxed)
    public static T Seq<A, T>(A a, T b) => b;
    public static T Seq<A, B, T>(A a, B b, T c) => c;
    public static T Seq<A, B, C, T>(A a, B b, C c, T d) => d;
    public static T Seq<A, B, C, D, T>(A a, B b, C c, D d, T e) => e;
    public static T Seq<A, B, C, D, E, T>(A a, B b, C c, D d, E e, T f) => f;
    public static void Discard<T>(T _) { }
    public static JsArray ArrOf(V iterable) => new(System.Linq.Enumerable.ToArray(Iter(iterable)));
    // the numbers of one spread argument (Math.hypot(...v)), read straight from the array: Math reads them at once, so an
    // array of numbers is copied into one buffer kept for the next spread
    [ThreadStatic] static double[] spread;
    public static ReadOnlySpan<double> NumsOf(V v)
    {
      if (v.O is F64 f) return f.Span;
      if (v.O is JsArray a && AllNums(a))
      {
        if (spread == null || spread.Length < a.Length) spread = new double[Math.Max(16, a.Length)];
        for (int i = 0; i < a.Length; i++) spread[i] = a.Items[i].N;
        return spread.AsSpan(0, a.Length);
      }
      return Nums(System.Linq.Enumerable.ToArray(Iter(v)));
    }
    static bool AllNums(JsArray a) { for (int i = 0; i < a.Length; i++) if (!a.Items[i].IsNum) return false; return true; }
    public static double[] Nums(V[] a) { var r = new double[a.Length]; for (int i = 0; i < a.Length; i++) r[i] = Num(a[i]); return r; }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public static double Len(V o) => o.O is JsArray a ? a.Length : o.O is JsTypedArray t ? t.Length : o.O is string s ? s.Length : Num(Get(o, "length"));
    public static V NullishSet(V o, V k, Func<V> f) { var v = Get(o, k); return v.IsNullish ? Set(o, k, f()) : v; }
    public static V OrSet(V o, V k, Func<V> f) { var v = Get(o, k); return !Truthy(v) ? Set(o, k, f()) : v; }
    public static V AndSet(V o, V k, Func<V> f) { var v = Get(o, k); return Truthy(v) ? Set(o, k, f()) : v; }
    public static V NullishSet(V o, string k, Func<V> f) { var v = Get(o, k); return v.IsNullish ? Set(o, k, f()) : v; }
    public static V OrSet(V o, string k, Func<V> f) { var v = Get(o, k); return !Truthy(v) ? Set(o, k, f()) : v; }
    public static V AndSet(V o, string k, Func<V> f) { var v = Get(o, k); return Truthy(v) ? Set(o, k, f()) : v; }
    public static V NullishSet(V o, double k, Func<V> f) { var v = Get(o, k); return v.IsNullish ? Set(o, k, f()) : v; }
    public static V OrSet(V o, double k, Func<V> f) { var v = Get(o, k); return !Truthy(v) ? Set(o, k, f()) : v; }
    public static V AndSet(V o, double k, Func<V> f) { var v = Get(o, k); return Truthy(v) ? Set(o, k, f()) : v; }
    public static V MakeClass(string name, JsFunction baseClass, Func<JsClass, Fn> build)
    {
      Fn body = null;
      var c = new JsClass(name, (s, a) => body(s, a), baseClass);
      body = build(c);
      return c;
    }
  }

  public static partial class R
  {
    public static V Descriptor(V value, V get, V set, bool accessor, byte attrs)
    {
      var d = new JsObject();
      if (accessor) { d.Define("get", get); d.Define("set", set); } else { d.Define("value", value); d.Define("writable", (attrs & Props.W) != 0); }
      d.Define("enumerable", (attrs & Props.E) != 0); d.Define("configurable", (attrs & Props.C) != 0);
      return d;
    }
    public static V DescriptorOf(JsObject o, string k)
    {
      if (!o.GetOwnProperty(k, out var v, out var attrs)) return default;
      return v.O is Accessor a ? Descriptor(default, a.Get, a.Set, true, attrs) : Descriptor(v, default, default, false, attrs);
    }
    static int Flag(V d, string name) => d.O is JsObject o && o.Has(name) ? (Truthy(o.Get(name)) ? 1 : 0) : -1;
    public static void DefineProperty(JsObject o, string k, V d)
    {
      var get = Get(d, "get"); var set = Get(d, "set"); bool accessor = d.O is JsObject x && (x.Has("get") || x.Has("set"));
      o.DefineOwn(k, Get(d, "value"), get, set, accessor, Flag(d, "enumerable"), Flag(d, "writable"), Flag(d, "configurable"));
    }
  }

  public sealed class Cell { public V V; }
  public static partial class R
  {
    // a named function expression that calls itself: its name bound to the function it makes
    public static V SelfRef(Func<Cell, V> make) { var c = new Cell(); c.V = make(c); return c.V; }
  }

  // for-of over a value: arrays and typed arrays read by index as their iterator does (the length read each step);
  // anything else goes through R.Iter
  public struct Each
  {
    readonly JsArray array;
    readonly JsTypedArray typed;
    IEnumerator<V> other;
    int i;
    public V Current { get; private set; }
    public Each(V v)
    {
      array = v.O as JsArray; typed = v.O as JsTypedArray;
      other = array == null && typed == null ? R.Iter(v).GetEnumerator() : null;
      i = 0; Current = default;
    }
    public Each GetEnumerator() => this;
    public bool MoveNext()
    {
      if (array != null) { if (i >= array.Length) return false; Current = array.Items[i++]; return true; }
      if (typed != null) { if (i >= typed.Length) return false; Current = typed[i++]; return true; }
      if (!other.MoveNext()) return false;
      Current = other.Current;
      return true;
    }
    public void Dispose() => other?.Dispose();
  }
}
