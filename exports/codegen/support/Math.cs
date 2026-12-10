// Math as V8 computes it where results could differ (fdlibm's functions, hypot's scaled sum, round's ties toward +Infinity, max and min with NaN)
using System;
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public static class JsMath
  {
    public const double PI = Math.PI, E = Math.E, LN2 = 0.6931471805599453, LN10 = 2.302585092994046, LOG2E = 1.4426950408889634, LOG10E = 0.4342944819032518, SQRT2 = 1.4142135623730951, SQRT1_2 = 0.7071067811865476;
    [MethodImpl(MethodImplOptions.AggressiveInlining)] public static double abs(double x) => Math.Abs(x);
    [MethodImpl(MethodImplOptions.AggressiveInlining)] public static double sqrt(double x) => Math.Sqrt(x);
    public static double sin(double x) => Fdlibm.sin(x);
    public static double cos(double x) => Fdlibm.cos(x);
    public static double tan(double x) => Fdlibm.tan(x);
    public static double asin(double x) => Fdlibm.asin(x);
    public static double acos(double x) => Fdlibm.acos(x);
    public static double atan(double x) => Fdlibm.atan(x);
    public static double atan2(double y, double x) => Fdlibm.atan2(y, x);
    public static double sinh(double x) => Fdlibm.sinh(x);
    public static double cosh(double x) => Fdlibm.cosh(x);
    public static double tanh(double x) => Fdlibm.tanh(x);
    public static double asinh(double x) => Fdlibm.asinh(x);
    public static double acosh(double x) => Fdlibm.acosh(x);
    public static double atanh(double x) => Fdlibm.atanh(x);
    public static double exp(double x) => Fdlibm.exp(x);
    public static double expm1(double x) => Fdlibm.expm1(x);
    public static double log(double x) => Fdlibm.log(x);
    public static double log1p(double x) => Fdlibm.log1p(x);
    public static double log2(double x) => Fdlibm.log2(x);
    public static double log10(double x) => Fdlibm.log10(x);
    public static double cbrt(double x) => Fdlibm.cbrt(x);
    public static double floor(double x) => Math.Floor(x);
    public static double ceil(double x) => Math.Ceiling(x);
    public static double trunc(double x) => Math.Truncate(x);
    public static double sign(double x) => double.IsNaN(x) ? double.NaN : x > 0 ? 1 : x < 0 ? -1 : x;
    public static double fround(double x) => (float)x;
    public static double pow(double a, double b) => R.Pow(a, b);
    public static double imul(double a, double b) => unchecked(Num.I32(a) * Num.I32(b));
    public static double clz32(double a) { uint x = Num.U32(a); int n = 32; while (x != 0) { x >>= 1; n--; } return n; }
    public static double round(double x)
    {
      if (double.IsNaN(x) || double.IsInfinity(x)) return x;
      var r = Math.Floor(x);
      if (x - r >= 0.5) r += 1;
      return r == 0 && (x < 0 || BitConverter.DoubleToInt64Bits(x) < 0) ? -0.0 : r;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double max(double a, double b) => a > b ? a : a < b ? b : double.IsNaN(a) || double.IsNaN(b) ? double.NaN : (a == 0 && b == 0 ? (double.IsNegative(a) ? b : a) : a);
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double min(double a, double b) => a < b ? a : a > b ? b : double.IsNaN(a) || double.IsNaN(b) ? double.NaN : (a == 0 && b == 0 ? (double.IsNegative(a) ? a : b) : a);
    public static double max() => double.NegativeInfinity;
    public static double min() => double.PositiveInfinity;
    public static double max(double a) => a;
    public static double min(double a) => a;
    public static double max(double a, double b, double c) => max(max(a, b), c);
    public static double min(double a, double b, double c) => min(min(a, b), c);
    public static double max(double a, double b, double c, double d) => max(max(max(a, b), c), d);
    public static double min(double a, double b, double c, double d) => min(min(min(a, b), c), d);
    public static double max(params double[] xs) => max((ReadOnlySpan<double>)xs);
    public static double max(ReadOnlySpan<double> xs) { double m = double.NegativeInfinity; foreach (var x in xs) m = max(m, x); return m; }
    public static double min(params double[] xs) => min((ReadOnlySpan<double>)xs);
    public static double min(ReadOnlySpan<double> xs) { double m = double.PositiveInfinity; foreach (var x in xs) m = min(m, x); return m; }
    public static double hypot() => 0;
    public static double hypot(double a) => Math.Abs(a);
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double hypot(double a, double b)
    {
      a = Math.Abs(a); b = Math.Abs(b);
      double m = a > b ? a : b;
      if (double.IsInfinity(m)) return double.PositiveInfinity;
      if (double.IsNaN(a) || double.IsNaN(b)) return double.NaN;
      if (m == 0) return 0;
      double x = a / m, y = b / m, s = x * x, p = s + y * y;
      return Math.Sqrt(p) * m;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static double hypot(double a, double b, double c)
    {
      a = Math.Abs(a); b = Math.Abs(b); c = Math.Abs(c);
      double m = a > b ? a : b; m = m > c ? m : c;
      if (double.IsInfinity(m)) return double.PositiveInfinity;
      if (double.IsNaN(a) || double.IsNaN(b) || double.IsNaN(c)) return double.NaN;
      if (m == 0) return 0;
      double sum = 0, comp = 0;
      Kahan(a / m, ref sum, ref comp); Kahan(b / m, ref sum, ref comp); Kahan(c / m, ref sum, ref comp);
      return Math.Sqrt(sum) * m;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    static void Kahan(double n, ref double sum, ref double comp) { double s = n * n - comp, p = sum + s; comp = p - sum - s; sum = p; }
    public static double hypot(params double[] xs) => hypot((ReadOnlySpan<double>)xs);
    public static double hypot(ReadOnlySpan<double> xs)
    {
      double m = 0; bool nan = false;
      foreach (var v in xs) { var a = Math.Abs(v); if (double.IsNaN(a)) nan = true; else if (a > m) m = a; }
      if (double.IsInfinity(m)) return double.PositiveInfinity;
      if (nan) return double.NaN;
      if (m == 0) return 0;
      double sum = 0, comp = 0;
      foreach (var v in xs) Kahan(Math.Abs(v) / m, ref sum, ref comp);
      return Math.Sqrt(sum) * m;
    }
    static readonly Random rng = new(1);
    public static double random() => rng.NextDouble();
  }
}
