// Vectors and quaternions the generator proved are only read: values with no heap allocation, copied into a JS array
// (Box) where they escape, read from one (Of) where a JS value comes in
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public readonly struct N3 : IVector<N3>
  {
    public readonly double X0, X1, X2;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public N3(double x0, double x1, double x2) { X0 = x0; X1 = x1; X2 = x2; }
    public JsArray Box() => new(new V[] { X0, X1, X2 });
    // an item by index as a number: NaN past the end, where JS reads undefined
    public double At(double i) => i == 0 ? X0 : i == 1 ? X1 : i == 2 ? X2 : double.NaN;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static N3 Of(V v) => new(R.VecItem(v, 0d), R.VecItem(v, 1d), R.VecItem(v, 2d));
    public N3 Read(V v) => Of(v);
  }

  public readonly struct N4 : IVector<N4>
  {
    public readonly double X0, X1, X2, X3;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public N4(double x0, double x1, double x2, double x3) { X0 = x0; X1 = x1; X2 = x2; X3 = x3; }
    public JsArray Box() => new(new V[] { X0, X1, X2, X3 });
    public N3 Tail() => new(X1, X2, X3);
    // an item by index as a number: NaN past the end, where JS reads undefined
    public double At(double i) => i == 0 ? X0 : i == 1 ? X1 : i == 2 ? X2 : i == 3 ? X3 : double.NaN;
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static N4 Of(V v) => new(R.VecItem(v, 0d), R.VecItem(v, 1d), R.VecItem(v, 2d), R.VecItem(v, 3d));
    public N4 Read(V v) => Of(v);
  }
}
