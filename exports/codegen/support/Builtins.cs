// The builtin prototypes and globals the runtime's code reaches
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace Aya.Js
{

  public static partial class B
  {
    public static readonly JsObject StringPrototype = new(), NumberPrototype = new(), BooleanPrototype = new();
    public static readonly V Undefined = default;

    static void M(JsObject proto, string name, Fn f) => proto.DefineHidden(name, new JsFunction(name, f));
    static V A(V[] a, int i) => i < a.Length ? a[i] : default;
    static JsFunction Fn(V f) => R.Callable(f, "callback");
    static int Len(V o) => o.O switch { JsArray a => a.Length, JsTypedArray t => t.Length, string s => s.Length, _ => G.Length(R.Num(R.Get(o, "length"))) };
    static V At(V o, int i) => o.O switch { JsArray a => a[i], JsTypedArray t => (uint)i < (uint)t.Length ? t[i] : default, _ => R.Get(o, (double)i) };
    static int Index(V v, int len, int dflt)
    {
      if (v.IsUndefined) return dflt;
      var d = Math.Truncate(R.Num(v)); if (double.IsNaN(d)) d = 0;
      return (int)(d < 0 ? Math.Max(0, len + d) : Math.Min(d, len));
    }
    static JsObject Self(V v) => v.Obj ?? throw new JsThrow(R.MakeError("TypeError", "not an object"));

    static B()
    {
      ArrayMethods(); TypedMethods(); StringMethods(); OtherMethods();
    }
    public static void Init() { }

    // ---- arrays (each callback's argument array made once and refilled: generated functions copy arguments out on entry)
    static void ArrayMethods()
    {
      var P = JsArray.ArrayPrototype;
      M(P, "push", (s, a) => { var t = (JsArray)s.O; foreach (var x in a) t.Push(x); return t.Length; });
      M(P, "pop", (s, a) => { var t = (JsArray)s.O; if (t.Length == 0) return default; var v = t.Items[t.Length - 1]; t.SetLength(t.Length - 1); return v; });
      M(P, "shift", (s, a) => { var t = (JsArray)s.O; if (t.Length == 0) return default; var v = t.Items[0]; Array.Copy(t.Items, 1, t.Items, 0, t.Length - 1); t.SetLength(t.Length - 1); return v; });
      M(P, "unshift", (s, a) => { var t = (JsArray)s.O; int n = t.Length; t.SetLength(n + a.Length); Array.Copy(t.Items, 0, t.Items, a.Length, n); Array.Copy(a, 0, t.Items, 0, a.Length); return t.Length; });
      M(P, "splice", (s, a) =>
      {
        var t = (JsArray)s.O; int n = t.Length, start = Index(A(a, 0), n, 0), del = a.Length < 2 ? n - start : Math.Max(0, Math.Min((int)R.Num(a[1]), n - start));
        if (a.Length == 0) del = 0;
        var removed = new JsArray(del); for (int i = 0; i < del; i++) removed.Push(t.Items[start + i]);
        int ins = Math.Max(0, a.Length - 2), tail = n - start - del;
        var rest = new V[tail]; Array.Copy(t.Items, start + del, rest, 0, tail);
        t.SetLength(start + ins + tail);
        for (int i = 0; i < ins; i++) t.Items[start + i] = a[i + 2];
        Array.Copy(rest, 0, t.Items, start + ins, tail);
        return removed;
      });
      M(P, "slice", (s, a) => { int n = Len(s), b = Index(A(a, 0), n, 0), e = Index(A(a, 1), n, n); var r = new JsArray(Math.Max(0, e - b)); for (int i = b; i < e; i++) r.Push(At(s, i)); return r; });
      M(P, "concat", (s, a) =>
      {
        var r = new JsArray(); foreach (var x in R.Iter(s)) r.Push(x);
        foreach (var v in a) if (v.O is JsArray va) for (int i = 0; i < va.Length; i++) r.Push(va.Items[i]); else r.Push(v);
        return r;
      });
      M(P, "join", (s, a) => Join(s, a.Length > 0 && !a[0].IsUndefined ? R.Str(a[0]) : ","));
      M(P, "toString", (s, a) => Join(s, ","));
      M(P, "reverse", (s, a) => { var t = (JsArray)s.O; Array.Reverse(t.Items, 0, t.Length); return s; });
      M(P, "indexOf", (s, a) => { int n = Len(s); for (int i = Index(A(a, 1), n, 0); i < n; i++) if (R.StrictEq(At(s, i), A(a, 0))) return i; return -1; });
      M(P, "lastIndexOf", (s, a) => { int n = Len(s); var d = a.Length > 1 ? Math.Truncate(R.Num(a[1])) : n - 1; if (double.IsNaN(d)) d = 0; for (int i = (int)Math.Max(-1, Math.Min(d < 0 ? n + d : d, n - 1)); i >= 0; i--) if (R.StrictEq(At(s, i), A(a, 0))) return i; return -1; });
      M(P, "includes", (s, a) => { int n = Len(s); var x = A(a, 0); for (int i = 0; i < n; i++) { var v = At(s, i); if (R.StrictEq(v, x) || (v.IsNum && x.IsNum && double.IsNaN(v.N) && double.IsNaN(x.N))) return true; } return false; });
      M(P, "at", (s, a) => { int n = Len(s), i = (int)Math.Truncate(R.Num(A(a, 0))); if (i < 0) i += n; return (uint)i < (uint)n ? At(s, i) : default; });
      M(P, "fill", (s, a) => { int n = Len(s), b = Index(A(a, 1), n, 0), e = Index(A(a, 2), n, n); for (int i = b; i < e; i++) R.Set(s, (double)i, A(a, 0)); return s; });
      M(P, "flat", (s, a) => { var r = new JsArray(); Flat(r, s, a.Length > 0 && !a[0].IsUndefined ? (int)R.Num(a[0]) : 1); return r; });
      M(P, "keys", (s, a) => new JsIterator(Enumerable.Range(0, Len(s)).Select(i => new V(i))));
      M(P, "values", (s, a) => new JsIterator(R.Iter(s)));
      M(P, "entries", (s, a) => new JsIterator(Enumerable.Range(0, Len(s)).Select(i => new V(R.Arr(i, At(s, i))))));
      Iterating(P, false);
      M(P, "sort", (s, a) => { var t = (JsArray)s.O; var sorted = Sorted(t.ToArray(), A(a, 0)); Array.Copy(sorted, t.Items, sorted.Length); return s; });
      M(P, "toSorted", (s, a) => new JsArray(Sorted(((JsArray)s.O).ToArray(), A(a, 0))));
    }

    // map, filter, forEach and the rest, on arrays and typed arrays alike (typed: map and filter keep their kind)
    static void Iterating(JsObject P, bool typed)
    {
      M(P, "forEach", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; f.F(A(a, 1), args); } return default; });
      M(P, "map", (s, a) =>
      {
        var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s);
        if (typed) { var t = ((JsTypedArray)s.O).Make(n); for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; t[i] = R.Num(f.F(A(a, 1), args)); } return t; }
        var r = new JsArray(n);
        for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; r.Push(f.F(A(a, 1), args)); }
        return r;
      });
      M(P, "filter", (s, a) =>
      {
        var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); var r = new JsArray();
        for (int i = 0; i < n; i++) { var v = At(s, i); args[0] = v; args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) r.Push(v); }
        if (!typed) return r;
        var t = ((JsTypedArray)s.O).Make(r.Length); for (int i = 0; i < r.Length; i++) t[i] = r.Items[i].N; return t;
      });
      M(P, "flatMap", (s, a) =>
      {
        var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); var r = new JsArray();
        for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; var v = f.F(A(a, 1), args); if (v.O is JsArray va) for (int k = 0; k < va.Length; k++) r.Push(va.Items[k]); else r.Push(v); }
        return r;
      });
      M(P, "reduce", (s, a) =>
      {
        var f = Fn(A(a, 0)); var args = new V[4]; args[3] = s; int n = Len(s), i = 0; V acc;
        if (a.Length > 1) acc = a[1];
        else { if (n == 0) throw new JsThrow(R.MakeError("TypeError", "Reduce of empty array with no initial value")); acc = At(s, 0); i = 1; }
        for (; i < n; i++) { args[0] = acc; args[1] = At(s, i); args[2] = i; acc = f.F(default, args); }
        return acc;
      });
      M(P, "reduceRight", (s, a) =>
      {
        var f = Fn(A(a, 0)); var args = new V[4]; args[3] = s; int i = Len(s) - 1; V acc;
        if (a.Length > 1) acc = a[1]; else acc = At(s, i--);
        for (; i >= 0; i--) { args[0] = acc; args[1] = At(s, i); args[2] = i; acc = f.F(default, args); }
        return acc;
      });
      M(P, "some", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) return true; } return false; });
      M(P, "every", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; if (!R.Truthy(f.F(A(a, 1), args))) return false; } return true; });
      M(P, "find", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); for (int i = 0; i < n; i++) { var v = At(s, i); args[0] = v; args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) return v; } return default; });
      M(P, "findIndex", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; int n = Len(s); for (int i = 0; i < n; i++) { args[0] = At(s, i); args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) return i; } return -1; });
      M(P, "findLast", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; for (int i = Len(s) - 1; i >= 0; i--) { var v = At(s, i); args[0] = v; args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) return v; } return default; });
      M(P, "findLastIndex", (s, a) => { var f = Fn(A(a, 0)); var args = new V[3]; args[2] = s; for (int i = Len(s) - 1; i >= 0; i--) { args[0] = At(s, i); args[1] = i; if (R.Truthy(f.F(A(a, 1), args))) return i; } return -1; });
    }

    static void Flat(JsArray into, V from, int depth)
    {
      int n = Len(from);
      for (int i = 0; i < n; i++) { var v = At(from, i); if (depth > 0 && v.O is JsArray) Flat(into, v, depth - 1); else into.Push(v); }
    }
    static string Join(V s, string sep)
    {
      var sb = new StringBuilder(); int n = Len(s);
      for (int i = 0; i < n; i++) { if (i > 0) sb.Append(sep); var v = At(s, i); if (!v.IsNullish) sb.Append(R.Str(v)); }
      return sb.ToString();
    }
    // a stable merge sort, as Array.prototype.sort is: undefined last, else by the comparator or by string
    public static V[] Sorted(V[] items, V cmp)
    {
      var defined = items.Where(v => !v.IsUndefined).ToArray(); int undef = items.Length - defined.Length;
      Comparison<V> c;
      if (cmp.O is JsFunction f) { var args = new V[2]; c = (x, y) => { args[0] = x; args[1] = y; var r = R.Num(f.F(default, args)); return r < 0 ? -1 : r > 0 ? 1 : 0; }; }
      else c = (x, y) => string.CompareOrdinal(R.Str(x), R.Str(y));
      var tmp = new V[defined.Length];
      MergeSort(defined, tmp, 0, defined.Length, c);
      var r = new V[items.Length]; Array.Copy(defined, r, defined.Length);
      return r;
    }
    static void MergeSort(V[] a, V[] tmp, int lo, int hi, Comparison<V> c)
    {
      if (hi - lo < 2) return;
      if (hi - lo <= 10)
      {
        for (int i = lo + 1; i < hi; i++) { var x = a[i]; int j = i - 1; while (j >= lo && c(a[j], x) > 0) { a[j + 1] = a[j]; j--; } a[j + 1] = x; }
        return;
      }
      int mid = (lo + hi) / 2;
      MergeSort(a, tmp, lo, mid, c); MergeSort(a, tmp, mid, hi, c);
      int p = lo, q = mid, k = lo;
      while (p < mid && q < hi) tmp[k++] = c(a[q], a[p]) < 0 ? a[q++] : a[p++];
      while (p < mid) tmp[k++] = a[p++];
      while (q < hi) tmp[k++] = a[q++];
      Array.Copy(tmp, lo, a, lo, hi - lo);
    }

    static void TypedMethods()
    {
      var P = JsTypedArray.TypedPrototype;
      Iterating(P, true);
      foreach (var name in new[] { "join", "indexOf", "lastIndexOf", "includes", "at", "keys", "values", "entries", "toString" }) P.DefineHidden(name, JsArray.ArrayPrototype.Get(name));
      M(P, "fill", (s, a) => { var t = (JsTypedArray)s.O; int n = t.Length, b = Index(A(a, 1), n, 0), e = Index(A(a, 2), n, n); var x = R.Num(A(a, 0)); for (int i = b; i < e; i++) t[i] = x; return s; });
      M(P, "subarray", (s, a) => { var t = (JsTypedArray)s.O; int n = t.Length, b = Index(A(a, 0), n, 0), e = Index(A(a, 1), n, n); return t.View(b, Math.Max(0, e - b)); });
      M(P, "slice", (s, a) => { var t = (JsTypedArray)s.O; int n = t.Length, b = Index(A(a, 0), n, 0), e = Index(A(a, 1), n, n); var r = t.Make(Math.Max(0, e - b)); for (int i = b; i < e; i++) r[i - b] = t[i]; return r; });
      M(P, "set", (s, a) => { var t = (JsTypedArray)s.O; int off = (int)(a.Length > 1 ? R.Num(a[1]) : 0), i = 0; var src = A(a, 0); int n = Len(src); for (; i < n; i++) t[off + i] = R.Num(At(src, i)); return default; });
      M(P, "reverse", (s, a) => { var t = (JsTypedArray)s.O; for (int i = 0, j = t.Length - 1; i < j; i++, j--) { var x = t[i]; t[i] = t[j]; t[j] = x; } return s; });
      M(P, "sort", (s, a) =>
      {
        var t = (JsTypedArray)s.O; var items = new V[t.Length]; for (int i = 0; i < t.Length; i++) items[i] = t[i];
        var sorted = A(a, 0).IsUndefined ? items.OrderBy(v => v.N).ToArray() : Sorted(items, a[0]);
        for (int i = 0; i < t.Length; i++) t[i] = sorted[i].N;
        return s;
      });
      M(P, "copyWithin", (s, a) => { var t = (JsTypedArray)s.O; int n = t.Length, to = Index(A(a, 0), n, 0), b = Index(A(a, 1), n, 0), e = Index(A(a, 2), n, n); var tmp = new double[Math.Max(0, e - b)]; for (int i = 0; i < tmp.Length; i++) tmp[i] = t[b + i]; for (int i = 0; i < tmp.Length && to + i < n; i++) t[to + i] = tmp[i]; return s; });
    }

    static void StringMethods()
    {
      var P = StringPrototype;
      M(P, "slice", (s, a) => { var t = s.S; int b = Index(A(a, 0), t.Length, 0), e = Index(A(a, 1), t.Length, t.Length); return e > b ? t.Substring(b, e - b) : ""; });
      M(P, "substring", (s, a) => { var t = s.S; int b = Clamp(A(a, 0), t.Length, 0), e = Clamp(A(a, 1), t.Length, t.Length); if (b > e) (b, e) = (e, b); return t.Substring(b, e - b); });
      M(P, "startsWith", (s, a) => s.S.Substring(Math.Min(s.S.Length, Clamp(A(a, 1), s.S.Length, 0))).StartsWith(R.Str(A(a, 0)), StringComparison.Ordinal));
      M(P, "endsWith", (s, a) => s.S.Substring(0, Clamp(A(a, 1), s.S.Length, s.S.Length)).EndsWith(R.Str(A(a, 0)), StringComparison.Ordinal));
      M(P, "includes", (s, a) => s.S.IndexOf(R.Str(A(a, 0)), Clamp(A(a, 1), s.S.Length, 0), StringComparison.Ordinal) >= 0);
      M(P, "indexOf", (s, a) => s.S.IndexOf(R.Str(A(a, 0)), Math.Min(s.S.Length, Clamp(A(a, 1), s.S.Length, 0)), StringComparison.Ordinal));
      M(P, "lastIndexOf", (s, a) => { string t = s.S, x = R.Str(A(a, 0)); var p = R.Num(A(a, 1)); for (int k = (int)Math.Min(double.IsNaN(p) ? t.Length : Math.Max(0, p), t.Length - x.Length); k >= 0; k--) if (string.CompareOrdinal(t, k, x, 0, x.Length) == 0) return k; return -1; });
      M(P, "toLowerCase", (s, a) => s.S.ToLowerInvariant());
      M(P, "toUpperCase", (s, a) => s.S.ToUpperInvariant());
      M(P, "trim", (s, a) => s.S.Trim());
      M(P, "trimStart", (s, a) => s.S.TrimStart());
      M(P, "trimEnd", (s, a) => s.S.TrimEnd());
      M(P, "padStart", (s, a) => Pad(s.S, A(a, 0), A(a, 1), true));
      M(P, "padEnd", (s, a) => Pad(s.S, A(a, 0), A(a, 1), false));
      M(P, "repeat", (s, a) => string.Concat(Enumerable.Repeat(s.S, (int)R.Num(A(a, 0)))));
      M(P, "charAt", (s, a) => { int i = (int)R.Num(A(a, 0)); return (uint)i < (uint)s.S.Length ? s.S[i].ToString() : ""; });
      M(P, "charCodeAt", (s, a) => { int i = a.Length > 0 ? (int)R.Num(a[0]) : 0; return (uint)i < (uint)s.S.Length ? s.S[i] : double.NaN; });
      M(P, "codePointAt", (s, a) => { int i = a.Length > 0 ? (int)R.Num(a[0]) : 0; return (uint)i < (uint)s.S.Length ? char.ConvertToUtf32(s.S, i) : default; });
      M(P, "at", (s, a) => { int n = s.S.Length, i = (int)R.Num(A(a, 0)); if (i < 0) i += n; return (uint)i < (uint)n ? s.S[i].ToString() : default; });
      M(P, "concat", (s, a) => s.S + string.Concat(a.Select(R.Str)));
      M(P, "toString", (s, a) => s);
      M(P, "valueOf", (s, a) => s);
      M(P, "localeCompare", (s, a) => Math.Sign(string.Compare(s.S, R.Str(A(a, 0)), StringComparison.InvariantCulture)));
      M(P, "split", (s, a) =>
      {
        var sep = A(a, 0); var r = new JsArray();
        if (sep.IsUndefined) { r.Push(s); return r; }
        string[] parts = sep.O is JsRegExp rx ? rx.Rx.Split(s.S) : R.Str(sep) == "" ? s.S.Select(c => c.ToString()).ToArray() : s.S.Split(R.Str(sep));
        foreach (var p in parts) r.Push(p);
        return r;
      });
      M(P, "replace", (s, a) => Replace(s.S, A(a, 0), A(a, 1), false));
      M(P, "replaceAll", (s, a) => Replace(s.S, A(a, 0), A(a, 1), true));
      M(P, "match", (s, a) =>
      {
        var rx = (JsRegExp)A(a, 0).O;
        if (rx.Global) { var ms = rx.Rx.Matches(s.S); if (ms.Count == 0) return V.Null; var r = new JsArray(); foreach (System.Text.RegularExpressions.Match m in ms) r.Push(m.Value); return r; }
        return MatchArray(rx.Rx.Match(s.S));
      });
      M(P, "matchAll", (s, a) => new JsIterator(((JsRegExp)A(a, 0).O).Rx.Matches(s.S).Select(m => MatchArray(m))));
      M(P, "search", (s, a) => { var m = ((JsRegExp)A(a, 0).O).Rx.Match(s.S); return m.Success ? m.Index : -1; });
    }
    static int Clamp(V v, int len, int dflt) { if (v.IsUndefined) return dflt; var d = R.Num(v); return double.IsNaN(d) ? 0 : (int)Math.Max(0, Math.Min(len, d)); }
    static string Pad(string s, V len, V fill, bool start)
    {
      int n = (int)R.Num(len); var f = fill.IsUndefined ? " " : R.Str(fill);
      if (n <= s.Length || f.Length == 0) return s;
      var sb = new StringBuilder(); while (sb.Length < n - s.Length) sb.Append(f);
      var p = sb.ToString(0, n - s.Length);
      return start ? p + s : s + p;
    }
    static V MatchArray(System.Text.RegularExpressions.Match m)
    {
      if (!m.Success) return V.Null;
      var r = new JsArray(); foreach (System.Text.RegularExpressions.Group g in m.Groups) r.Push(g.Success ? g.Value : default);
      r.Define("index", m.Index);
      return r;
    }
    static V Replace(string s, V pattern, V with, bool all)
    {
      string Sub(System.Text.RegularExpressions.Match m)
      {
        if (with.O is JsFunction f) { var args = new List<V>(); foreach (System.Text.RegularExpressions.Group g in m.Groups) args.Add(g.Success ? g.Value : default); args.Add(m.Index); args.Add(s); return R.Str(f.F(default, args.ToArray())); }
        var w = R.Str(with);
        return System.Text.RegularExpressions.Regex.Replace(w, @"\$(\$|&|\d{1,2})", x => x.Groups[1].Value == "$" ? "$" : x.Groups[1].Value == "&" ? m.Value : int.Parse(x.Groups[1].Value) < m.Groups.Count ? m.Groups[int.Parse(x.Groups[1].Value)].Value : x.Value);
      }
      if (pattern.O is JsRegExp rx) return rx.Global || all ? rx.Rx.Replace(s, Sub) : rx.Rx.Replace(s, Sub, 1);
      var p = System.Text.RegularExpressions.Regex.Escape(R.Str(pattern));
      var plain = new System.Text.RegularExpressions.Regex(p);
      return all ? plain.Replace(s, Sub) : plain.Replace(s, Sub, 1);
    }

    static void OtherMethods()
    {
      var O = JsObject.ObjectPrototype;
      M(O, "hasOwnProperty", (s, a) => s.Obj?.HasOwn(R.Key(A(a, 0))) ?? false);
      M(O, "toString", (s, a) => s.O is JsError e ? Str(e.Get("name").IsUndefined ? "Error" : e.Get("name")) + ": " + R.Str(e.Get("message")) : "[object " + (s.Obj?.Class ?? "Object") + "]");
      M(O, "valueOf", (s, a) => s);
      M(O, "propertyIsEnumerable", (s, a) => s.Obj is JsObject o && o.HasOwn(R.Key(A(a, 0))) && o.IsEnumerable(R.Key(A(a, 0))));
      M(O, "isPrototypeOf", (s, a) => { for (var p = A(a, 0).Obj?.Proto; p != null; p = p.Proto) if (ReferenceEquals(p, s.O)) return true; return false; });
      JsError.ErrorPrototype.DefineHidden("name", "Error"); JsError.ErrorPrototype.DefineHidden("message", "");

      var N = NumberPrototype;
      M(N, "toFixed", (s, a) => Num.Fixed(R.Num(s), (int)R.Num(A(a, 0))));
      M(N, "toString", (s, a) => a.Length == 0 || A(a, 0).IsUndefined || R.Num(a[0]) == 10 ? Num.Str(R.Num(s)) : Radix(R.Num(s), (int)R.Num(a[0])));
      M(N, "toPrecision", (s, a) => A(a, 0).IsUndefined ? Num.Str(R.Num(s)) : R.Num(s).ToString("G" + (int)R.Num(a[0]), System.Globalization.CultureInfo.InvariantCulture));
      M(N, "valueOf", (s, a) => R.Num(s));
      M(BooleanPrototype, "toString", (s, a) => R.Str(s));

      var F = JsFunction.FunctionPrototype;
      M(F, "call", (s, a) => Fn(s).F(A(a, 0), a.Skip(1).ToArray()));
      M(F, "apply", (s, a) => Fn(s).F(A(a, 0), A(a, 1).IsNullish ? R.None : R.Iter(a[1]).ToArray()));
      M(F, "bind", (s, a) => { var f = Fn(s); var self = A(a, 0); var bound = a.Skip(1).ToArray(); return new JsFunction("bound " + f.Name, (_, b) => f.F(self, bound.Concat(b).ToArray())); });

      var Mp = JsMap.MapPrototype;
      M(Mp, "get", (s, a) => ((JsMap)s.O).GetKey(A(a, 0)));
      M(Mp, "set", (s, a) => { ((JsMap)s.O).SetKey(A(a, 0), A(a, 1)); return s; });
      M(Mp, "has", (s, a) => ((JsMap)s.O).HasKey(A(a, 0)));
      M(Mp, "delete", (s, a) => ((JsMap)s.O).DeleteKey(A(a, 0)));
      M(Mp, "clear", (s, a) => { ((JsMap)s.O).Clear(); return default; });
      Mp.DefineAccessor("size", new JsFunction("size", (s, a) => ((JsMap)s.O).Size), default);
      M(Mp, "keys", (s, a) => new JsIterator(Live((JsMap)s.O).Select(e => e.k)));
      M(Mp, "values", (s, a) => new JsIterator(Live((JsMap)s.O).Select(e => e.v)));
      M(Mp, "entries", (s, a) => new JsIterator(Live((JsMap)s.O).Select(e => new V(R.Arr(e.k, e.v)))));
      M(Mp, "forEach", (s, a) => { var f = Fn(A(a, 0)); foreach (var e in Live((JsMap)s.O).ToList()) f.F(default, new[] { e.v, e.k, s }); return default; });

      var St = JsSet.SetPrototype;
      M(St, "add", (s, a) => { ((JsSet)s.O).M.SetKey(A(a, 0), A(a, 0)); return s; });
      M(St, "has", (s, a) => ((JsSet)s.O).M.HasKey(A(a, 0)));
      M(St, "delete", (s, a) => ((JsSet)s.O).M.DeleteKey(A(a, 0)));
      M(St, "clear", (s, a) => { ((JsSet)s.O).M.Clear(); return default; });
      St.DefineAccessor("size", new JsFunction("size", (s, a) => ((JsSet)s.O).M.Size), default);
      M(St, "values", (s, a) => new JsIterator(Live(((JsSet)s.O).M).Select(e => e.k)));
      M(St, "keys", (s, a) => new JsIterator(Live(((JsSet)s.O).M).Select(e => e.k)));
      M(St, "entries", (s, a) => new JsIterator(Live(((JsSet)s.O).M).Select(e => new V(R.Arr(e.k, e.k)))));
      M(St, "forEach", (s, a) => { var f = Fn(A(a, 0)); foreach (var e in Live(((JsSet)s.O).M).ToList()) f.F(default, new[] { e.k, e.k, s }); return default; });

      var W = JsWeakMap.WeakMapPrototype;
      M(W, "get", (s, a) => A(a, 0).Obj is JsObject k && ((JsWeakMap)s.O).T.TryGetValue(k, out var b) ? b.V : default);
      M(W, "set", (s, a) => { var t = ((JsWeakMap)s.O).T; var k = Self(A(a, 0)); t.Remove(k); t.Add(k, new JsWeakMap.Box { V = A(a, 1) }); return s; });
      M(W, "has", (s, a) => A(a, 0).Obj is JsObject k && ((JsWeakMap)s.O).T.TryGetValue(k, out _));
      M(W, "delete", (s, a) => A(a, 0).Obj is JsObject k && ((JsWeakMap)s.O).T.Remove(k));
      // (a WeakSet is a WeakMap of its members to true)
      var WS = JsWeakMap.WeakSetPrototype;
      M(WS, "add", (s, a) => { ((JsWeakMap)s.O).Put(A(a, 0), true); return s; });
      foreach (var name in new[] { "has", "delete" }) WS.Set(name, W.Get(name));


      var It = JsIterator.IteratorPrototype;
      M(It, "next", (s, a) => ((JsIterator)s.O).Next(out var v) ? R.Obj(new[] { "value", "done" }, new[] { v, V.False }) : R.Obj(new[] { "value", "done" }, new[] { default(V), V.True }));
      M(It, "map", (s, a) => { var f = Fn(A(a, 0)); return new JsIterator(R.Iter(s).Select((v, i) => f.F(default, new[] { v, new V(i) }))); });
      M(It, "filter", (s, a) => { var f = Fn(A(a, 0)); return new JsIterator(R.Iter(s).Where((v, i) => R.Truthy(f.F(default, new[] { v, new V(i) })))); });
      M(It, "toArray", (s, a) => new JsArray(R.Iter(s).ToArray()));

      var Rx = JsRegExp.RegExpPrototype;
      M(Rx, "test", (s, a) => ((JsRegExp)s.O).Rx.IsMatch(R.Str(A(a, 0))));
      M(Rx, "exec", (s, a) => MatchArray(((JsRegExp)s.O).Rx.Match(R.Str(A(a, 0)))));

      var Pr = JsPromise.PromisePrototype;
      M(Pr, "then", (s, a) => Then((JsPromise)s.O, A(a, 0), A(a, 1)));
      M(Pr, "catch", (s, a) => Then((JsPromise)s.O, default, A(a, 0)));
      M(Pr, "finally", (s, a) => ((JsPromise)s.O).React(p => { if (A(a, 0).O is JsFunction f) R.Await(f.Call(default)); return p.Rejected ? throw (p.Cause as JsThrow ?? new JsThrow(p.Value)) : p.Value; }));

      var D = JsDataView.DataViewPrototype;
      M(D, "setUint8", (s, a) => Put(s, a, new[] { (byte)Js.Num.U32(R.Num(A(a, 1))) }, 9));
      M(D, "setInt8", (s, a) => Put(s, a, new[] { (byte)Js.Num.I32(R.Num(A(a, 1))) }, 9));
      M(D, "setUint16", (s, a) => Put(s, a, BitConverter.GetBytes((ushort)Js.Num.U32(R.Num(A(a, 1)))), 2));
      M(D, "setInt16", (s, a) => Put(s, a, BitConverter.GetBytes((short)Js.Num.I32(R.Num(A(a, 1)))), 2));
      M(D, "setUint32", (s, a) => Put(s, a, BitConverter.GetBytes(Js.Num.U32(R.Num(A(a, 1)))), 2));
      M(D, "setInt32", (s, a) => Put(s, a, BitConverter.GetBytes(Js.Num.I32(R.Num(A(a, 1)))), 2));
      M(D, "setFloat32", (s, a) => Put(s, a, BitConverter.GetBytes((float)R.Num(A(a, 1))), 2));
      M(D, "setFloat64", (s, a) => Put(s, a, BitConverter.GetBytes(R.Num(A(a, 1))), 2));
      M(D, "getUint8", (s, a) => ((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 1)[0]);
      M(D, "getInt8", (s, a) => (sbyte)((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 1)[0]);
      M(D, "getUint16", (s, a) => BitConverter.ToUInt16(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 2), A(a, 1))));
      M(D, "getInt16", (s, a) => BitConverter.ToInt16(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 2), A(a, 1))));
      M(D, "getUint32", (s, a) => BitConverter.ToUInt32(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 4), A(a, 1))));
      M(D, "getInt32", (s, a) => BitConverter.ToInt32(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 4), A(a, 1))));
      M(D, "getFloat32", (s, a) => BitConverter.ToSingle(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 4), A(a, 1))));
      M(D, "getFloat64", (s, a) => BitConverter.ToDouble(Ordered(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), 8), A(a, 1))));
    }
    static string Str(V v) => R.Str(v);
    // (a promise's then: what its handler for how it settled answers, else how it settled)
    static V Then(JsPromise p, V done, V failed) => p.React(q => (q.Rejected ? failed : done).O is JsFunction f ? f.Call(default, q.Value) : q.Rejected ? throw (q.Cause as JsThrow ?? new JsThrow(q.Value)) : q.Value);
    static V Put(V s, V[] a, byte[] bytes, int arg) { Ordered(bytes, A(a, arg)).CopyTo(((JsDataView)s.O).Bytes((int)R.Num(A(a, 0)), bytes.Length)); return default; }
    static byte[] Ordered(Span<byte> b, V little) { var r = b.ToArray(); if (R.Truthy(little) != BitConverter.IsLittleEndian) Array.Reverse(r); return r; }
    static IEnumerable<(V k, V v)> Live(JsMap m) { for (int i = 0; i < m.Entries.Count; i++) if (m.Entries[i].live) yield return (m.Entries[i].k, m.Entries[i].v); }
    public static List<(V k, V v)> LiveEntries(JsMap m) => Live(m).ToList();
    static string Radix(double d, int radix)
    {
      if (d != Math.Floor(d)) throw new Unsupported("toString(radix) of a fraction");
      long n = (long)Math.Abs(d); if (n == 0) return "0";
      var sb = new StringBuilder(); while (n > 0) { sb.Insert(0, "0123456789abcdefghijklmnopqrstuvwxyz"[(int)(n % radix)]); n /= radix; }
      return (d < 0 ? "-" : "") + sb;
    }
  }
}
