// JSON.parse and JSON.stringify over the value model
using System;
using System.Globalization;
using System.Text;

namespace Aya.Js
{

  public static class Json
  {
    public static V Parse(string s) { int i = 0; var v = Value(s, ref i); Ws(s, ref i); if (i != s.Length) throw Bad(i); return v; }
    static JsThrow Bad(int i) => new(R.MakeError("SyntaxError", "Unexpected token in JSON at position " + i));
    static void Ws(string s, ref int i) { while (i < s.Length && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t')) i++; }
    static V Value(string s, ref int i)
    {
      Ws(s, ref i);
      if (i >= s.Length) throw Bad(i);
      switch (s[i])
      {
        case '{':
          {
            i++; var o = new JsObject(); Ws(s, ref i);
            if (s[i] == '}') { i++; return o; }
            while (true)
            {
              Ws(s, ref i); var k = Str(s, ref i); Ws(s, ref i);
              if (s[i++] != ':') throw Bad(i);
              o.Define(k, Value(s, ref i)); Ws(s, ref i);
              if (s[i] == ',') { i++; continue; }
              if (s[i++] == '}') return o;
              throw Bad(i);
            }
          }
        case '[':
          {
            i++; var a = new JsArray(); Ws(s, ref i);
            if (s[i] == ']') { i++; return a; }
            while (true)
            {
              a.Push(Value(s, ref i)); Ws(s, ref i);
              if (s[i] == ',') { i++; continue; }
              if (s[i++] == ']') return a;
              throw Bad(i);
            }
          }
        case '"': return Str(s, ref i);
        case 't': i += 4; return true;
        case 'f': i += 5; return false;
        case 'n': i += 4; return V.Null;
        default:
          {
            int b = i; while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
            return double.Parse(s.AsSpan(b, i - b), NumberStyles.Float, CultureInfo.InvariantCulture);
          }
      }
    }
    static string Str(string s, ref int i)
    {
      if (s[i] != '"') throw Bad(i);
      i++; int b = i;
      while (s[i] != '"' && s[i] != '\\') i++;
      if (s[i] == '"') return s.Substring(b, i++ - b);
      var sb = new StringBuilder(s, b, i - b, i - b + 16);
      while (s[i] != '"')
      {
        var c = s[i++];
        if (c != '\\') { sb.Append(c); continue; }
        c = s[i++];
        sb.Append(c switch { 'n' => '\n', 't' => '\t', 'r' => '\r', 'b' => '\b', 'f' => '\f', 'u' => (char)Convert.ToInt32(s.Substring((i += 4) - 4, 4), 16), _ => c });
      }
      i++;
      return sb.ToString();
    }

    public static V Stringify(V v, V indent)
    {
      var gap = indent.IsNum ? new string(' ', Math.Min(10, (int)indent.N)) : indent.IsStr ? indent.S : "";
      var sb = new StringBuilder();
      return Write(sb, v, gap, "", default, "") ? sb.ToString() : default;
    }
    static bool Write(StringBuilder sb, V v, string gap, string at, V holder, string key)
    {
      if (v.O is JsObject jo && jo.Get("toJSON").O is JsFunction tj) v = tj.Call(v, key);
      switch (v.O)
      {
        case null: return false;
        case JsFunction: return false;
        case string s: Quote(sb, s); return true;
        case Tag t when t == Tag.Num: sb.Append(double.IsFinite(v.N) ? Num.Str(v.N) : "null"); return true;
        case Tag t when t == Tag.Null: sb.Append("null"); return true;
        case Tag t when t == Tag.Bool: sb.Append(v.N != 0 ? "true" : "false"); return true;
      }
      var o = (JsObject)v.O; var inner = at + gap; bool first = true;
      if (o is JsArray a)
      {
        sb.Append('[');
        for (int i = 0; i < a.Length; i++)
        {
          if (!first) sb.Append(','); first = false;
          if (gap.Length > 0) sb.Append('\n').Append(inner);
          if (!Write(sb, a.Items[i], gap, inner, v, Num.Str(i))) sb.Append("null");
        }
        if (gap.Length > 0 && a.Length > 0) sb.Append('\n').Append(at);
        sb.Append(']');
        return true;
      }
      sb.Append('{');
      foreach (var k in o.EnumKeys())
      {
        var x = o.Get(k, v);
        if (x.IsUndefined || x.O is JsFunction) continue;
        var mark = sb.Length;
        if (!first) sb.Append(','); 
        if (gap.Length > 0) sb.Append('\n').Append(inner);
        Quote(sb, k); sb.Append(gap.Length > 0 ? ": " : ":");
        if (!Write(sb, x, gap, inner, v, k)) { sb.Length = mark; continue; }
        first = false;
      }
      if (gap.Length > 0 && !first) sb.Append('\n').Append(at);
      sb.Append('}');
      return true;
    }
    static void Quote(StringBuilder sb, string s)
    {
      sb.Append('"');
      foreach (var c in s)
        switch (c)
        {
          case '"': sb.Append("\\\""); break;
          case '\\': sb.Append("\\\\"); break;
          case '\n': sb.Append("\\n"); break;
          case '\r': sb.Append("\\r"); break;
          case '\t': sb.Append("\\t"); break;
          case '\b': sb.Append("\\b"); break;
          case '\f': sb.Append("\\f"); break;
          default: if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); break;
        }
      sb.Append('"');
    }
  }
}
