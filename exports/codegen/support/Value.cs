// A JS value: a number in N, else what O holds (null for undefined, a Tag, a string or a JsObject)
using System;
using System.Globalization;
using System.Runtime.CompilerServices;

namespace Aya.Js
{

  public sealed class Tag { public readonly string Name; Tag(string n) => Name = n; public static readonly Tag Num = new("number"), Null = new("null"), Bool = new("boolean"); }

  public readonly struct V
  {
    public readonly double N;
    public readonly object O;
    [MethodImpl(MethodImplOptions.AggressiveInlining)] public V(double n) { N = n; O = Tag.Num; }
    V(double n, object o) { N = n; O = o; }
    public V(object o) { N = 0; O = o; Counts.Hit(Counts.Op.Box); }

    public static readonly V Undefined = default, Null = new(0, Tag.Null), True = new(1, Tag.Bool), False = new(0, Tag.Bool);
    public static V Bool(bool b) => b ? True : False;
    // a record or null: C# null is JS null
    public static V NullOr(object o) => o == null ? Null : new V(o);

    public bool IsUndefined => O == null;
    public bool IsNull => ReferenceEquals(O, Tag.Null);
    public bool IsNullish => O == null || ReferenceEquals(O, Tag.Null);
    public bool IsNum { [MethodImpl(MethodImplOptions.AggressiveInlining)] get => ReferenceEquals(O, Tag.Num); }
    public bool IsBool => ReferenceEquals(O, Tag.Bool);
    public bool IsStr => O is string;
    public bool IsObj => O is JsObject;
    public string S => (string)O;
    public JsObject Obj => O as JsObject;

    [MethodImpl(MethodImplOptions.AggressiveInlining)] public static implicit operator V(double d) => new(d);
    public static implicit operator V(bool b) => b ? True : False;
    public static implicit operator V(string s) => s == null ? Undefined : new V(s);
    public static implicit operator V(JsObject o) => o == null ? Null : new V(o);

    public override string ToString() => R.Str(this);
  }

  public static class Num
  {
    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // Number::toString as ECMA-262 has it: the shortest digits that round-trip, laid out by their exponent
    public static string Str(double d)
    {
      if (double.IsNaN(d)) return "NaN";
      if (d == 0) return "0";
      if (double.IsInfinity(d)) return d > 0 ? "Infinity" : "-Infinity";
      if (d < 0) return "-" + Str(-d);
      if (d < 1e15 && d == Math.Floor(d)) return ((long)d).ToString(Inv);
      var r = d.ToString("R", Inv);
      int e = 0, ei = r.IndexOfAny(new[] { 'E', 'e' });
      if (ei >= 0) { e = int.Parse(r.Substring(ei + 1), Inv); r = r.Substring(0, ei); }
      int dot = r.IndexOf('.');
      string digits = dot < 0 ? r : r.Remove(dot, 1);
      int n = (dot < 0 ? r.Length : dot) + e;
      int lead = 0; while (lead < digits.Length - 1 && digits[lead] == '0') { lead++; n--; }
      digits = digits.Substring(lead).TrimEnd('0');
      if (digits.Length == 0) digits = "0";
      int k = digits.Length;
      if (k <= n && n <= 21) return digits + new string('0', n - k);
      if (0 < n && n <= 21) return digits.Substring(0, n) + "." + digits.Substring(n);
      if (-6 < n && n <= 0) return "0." + new string('0', -n) + digits;
      int x = n - 1; string ex = (x < 0 ? "-" : "+") + Math.Abs(x).ToString(Inv);
      return k == 1 ? digits + "e" + ex : digits[0] + "." + digits.Substring(1) + "e" + ex;
    }

    // StringToNumber: whitespace trimmed, empty is 0, else the whole text as a decimal, hex or Infinity literal
    public static double Parse(string s)
    {
      s = s.Trim();
      if (s.Length == 0) return 0;
      if (s.Length > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) return long.TryParse(s.Substring(2), NumberStyles.HexNumber, Inv, out var h) ? h : double.NaN;
      if (s == "Infinity" || s == "+Infinity") return double.PositiveInfinity;
      if (s == "-Infinity") return double.NegativeInfinity;
      foreach (var c in s) if (!(char.IsDigit(c) || c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-')) return double.NaN;
      return double.TryParse(s, NumberStyles.Float, Inv, out var d) ? d : double.NaN;
    }

    public static double ParseFloat(string s)
    {
      s = s.TrimStart();
      var m = System.Text.RegularExpressions.Regex.Match(s, @"^[+-]?(Infinity|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)");
      if (!m.Success) return double.NaN;
      var t = m.Value;
      if (t.EndsWith("Infinity")) return t[0] == '-' ? double.NegativeInfinity : double.PositiveInfinity;
      return double.Parse(t, NumberStyles.Float, Inv);
    }

    public static double ToInt32(double d)
    {
      if (double.IsNaN(d) || double.IsInfinity(d)) return 0;
      return (int)(uint)(long)Math.Truncate(d % 4294967296.0);
    }
    public static int I32(double d) => (int)ToInt32(d);
    public static uint U32(double d) => (uint)I32(d);

    public static string Fixed(double d, int digits)
    {
      if (double.IsNaN(d)) return "NaN";
      if (Math.Abs(d) >= 1e21) return Str(d);
      var r = Math.Round((decimal)d, digits, MidpointRounding.AwayFromZero).ToString("F" + digits, Inv);
      return r == "-" + 0.ToString("F" + digits, Inv) ? r.Substring(1) : r;
    }
  }
}
