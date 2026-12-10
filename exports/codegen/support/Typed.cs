// Typed arrays over plain .NET arrays: a view is (array, offset, length), so subarray shares memory and math reads T[] directly
using System;
using System.Runtime.InteropServices;

namespace Aya.Js
{

  public sealed class JsArrayBuffer : JsObject
  {
    public static JsObject BufferPrototype = new();
    public readonly Array Backing;
    public JsArrayBuffer(Array backing) : base(BufferPrototype) { Backing = backing; }
    public int ByteLength => Buffer.ByteLength(Backing);
    public Span<byte> Bytes() => Backing switch
    {
      byte[] b => b,
      double[] d => MemoryMarshal.AsBytes(d.AsSpan()),
      float[] f => MemoryMarshal.AsBytes(f.AsSpan()),
      int[] i => MemoryMarshal.AsBytes(i.AsSpan()),
      uint[] u => MemoryMarshal.AsBytes(u.AsSpan()),
      short[] s => MemoryMarshal.AsBytes(s.AsSpan()),
      ushort[] s => MemoryMarshal.AsBytes(s.AsSpan()),
      sbyte[] s => MemoryMarshal.AsBytes(s.AsSpan()),
      _ => throw new Unsupported("buffer of " + Backing.GetType()),
    };
    public override bool GetOwn(string k, out V v) { if (k == "byteLength") { v = ByteLength; return true; } return base.GetOwn(k, out v); }
  }

  public abstract class JsTypedArray : JsObject
  {
    public static JsObject TypedPrototype = new();
    public int Off, Length;
    protected JsTypedArray(JsObject proto) : base(proto) { }
    public abstract double this[int i] { get; set; }
    // for-of over a typed array: its numbers in order
    public Numbers GetEnumerator() => new(this);
    public struct Numbers
    {
      readonly JsTypedArray a; int i;
      public Numbers(JsTypedArray a) { this.a = a; i = -1; }
      public bool MoveNext() => ++i < a.Length;
      public double Current => a[i];
    }
    public bool Has(double i) { int n = (int)i; return n == i && (uint)n < (uint)Length; }
    public abstract int BytesPer { get; }
    public abstract string Kind { get; }
    public abstract JsTypedArray Make(int n);
    public abstract JsTypedArray View(int off, int len);
    public abstract Array Raw { get; }
    public override string Class => Kind;

    public override V GetIndex(double d) { int i = (int)d; return i == d && (uint)i < (uint)Length ? this[i] : i == d ? default : base.GetIndex(d); }
    public override void SetIndex(double d, V v) { int i = (int)d; if (i == d) { if ((uint)i < (uint)Length) this[i] = R.Num(v); } else base.SetIndex(d, v); }
    public override bool GetOwn(string k, out V v)
    {
      switch (k)
      {
        case "length": v = Length; return true;
        case "byteOffset": v = Off * BytesPer; return true;
        case "byteLength": v = Length * BytesPer; return true;
        case "buffer": v = new JsArrayBuffer(Raw); return true;
        case "BYTES_PER_ELEMENT": v = BytesPer; return true;
      }
      if (R.IsIndexKey(k, out var n)) { v = n < Length ? this[(int)n] : default; return n < Length; }
      return base.GetOwn(k, out v);
    }
    public override void Set(string k, V v) { if (R.IsIndexKey(k, out var n)) SetIndex(n, v); else base.Set(k, v); }
    public override System.Collections.Generic.List<string> OwnKeys()
    {
      var keys = new System.Collections.Generic.List<string>(Length);
      for (int i = 0; i < Length; i++) keys.Add(Num.Str(i));
      keys.AddRange(base.OwnKeys());
      return keys;
    }
    public override bool IsEnumerable(string k) => R.IsIndexKey(k, out var n) ? n < Length : base.IsEnumerable(k);
  }

  public abstract class Typed<T> : JsTypedArray where T : unmanaged
  {
    public T[] A;
    protected Typed(JsObject proto, T[] a, int off, int len) : base(proto) { A = a; Off = off; Length = len; }
    public override Array Raw => A;
    public Span<T> Span => A.AsSpan(Off, Length);
  }

