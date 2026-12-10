// Values as tagged JSON, the form both sides read and write (typed arrays, undefined and non-finite numbers tagged)
export function toTagged(v, depth = 0, seen = new Set()) {
  if (depth > 12) return '$deep';
  if (v === undefined) return { $undef: 1 };
  if (typeof v === 'number') return Number.isFinite(v) ? v : { $num: String(v) };
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? { $fn: 1 } : v;
  if (seen.has(v)) return '$cycle';
  seen.add(v);
  try {
    if (v instanceof Float64Array) return { $f64: [...v].map((x) => toTagged(x)) };
    if (v instanceof Float32Array) return { $f32: [...v].map((x) => toTagged(x)) };
    if (v instanceof Int32Array) return { $i32: [...v] };
    if (v instanceof Uint8Array) return { $u8: [...v] };
    if (ArrayBuffer.isView(v)) return { ['$' + v.constructor.name]: [...v].map((x) => toTagged(x)) };
    if (Array.isArray(v)) {
      // (a hole reads undefined, as C# arrays have none)
      return Array.from(v, (x) => toTagged(x, depth + 1, seen));
    }
    if (Object.hasOwn(v, '_zod')) return { $schema: 1 };
    if (v instanceof Map) return { $map: [...v].map(([k, x]) => [toTagged(k, depth + 1, seen), toTagged(x, depth + 1, seen)]) };
    if (v instanceof Set) return { $set: [...v].map((x) => toTagged(x, depth + 1, seen)) };
    const o = {};
    for (const k of Object.keys(v)) o[k] = toTagged(v[k], depth + 1, seen);
    return o;
  } finally { seen.delete(v); }
}
export function fromTagged(v) {
  if (Array.isArray(v)) return v.map(fromTagged);
  if (!v || typeof v !== 'object') return v;
  if ('$f64' in v) return Float64Array.from(v.$f64.map(fromTagged));
  if ('$f32' in v) return Float32Array.from(v.$f32.map(fromTagged));
  if ('$i32' in v) return Int32Array.from(v.$i32);
  if ('$u8' in v) return Uint8Array.from(v.$u8);
  if ('$num' in v) return Number(v.$num);
  if ('$undef' in v) return undefined;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromTagged(x)]));
}

// Structural compare within tolerance: { equal, maxDiff, where }
export function compare(a, b, tol = 1e-9, path = '') {
  let maxDiff = 0;
  const fail = (where) => ({ equal: false, maxDiff: Infinity, where });
  if (typeof a === 'number' && typeof b === 'number') {
    const d = Math.abs(a - b);
    return d <= tol * Math.max(1, Math.abs(a)) ? { equal: true, maxDiff: d } : { equal: false, maxDiff: d, where: `${path}: ${a} vs ${b}` };
  }
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || (a === null) !== (b === null)) return fail(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`);
  if (a === null || typeof a !== 'object') return a === b ? { equal: true, maxDiff: 0 } : fail(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`);
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return fail(`${path}: keys ${ka.slice(0, 8)} vs ${kb.slice(0, 8)}`);
  for (const k of ka) {
    const r = compare(a[k], b[k], tol, `${path}.${k}`);
    if (!r.equal) return r;
    maxDiff = Math.max(maxDiff, r.maxDiff);
  }
  return { equal: true, maxDiff };
}
