// Objects: ordered properties, a prototype, accessors; arrays, functions, typed arrays, Map, Set, WeakMap, WeakSet, errors
using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public sealed class Accessor { public V Get, Set; }

  // A hidden class: the keys and attributes objects made the same way share, so a property read checks one reference
  public sealed class Shape
  {
    public readonly string[] Keys; public readonly byte[] Attrs;
    public int Count => Keys.Length;
    Dictionary<string, int> index;
    Dictionary<(string, byte), Shape> next;
    public static readonly Shape Empty = new(Array.Empty<string>(), Array.Empty<byte>());
    Shape(string[] keys, byte[] attrs) { Keys = keys; Attrs = attrs; if (keys.Length > 8) { index = new(); for (int i = 0; i < keys.Length; i++) index[keys[i]] = i; } }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public int Find(string k)
    {
      if (index != null) return index.TryGetValue(k, out var i) ? i : -1;
      var keys = Keys;
      for (int i = 0; i < keys.Length; i++) if (ReferenceEquals(keys[i], k)) return i;
      for (int i = 0; i < keys.Length; i++) if (keys[i] == k) return i;
      return -1;
    }
    // the transition taken last, read without the lock: most shapes have one
    sealed record Transition(string Key, byte Attr, Shape To);
    Transition last;
    public Shape With(string k, byte a)
    {
      var t = last;
      if (t != null && ReferenceEquals(t.Key, k) && t.Attr == a) return t.To;
      lock (this)
      {
        next ??= new();
        if (!next.TryGetValue((k, a), out var s))
        {
          var keys = new string[Keys.Length + 1]; Keys.CopyTo(keys, 0); keys[^1] = k;
          var attrs = new byte[Attrs.Length + 1]; Attrs.CopyTo(attrs, 0); attrs[^1] = a;
          next[(k, a)] = s = new Shape(keys, attrs);
        }
        last = new Transition(k, a, s);
        return s;
      }
    }
    // the shape of an object literal's keys, all plain
    public static Shape Of(params string[] keys) { var s = Empty; foreach (var k in keys) s = s.Find(k) >= 0 ? s : s.With(k, Props.All); return s; }
  }

  // Properties in insertion order, integer keys first when asked for keys (as ECMA-262 orders them). An object keeps a
  // shared Shape while it only gains plain properties; a delete, an attribute change, an accessor or many keys turn it
  // into a dictionary of its own.
  public sealed class Props
  {
    public Shape S;
    public V[] Vals;
    string[] keys; byte[] attrs;
    int count, live;
    Dictionary<string, int> index;
    public const byte E = 1, W = 2, C = 4, All = 7;
    const int MaxShaped = 32;

    public Props() { S = Shape.Empty; Vals = Array.Empty<V>(); }
    public Props(Shape s, V[] vals) { S = s; Vals = vals; }

    public int Count => S != null ? S.Count : live;

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public int Find(string k)
    {
      if (S != null) return S.Find(k);
      if (index != null) return index.TryGetValue(k, out var i) ? i : -1;
      for (int i = 0; i < count; i++) if (ReferenceEquals(keys[i], k)) return i;
      for (int i = 0; i < count; i++) if (keys[i] != null && keys[i] == k) return i;
      return -1;
    }
    public bool TryGet(string k, out V v) { int i = Find(k); if (i < 0) { v = default; return false; } v = Vals[i]; return true; }
    public ref V At(int i) => ref Vals[i];
    public byte Attrs(int i) => S != null ? S.Attrs[i] : attrs[i];
    public void SetAttrs(int i, byte a) { if (Attrs(i) == a) return; Unshare(); attrs[i] = a; }
    public void Set(string k, V v) => Set(k, v, All, false);
    public void Set(string k, V v, byte a, bool keepAttrs)
    {
      if (v.O is Accessor) Unshare();
      int i = Find(k);
      if (i >= 0) { Vals[i] = v; if (!keepAttrs) SetAttrs(i, a); return; }
      if (S != null && S.Count < MaxShaped)
      {
        int n = S.Count;
        if (n == Vals.Length) Array.Resize(ref Vals, Math.Max(4, n * 2));
        S = S.With(k, a); Vals[n] = v;
        return;
      }
      Unshare();
      if (count == keys.Length) { int m = Math.Max(4, count * 2); Array.Resize(ref keys, m); Array.Resize(ref Vals, m); Array.Resize(ref attrs, m); }
      keys[count] = k; Vals[count] = v; attrs[count] = a; index?.Add(k, count); count++; live++;
      if (index == null && count > 8) { index = new(); for (int j = 0; j < count; j++) if (keys[j] != null) index[keys[j]] = j; }
    }
    // into a dictionary of its own
    void Unshare()
    {
      if (S == null) return;
      count = live = S.Count;
      keys = new string[Math.Max(4, Vals.Length)]; S.Keys.CopyTo(keys, 0);
      attrs = new byte[keys.Length]; S.Attrs.CopyTo(attrs, 0);
      if (Vals.Length < keys.Length) Array.Resize(ref Vals, keys.Length);
      if (count > 8) { index = new(); for (int j = 0; j < count; j++) index[keys[j]] = j; }
      S = null;
    }
    public bool Remove(string k)
    {
      int i = Find(k);
      if (i < 0) return true;
      Unshare();
      keys[i] = null; Vals[i] = default; index?.Remove(k); live--;
      return true;
    }
    public List<string> Keys()
    {
      var ints = new List<(uint, string)>(); var strs = new List<string>(Count); List<string> syms = null;
      int n = S != null ? S.Count : count; var ks = S != null ? S.Keys : keys;
      for (int i = 0; i < n; i++)
      {
        var k = ks[i]; if (k == null) continue;
        if (R.IsIndexKey(k, out var u)) ints.Add((u, k)); else if (JsSymbol.IsKey(k)) (syms ??= new()).Add(k); else strs.Add(k);
      }
      if (ints.Count == 0 && syms == null) return strs;
      ints.Sort((a, b) => a.Item1.CompareTo(b.Item1));
      var all = new List<string>(Count); foreach (var (_, k) in ints) all.Add(k); all.AddRange(strs);
      if (syms != null) all.AddRange(syms);
      return all;
    }
  }

  public class JsObject
  {
    public JsObject Proto;
    public Props P;
    public bool Frozen, Sealed;
    public static JsObject ObjectPrototype = new() { Proto = null };

    public JsObject() { Proto = ObjectPrototype; if (Allocs.On) Allocs.Note(this); }
    public JsObject(JsObject proto) { Proto = proto; if (Allocs.On) Allocs.Note(this); }

    public virtual string Class => "Object";

    public virtual bool GetOwn(string k, out V v) { if (P != null && P.TryGet(k, out v)) return true; v = default; return false; }
    public virtual V Get(string k, V self)
    {
      for (var o = this; o != null; o = o.Proto)
        if (o.GetOwn(k, out var v)) return v.O is Accessor a ? (a.Get.O is JsFunction g ? g.Call(self) : default) : v;
      return default;
    }
    public V Get(string k) => Get(k, this);
    public virtual V GetIndex(double i) => Get(Num.Str(i));
    public virtual void SetIndex(double i, V v) => Set(Num.Str(i), v);

    public virtual void Set(string k, V v)
    {
      if (P != null) { int i = P.Find(k); if (i >= 0) { var own = P.At(i); if (own.O is Accessor a) { if (a.Set.O is JsFunction s) s.Call(this, v); return; } if ((P.Attrs(i) & Props.W) == 0 || Frozen) throw new JsThrow(R.MakeError("TypeError", $"Cannot assign to read only property '{k}' of object")); P.At(i) = v; return; } }
      for (var o = Proto; o != null; o = o.Proto)
        if (o.P != null && o.P.TryGet(k, out var pv) && pv.O is Accessor pa) { if (pa.Set.O is JsFunction s) s.Call(this, v); return; }
      if (Frozen) return;
      (P ??= new Props()).Set(k, v);
    }
    public virtual void Define(string k, V v) => (P ??= new Props()).Set(k, v);
    // a builtin's member: not enumerable, as the language's own are
    public void DefineHidden(string k, V v) => (P ??= new Props()).Set(k, v, Props.W | Props.C, false);
    public void DefineAccessor(string k, V get, V set)
    {
      if (P != null && P.TryGet(k, out var was) && was.O is Accessor a) { if (!get.IsUndefined) a.Get = get; if (!set.IsUndefined) a.Set = set; return; }
      Define(k, new V(new Accessor { Get = get, Set = set }));
    }
    public virtual bool HasOwn(string k) => P != null && P.Find(k) >= 0;
    public bool Has(string k) { for (var o = this; o != null; o = o.Proto) if (o.HasOwn(k)) return true; return false; }
    public virtual bool Delete(string k) { if (Frozen || Sealed) return false; P?.Remove(k); return true; }
    public virtual List<string> OwnKeys() => P == null ? new List<string>() : P.Keys();
    public virtual bool IsEnumerable(string k) { if (P == null) return false; int i = P.Find(k); return i >= 0 && (P.Attrs(i) & Props.E) != 0; }
    // what Object.keys, spread and for-in see: own enumerable string keys
    public virtual List<string> EnumKeys() { var keys = OwnKeys(); keys.RemoveAll(k => JsSymbol.IsKey(k) || !IsEnumerable(k)); return keys; }
    // a property's descriptor: value or accessor, and its attributes (enumerable, writable, configurable)
    public virtual bool GetOwnProperty(string k, out V v, out byte attrs)
    {
      attrs = 0;
      if (P != null) { int i = P.Find(k); if (i >= 0) { v = P.At(i); attrs = P.Attrs(i); return true; } }
      if (GetOwn(k, out v)) { attrs = Props.All; return true; }
      return false;
    }
    public virtual void DefineOwn(string k, V value, V get, V set, bool accessor, int enumerable, int writable, int configurable)
    {
      byte was = 0; bool had = GetOwnProperty(k, out _, out was);
      byte bit(int flag, byte b) => flag < 0 ? (had ? (byte)(was & b) : (byte)0) : flag > 0 ? b : (byte)0;
      var attrs = (byte)(bit(enumerable, Props.E) | bit(writable, Props.W) | bit(configurable, Props.C));
      P ??= new Props();
      if (accessor) P.Set(k, new V(new Accessor { Get = get, Set = set }), attrs, false);
      else P.Set(k, value, attrs, false);
    }
    public virtual bool IsCallable => false;
  }

  public sealed class JsArray : JsObject
  {
    public static JsObject ArrayPrototype = new();
    public V[] Items;
    public int Length;

    public JsArray() : base(ArrayPrototype) { Items = Array.Empty<V>(); }
    public JsArray(int capacity) : base(ArrayPrototype) { Items = capacity == 0 ? Array.Empty<V>() : new V[capacity]; }
    public JsArray(V[] items) : base(ArrayPrototype) { Items = items; Length = items.Length; }
    public JsArray(List<V> items) : this(items.ToArray()) { }
    public override string Class => "Array";


    public V this[int i] => (uint)i < (uint)Length ? Items[i] : default;

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public void Push(V v) { if (Length == Items.Length) Grow(Length + 1); Items[Length++] = v; }
    public void Grow(int need) { int n = Math.Max(need, Math.Max(4, Items.Length * 2)); Array.Resize(ref Items, n); }
    public void SetLength(int n)
    {
      if (n > Items.Length) Grow(n);
      if (n < Length) Array.Clear(Items, n, Length - n);
      Length = n;
    }

    public override V GetIndex(double d)
    {
      int i = (int)d;
      if (i == d && (uint)i < (uint)Length) return Items[i];
      return i == d && i >= 0 ? default : base.GetIndex(d);
    }
    public override void SetIndex(double d, V v)
    {
      int i = (int)d;
      if (i != d || i < 0) { base.SetIndex(d, v); return; }
      if (Frozen) return;
      if (i >= Length) SetLength(i + 1);
      Items[i] = v;
    }
    public override bool GetOwn(string k, out V v)
    {
      if (k == "length") { v = Length; return true; }
      if (R.IsIndexKey(k, out var n)) { v = n < Length ? Items[n] : default; return n < Length; }
      return base.GetOwn(k, out v);
    }
    public override void Set(string k, V v)
    {
      if (k == "length") { SetLength((int)R.Num(v)); return; }
      if (R.IsIndexKey(k, out var n)) { SetIndex(n, v); return; }
      base.Set(k, v);
    }
    public override bool HasOwn(string k) => k == "length" || (R.IsIndexKey(k, out var n) ? n < Length : base.HasOwn(k));
    public override bool IsEnumerable(string k) => k != "length" && (R.IsIndexKey(k, out var n) ? n < Length : base.IsEnumerable(k));
    public override bool GetOwnProperty(string k, out V v, out byte attrs)
    {
      if (k == "length") { v = Length; attrs = Props.W; return true; }
      if (R.IsIndexKey(k, out var n)) { attrs = Props.All; v = n < Length ? Items[n] : default; return n < Length; }
      return base.GetOwnProperty(k, out v, out attrs);
    }
    public override void DefineOwn(string k, V value, V get, V set, bool accessor, int enumerable, int writable, int configurable)
    {
      if (!accessor && (k == "length" || R.IsIndexKey(k, out _))) Set(k, value); else base.DefineOwn(k, value, get, set, accessor, enumerable, writable, configurable);
    }
    public override bool Delete(string k) { if (R.IsIndexKey(k, out var n) && n < Length) { Items[n] = default; return true; } return base.Delete(k); }
    public override List<string> OwnKeys()
    {
      var keys = new List<string>(Length);
      for (int i = 0; i < Length; i++) keys.Add(Num.Str(i));
      keys.AddRange(base.OwnKeys());
      return keys;
    }
    public V[] ToArray() { var a = new V[Length]; Array.Copy(Items, a, Length); return a; }
  }

  public delegate V Fn(V self, V[] args);

  public class JsFunction : JsObject
  {
    public static JsObject FunctionPrototype = new();
    public readonly Fn F;
    public string Name;
    public JsObject HomeProto;
    public bool IsClass;
    // the function called with its own parameters, where it reads no `this` and has at most three: Func<V, V, V> for two
    public readonly Delegate Fixed;
    public JsFunction(string name, Fn f, Delegate fixedArity = null) : base(FunctionPrototype) { Name = name; F = f; Fixed = fixedArity; }
    public override string Class => "Function";
    public override bool IsCallable => true;

    public V Call(V self, params V[] args) => F(self, args);
    public V Prototype
    {
      get { var p = Get("prototype"); if (p.IsUndefined) { var o = new JsObject(); o.DefineHidden("constructor", this); DefineHidden("prototype", o); return o; } return p; }
    }
    public virtual V Construct(V[] args, JsFunction newTarget)
    {
      var self = new JsObject(newTarget.Prototype.Obj);
      var r = F(self, args);
      return r.IsObj ? r : self;
    }
    public override bool GetOwn(string k, out V v)
    {
      if (base.GetOwn(k, out v)) return true;
      if (k == "name") { v = Name ?? ""; return true; }
      return false;
    }
    public override bool IsEnumerable(string k) => k != "prototype" && base.IsEnumerable(k);
  }

  // A class's constructor: builds `this` from its base (an ordinary object, or a builtin such as Error) and runs its body
  public sealed class JsClass : JsFunction
  {
    public readonly JsFunction Base;
    public JsClass(string name, Fn ctor, JsFunction baseClass) : base(name, ctor)
    {
      Base = baseClass; IsClass = true;
      var proto = new JsObject(baseClass == null ? ObjectPrototype : baseClass.Prototype.Obj);
      proto.DefineHidden("constructor", this);
      DefineHidden("prototype", proto);
      if (baseClass != null) Proto = baseClass;
    }
    public override V Construct(V[] args, JsFunction newTarget)
    {
      var self = Allocate(newTarget);
      var r = F(self, args);
      return r.IsObj ? r : self;
    }
    // a class whose instances are a record: made from the prototype (shapes-emit)
    public Func<JsObject, JsObject> Make;
    JsObject Allocate(JsFunction newTarget)
    {
      if (Make != null && newTarget == this) return Make(Prototype.Obj);
      for (JsFunction c = this; c != null; c = (c as JsClass)?.Base)
        if (c is not JsClass) { var o = c.Construct(Array.Empty<V>(), c).Obj; o.Proto = newTarget.Prototype.Obj; return o; }
      return new JsObject(newTarget.Prototype.Obj);
    }
    // super(...args): a builtin base fills in what it holds (Error's message)
    public V Super(V self, V[] args)
    {
      if (Base is JsClass bc) bc.F(self, args);
      else if (Base is BuiltinCtor b) b.Init?.Invoke(self.Obj, args);
      return default;
    }
  }

  public class BuiltinCtor : JsFunction
  {
    readonly Func<V[], V> make;
    public readonly Action<JsObject, V[]> Init;
    public BuiltinCtor(string name, Fn call, Func<V[], V> make, Action<JsObject, V[]> init = null) : base(name, call) { this.make = make; Init = init; }
    public override V Construct(V[] args, JsFunction newTarget) => make(args);
  }

  public sealed class JsError : JsObject
  {
    public static JsObject ErrorPrototype = new();
    public JsError(string message) : base(ErrorPrototype) { Define("message", message); }
    public override string Class => "Error";
  }

  public sealed class JsThrow : Exception
  {
    public readonly V Value;
    public JsThrow(V value) : base(R.ErrorText(value)) { Value = value; }
  }

  public sealed class Unsupported : Exception { public Unsupported(string what) : base("unsupported: " + what) { } }

  public sealed class JsMap : JsObject
  {
    public static JsObject MapPrototype = new();
    public readonly Dictionary<Key, int> Index = new();
    public readonly List<(V k, V v, bool live)> Entries = new();
    public int Size;
    public JsMap() : base(MapPrototype) { }
    public override string Class => "Map";
    public V GetKey(V k) => Index.TryGetValue(new Key(k), out var i) ? Entries[i].v : default;
    public bool HasKey(V k) => Index.ContainsKey(new Key(k));
    // a value the generator proved is of class T (passes/map-values.mjs); one set by dynamic code is checked here
    public T Get<T>(V k) where T : JsObject => (T)GetKey(k).O;
    public JsMap Put(V k, V v) { SetKey(k, v); return this; }
    public void SetKey(V k, V v)
    {
      var key = new Key(k);
      if (Index.TryGetValue(key, out var i)) Entries[i] = (Entries[i].k, v, true);
      else { Index[key] = Entries.Count; Entries.Add((k, v, true)); Size++; }
    }
    public bool DeleteKey(V k)
    {
      var key = new Key(k);
      if (!Index.TryGetValue(key, out var i)) return false;
      Index.Remove(key); Entries[i] = (default, default, false); Size--;
      return true;
    }
    public void Clear() { Index.Clear(); Entries.Clear(); Size = 0; }
  }

  public sealed class JsSet : JsObject
  {
    public static JsObject SetPrototype = new();
    public readonly JsMap M = new();
    public JsSet() : base(SetPrototype) { }
    public override string Class => "Set";
  }

  public sealed class JsWeakMap : JsObject
  {
    public static JsObject WeakMapPrototype = new(), WeakSetPrototype = new();
    public readonly ConditionalWeakTable<object, Box> T = new();
    public sealed class Box { public V V; }
    public JsWeakMap() : base(WeakMapPrototype) { }
    public JsWeakMap(JsObject proto) : base(proto) { }
    static object KeyOf(V k) => k.Obj ?? throw new JsThrow(R.MakeError("TypeError", "not an object"));
    // a value the generator proved is of class C (passes/map-values.mjs); one set by dynamic code is checked here
    public C Get<C>(V k) where C : JsObject => k.Obj is JsObject o && T.TryGetValue(o, out var b) ? (C)b.V.O : null;
    public JsWeakMap Put(V k, V v) { var o = KeyOf(k); T.Remove(o); T.Add(o, new Box { V = v }); return this; }
    public bool HasKey(V k) => k.Obj is JsObject o && T.TryGetValue(o, out _);
  }

  // SameValueZero as a dictionary key: numbers by value (NaN equal to NaN, 0 to -0), strings by text, others by reference
  public readonly struct Key : IEquatable<Key>
  {
    readonly double n; readonly object o;
    public Key(V v) { o = v.O; n = v.IsNum ? (v.N == 0 ? 0 : v.N) : v.IsBool ? v.N : 0; }
    public bool Equals(Key k) => ReferenceEquals(o, k.o) ? (n.Equals(k.n)) : o is string s && k.o is string t && s == t;
    public override bool Equals(object obj) => obj is Key k && Equals(k);
    public override int GetHashCode() => o is string s ? s.GetHashCode() : o is Tag ? n.GetHashCode() : RuntimeHelpers.GetHashCode(o);
  }

  // A promise: settled at once by a host's loads, its reactions (then, catch, finally) run as JS runs them, after the
  // code that made them, when the host drains them (Drain, between frames) or code awaits what they settle
  public sealed class JsPromise : JsObject
  {
    public static JsObject PromisePrototype = new();
    static readonly Queue<Action> reactions = new();
    public V Value { get; private set; }
    public bool Rejected { get; private set; }
    public bool Pending { get; private set; }
    public Exception Cause;
    List<Action> waiting;
    public JsPromise(V value, bool rejected = false) : base(PromisePrototype) { Value = value; Rejected = rejected; }
    JsPromise() : base(PromisePrototype) { Pending = true; }

    void Settle(V value, bool rejected, Exception cause = null)
    {
      if (!Pending) return;
      if (!rejected && value.O is JsPromise inner) { inner.Then(() => Settle(inner.Value, inner.Rejected, inner.Cause)); return; }
      (Value, Rejected, Cause, Pending) = (value, rejected, cause, false);
      foreach (var w in waiting ?? new()) reactions.Enqueue(w);
      waiting = null;
    }
    void Then(Action react) { if (Pending) (waiting ??= new()).Add(react); else reactions.Enqueue(react); }

    // the promise a reaction to this one settles: `react` given this one settled, answering its value or throwing
    public JsPromise React(Func<JsPromise, V> react)
    {
      var next = new JsPromise();
      Then(() =>
      {
        try { next.Settle(react(this), false); }
        catch (JsThrow t) { next.Settle(t.Value, true, t); }
      });
      return next;
    }

    // every reaction due, and those they make
    public static void Drain() { while (reactions.Count > 0) reactions.Dequeue()(); }
    // (awaited: reactions run until it settles)
    public void Wait()
    {
      while (Pending && reactions.Count > 0) reactions.Dequeue()();
      if (Pending) throw new Unsupported("an await of a promise nothing settles");
    }
  }

  public sealed class JsRegExp : JsObject
  {
    public static JsObject RegExpPrototype = new();
    public readonly System.Text.RegularExpressions.Regex Rx;
    public readonly string Source, Flags;
    public bool Global => Flags.Contains('g');
    public JsRegExp(string source, string flags) : base(RegExpPrototype)
    {
      Source = source; Flags = flags;
      var o = System.Text.RegularExpressions.RegexOptions.ECMAScript;
      if (flags.Contains('i')) o |= System.Text.RegularExpressions.RegexOptions.IgnoreCase;
      if (flags.Contains('m')) o |= System.Text.RegularExpressions.RegexOptions.Multiline;
      if (flags.Contains('s') || flags.Contains('u')) o &= ~System.Text.RegularExpressions.RegexOptions.ECMAScript;
      if (flags.Contains('s')) o |= System.Text.RegularExpressions.RegexOptions.Singleline;
      Rx = new System.Text.RegularExpressions.Regex(source, o);
      DefineOwn("lastIndex", 0, default, default, false, 0, 1, 0);
    }
  }

  // A symbol: a property key no string equals, stored as a private string key so property tables stay string-keyed
  public sealed class JsSymbol
  {
    public readonly string Description, Key;
    static int next;
    static readonly Dictionary<string, JsSymbol> byKey = new(), registry = new();
    public JsSymbol(string description) { Description = description; Key = "\u0001@" + (next++) + ":" + description; byKey[Key] = this; }
    public static bool IsKey(string k) => k.Length > 1 && k[0] == '\u0001' && k[1] == '@';
    public static V FromKey(string k) => IsKey(k) && byKey.TryGetValue(k, out var s) ? new V(s) : new V(k);
    public static JsSymbol For(string name) { lock (registry) return registry.TryGetValue(name, out var s) ? s : registry[name] = new JsSymbol(name); }
    public static readonly JsSymbol Iterator = new("Symbol.iterator"), HasInstance = new("Symbol.hasInstance"), AsyncIterator = new("Symbol.asyncIterator"), ToStringTag = new("Symbol.toStringTag"), ToPrimitive = new("Symbol.toPrimitive");
    public override string ToString() => "Symbol(" + Description + ")";
  }
}