  public sealed class F64 : Typed<double>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public F64(int n) : base(Prototype, new double[n], 0, n) { }
    public F64(double[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = value; }
    public override int BytesPer => 8;
    public override string Kind => "Float64Array";
    public override JsTypedArray Make(int n) => new F64(n);
    public override JsTypedArray View(int off, int len) => new F64(A, Off + off, len);
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double At(double i) { int n = (int)i; return n == i && (uint)n < (uint)Length ? A[Off + n] : double.NaN; }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double Put(double i, double v) { int n = (int)i; if (n == i && (uint)n < (uint)Length) A[Off + n] = (v); return v; }
    public F64 Sub(double b, double e) { int s = (int)Math.Max(0, b < 0 ? Length + b : Math.Min(b, Length)), t = (int)Math.Max(0, e < 0 ? Length + e : Math.Min(e, Length)); return new F64(A, Off + s, Math.Max(0, t - s)); }
  }
  public sealed class F32 : Typed<float>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public F32(int n) : base(Prototype, new float[n], 0, n) { }
    public F32(float[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = (float)value; }
    public override int BytesPer => 4;
    public override string Kind => "Float32Array";
    public override JsTypedArray Make(int n) => new F32(n);
    public override JsTypedArray View(int off, int len) => new F32(A, Off + off, len);
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double At(double i) { int n = (int)i; return n == i && (uint)n < (uint)Length ? A[Off + n] : double.NaN; }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double Put(double i, double v) { int n = (int)i; if (n == i && (uint)n < (uint)Length) A[Off + n] = (float)(v); return v; }
    public F32 Sub(double b, double e) { int s = (int)Math.Max(0, b < 0 ? Length + b : Math.Min(b, Length)), t = (int)Math.Max(0, e < 0 ? Length + e : Math.Min(e, Length)); return new F32(A, Off + s, Math.Max(0, t - s)); }
  }
  public sealed class I32 : Typed<int>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public I32(int n) : base(Prototype, new int[n], 0, n) { }
    public I32(int[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = Num.I32(value); }
    public override int BytesPer => 4;
    public override string Kind => "Int32Array";
    public override JsTypedArray Make(int n) => new I32(n);
    public override JsTypedArray View(int off, int len) => new I32(A, Off + off, len);
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double At(double i) { int n = (int)i; return n == i && (uint)n < (uint)Length ? A[Off + n] : double.NaN; }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.AggressiveInlining)]
    public double Put(double i, double v) { int n = (int)i; if (n == i && (uint)n < (uint)Length) A[Off + n] = Num.I32(v); return v; }
    public I32 Sub(double b, double e) { int s = (int)Math.Max(0, b < 0 ? Length + b : Math.Min(b, Length)), t = (int)Math.Max(0, e < 0 ? Length + e : Math.Min(e, Length)); return new I32(A, Off + s, Math.Max(0, t - s)); }
  }
  public sealed class U32 : Typed<uint>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public U32(int n) : base(Prototype, new uint[n], 0, n) { }
    public U32(uint[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = Num.U32(value); }
    public override int BytesPer => 4;
    public override string Kind => "Uint32Array";
    public override JsTypedArray Make(int n) => new U32(n);
    public override JsTypedArray View(int off, int len) => new U32(A, Off + off, len);
  }
  public sealed class I16 : Typed<short>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public I16(int n) : base(Prototype, new short[n], 0, n) { }
    public I16(short[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = (short)Num.I32(value); }
    public override int BytesPer => 2;
    public override string Kind => "Int16Array";
    public override JsTypedArray Make(int n) => new I16(n);
    public override JsTypedArray View(int off, int len) => new I16(A, Off + off, len);
  }
  public sealed class U16 : Typed<ushort>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public U16(int n) : base(Prototype, new ushort[n], 0, n) { }
    public U16(ushort[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = (ushort)Num.I32(value); }
    public override int BytesPer => 2;
    public override string Kind => "Uint16Array";
    public override JsTypedArray Make(int n) => new U16(n);
    public override JsTypedArray View(int off, int len) => new U16(A, Off + off, len);
  }
  public sealed class I8 : Typed<sbyte>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public I8(int n) : base(Prototype, new sbyte[n], 0, n) { }
    public I8(sbyte[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = (sbyte)Num.I32(value); }
    public override int BytesPer => 1;
    public override string Kind => "Int8Array";
    public override JsTypedArray Make(int n) => new I8(n);
    public override JsTypedArray View(int off, int len) => new I8(A, Off + off, len);
  }
  public sealed class U8 : Typed<byte>
  {
    public static JsObject Prototype = new(TypedPrototype);
    public U8(int n) : base(Prototype, new byte[n], 0, n) { }
    public U8(byte[] a, int off, int len) : base(Prototype, a, off, len) { }
    public override double this[int i] { get => A[Off + i]; set => A[Off + i] = (byte)Num.I32(value); }
    public override int BytesPer => 1;
    public override string Kind => "Uint8Array";
    public override JsTypedArray Make(int n) => new U8(n);
    public override JsTypedArray View(int off, int len) => new U8(A, Off + off, len);
  }

  public sealed class JsDataView : JsObject
  {
    public static JsObject DataViewPrototype = new();
    public readonly JsArrayBuffer Buf; public readonly int Off, Len;
    public JsDataView(JsArrayBuffer buf, int off, int len) : base(DataViewPrototype) { Buf = buf; Off = off; Len = len; }
    public Span<byte> Bytes(int at, int n) => Buf.Bytes().Slice(Off + at, n);
  }

  // A subarray the generator proved is only read as numbers (passes/subarrays.mjs): the typed array and the view's place
  // in it, with no view object
  public readonly struct Subarray
  {
    readonly JsTypedArray array;
    readonly int start;
    public readonly int Length;

    public Subarray(JsTypedArray a, double begin, double end)
    {
      array = a;
      start = Place(begin, a.Length);
      Length = Math.Max(0, Place(end, a.Length) - start);
    }

    // of a value: JS throws where it has no subarray method, and one of its own is not followed
    public static Subarray Of(V a, V begin, V end)
    {
      if (a.O is JsTypedArray t) return new(t, R.Num(begin), end.IsUndefined ? t.Length : R.Num(end));
      _ = R.Invoke(a, "subarray", begin, end);
      throw new Unsupported("subarray of a value that is not a typed array");
    }

    // a relative index placed in a length, as subarray places begin and end
    static int Place(double x, int length)
    {
      double i = double.IsNaN(x) ? 0 : Math.Truncate(x);
      return (int)(i < 0 ? Math.Max(length + i, 0) : Math.Min(i, length));
    }

    // an item as a number: NaN where JS reads undefined
    public double this[double i] { get { int k = (int)i; return k == i && (uint)k < (uint)Length ? array[start + k] : double.NaN; } }

    // the items, for a spread into Math
    public ReadOnlySpan<double> Items => array is F64 f ? f.A.AsSpan(f.Off + start, Length) : R.NumsOf(View());

    // the view itself, where a JS value is needed
    public V View() => new(array.View(start, Length));
  }
}
