// An array the generator proved is filled only with fresh vectors (fk's at and rot): held as values, until dynamic code
// sees it or an item of it. Then one JS array of item arrays is made, and from then on it is the only copy: reads and
// writes go through it, so JS sees one array whatever it keeps or writes.
using System;
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public interface IVector<T> where T : struct, IVector<T>
  {
    // (called on default(T), so it is a constrained call the JIT devirtualizes)
    T Read(V v);
    JsArray Box();
  }

  public sealed class Vectors<T> where T : struct, IVector<T>
  {
    T[] items;
    int length;
    V view;

    // the largest length held so far, so arrays of one skeleton are made once at their size
    static int longest = 16;

    public Vectors() { items = new T[longest]; }
    Vectors(V view) { this.view = view; }

    // a JS value written where one is held: the value itself is the only copy
    public static Vectors<T> Of(V v) => v.O is Vectors<T> own ? own : new(v);

    bool Viewed => items == null;
    public double Length => Viewed ? R.Num(R.Get(view, "length")) : length;

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public T At(double i)
    {
      int k = (int)i;
      return !Viewed && k == i && (uint)k < (uint)length ? items[k] : default(T).Read(R.Get(View(), i));
    }

    // an item as a JS value: the view's own
    public V Item(V k) => R.Get(View(), k);

    public T Put(double i, T v)
    {
      int k = (int)i;
      if (Viewed || k != i || k < 0 || k > length) { R.Set(View(), i, new V(v.Box())); return v; }
      if (k == items.Length) { Array.Resize(ref items, items.Length * 2); longest = items.Length; }
      items[k] = v;
      if (k == length) length++;
      return v;
    }
    public V Put(double i, V v) => R.Set(View(), i, v);

    // the JS array, made once; the values are dropped
    public V View()
    {
      if (Viewed) return view;
      var boxed = new V[length];
      for (int k = 0; k < length; k++) boxed[k] = new V(items[k].Box());
      view = new V(new JsArray(boxed));
      items = null;
      return view;
    }
  }
}
