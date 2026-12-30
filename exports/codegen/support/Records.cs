// Records: objects whose keys the generator proved, made as sealed classes with a field per key (passes/shapes-*.mjs).
// To dynamic code a record is a plain JsObject: its fields first, in their order, then any key added later (a field from
// LateFrom on is such a key, present once written, keeping its place among them as a property of its own). A dynamic
// write of another type into a typed field, a delete of a field or a field redefined fails loudly.
using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public abstract class JsRecord : JsObject
  {
    protected JsRecord() { }
    protected JsRecord(JsObject proto) : base(proto) { }
    // the record's keys in order, the same Shape for every record of its class
    public abstract Shape Layout { get; }
    public abstract V Read(int i);
    public abstract void Write(int i, V v);
    // the fields of keys added later, from this place in the layout on, and which of them were written
    protected virtual int LateFrom => int.MaxValue;
    ulong added;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    protected void Added(int late) { if ((added & (1UL << late)) == 0) Add(late); }
    // (its place among the keys added later: a property of its own that reads go past, to the field)
    void Add(int late)
    {
      added |= 1UL << late;
      base.Define(Layout.Keys[LateFrom + late], default);
    }
    // the place of a key that is present, or -1
    int Present(string k)
    {
      int i = Layout.Find(k);
      return i < 0 || i < LateFrom || (added & (1UL << (i - LateFrom))) != 0 ? i : -1;
    }

    public override bool GetOwn(string k, out V v)
    {
      int i = Present(k);
      if (i < 0) return base.GetOwn(k, out v);
      v = Read(i);
      return true;
    }
    public override void Set(string k, V v)
    {
      int i = Layout.Find(k);
      if (i < 0 || Frozen && Present(k) < 0) { base.Set(k, v); return; }
      if (Frozen) throw new JsThrow(R.MakeError("TypeError", $"Cannot assign to read only property '{k}' of object"));
      Write(i, v);
    }
    public override void Define(string k, V v)
    {
      int i = Layout.Find(k);
      if (i < 0) base.Define(k, v); else Write(i, v);
    }
    public override bool HasOwn(string k) => Present(k) >= 0 || base.HasOwn(k);
    public override bool Delete(string k)
    {
      if (Present(k) < 0) return base.Delete(k);
      if (Frozen || Sealed) return false;
      throw new Unsupported($"delete of the record field '{k}'");
    }
    // integer keys added later come first, as ECMA-262 orders keys; the fields then; then other added keys
    public override List<string> OwnKeys()
    {
      var keys = FieldKeys();
      if (P == null) return keys;
      var added = P.Keys();
      int ints = added.FindIndex(k => !R.IsIndexKey(k, out _));
      if (ints < 0) ints = added.Count;
      keys.InsertRange(0, added.GetRange(0, ints));
      keys.AddRange(added.GetRange(ints, added.Count - ints));
      return keys;
    }
    public override List<string> EnumKeys() => P == null ? FieldKeys() : base.EnumKeys();
    List<string> FieldKeys()
    {
      int n = Math.Min(Layout.Count, LateFrom);
      var keys = new List<string>(n);
      for (int i = 0; i < n; i++) keys.Add(Layout.Keys[i]);
      return keys;
    }
    // its fields one by one, when no key was added: for spread and Object.assign
    public bool FieldsOnly => P == null;
    // whether no own property takes the name of a method of the class
    public bool Unshadowed(string k) => P == null || P.Find(k) < 0;
    public override bool IsEnumerable(string k) => Present(k) >= 0 || base.IsEnumerable(k);
    public override bool GetOwnProperty(string k, out V v, out byte attrs)
    {
      int i = Present(k);
      if (i < 0) return base.GetOwnProperty(k, out v, out attrs);
      v = Read(i);
      attrs = Props.All;
      return true;
    }
    public override void DefineOwn(string k, V value, V get, V set, bool accessor, int enumerable, int writable, int configurable)
    {
      int i = Layout.Find(k);
      if (i < 0) { base.DefineOwn(k, value, get, set, accessor, enumerable, writable, configurable); return; }
      if (accessor || enumerable == 0 || writable == 0 || configurable == 0) throw new Unsupported($"redefining the record field '{k}'");
      Write(i, value);
    }

    // { ...record }: a record of the same class with the same fields and added keys
    public T Spread<T>() where T : JsRecord
    {
      var copy = (T)MemberwiseClone();
      copy.P = null; copy.added = 0; copy.Frozen = false; copy.Sealed = false; copy.Proto = ObjectPrototype;
      if (Allocs.On) Allocs.Note(copy);
      if (P != null) foreach (var k in P.Keys()) if (base.IsEnumerable(k)) copy.Define(k, Get(k));
      return copy;
    }

    // a value written into a typed field by dynamic code
    protected static double Num(V v, string k) => v.IsNum ? v.N : throw new Unsupported($"a {R.TypeOf(v)} written into the number field '{k}'");
    protected static bool Bool(V v, string k) => v.IsBool ? v.N != 0 : throw new Unsupported($"a {R.TypeOf(v)} written into the boolean field '{k}'");
    protected static T ObjOrNull<T>(V v, string k) where T : class => v.IsNullish ? null : Obj<T>(v, k);
    protected static T Obj<T>(V v, string k) where T : class => v.O as T ?? throw new Unsupported($"a {R.TypeOf(v)} written into the field '{k}' of another kind");
  }
}
