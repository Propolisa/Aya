// A corpus pack: the workers' results for one version of the analysis code and one clip list, in one file, so a load
// is a single request instead of thousands: a JSON index followed by every array of numbers as Float32 (typed arrays
// come back typed, plain ones plain), gzipped. Layout: index length (uint32), index, padding to 4 bytes, the numbers.
const SHORT = 8; // (arrays shorter than this stay in the index)
const isNumbers = (v) => Array.isArray(v) && v.length >= SHORT && v.every((x) => typeof x === 'number');

export function pack(value) {
  const chunks = []; let size = 0;
  const index = JSON.stringify(value, (_, v) => {
    const typed = ArrayBuffer.isView(v); if (!typed && !isNumbers(v)) return v;
    chunks.push(v); const ref = { $f: size, n: v.length, typed }; size += v.length; return ref;
  });
  const head = new TextEncoder().encode(index), at = Math.ceil((4 + head.length) / 4) * 4, out = new ArrayBuffer(at + size * 4);
  new DataView(out).setUint32(0, head.length, true); new Uint8Array(out, 4, head.length).set(head);
  const numbers = new Float32Array(out, at); let k = 0; for (const c of chunks) { numbers.set(c, k); k += c.length; }
  return out;
}

// An export (exports.js) is laid out the same way after a marker, each array at a byte offset, quantized: each takes the
// fewest bits whose worst error stays within `tolerance` (in the data's own units: rad, m, m/s): 8 or 16 bits spread over
// its own range (an error of at most half a step), or 32-bit floats, whatever its values; whole numbers exactly. Layout: MARK (uint32), index
// length (uint32), index, padding to 4 bytes, the arrays. Read back as 32-bit floats (typed arrays as Float32Array)
const MARK = 0x32585657, BITS = [8, 16];
export function packExport(value, tolerance) {
  const chunks = []; let bytes = 0;
  const index = JSON.stringify(value, (_, v) => {
    const typed = ArrayBuffer.isView(v); if (!typed && !isNumbers(v)) return v;
    let lo = Infinity, hi = -Infinity, whole = true; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; if (whole && !Number.isInteger(x)) whole = false; }
    // (whole numbers, such as indices, are kept exactly: a step of 1)
    const bits = whole ? BITS.find((b) => hi - lo < 2 ** b) ?? 32 : BITS.find((b) => (hi - lo) / (2 ** b - 1) / 2 <= tolerance) ?? 32, size = bits / 8, step = whole ? 1 : (hi - lo) / (2 ** bits - 1) || 1;
    bytes = Math.ceil(bytes / size) * size; chunks.push([v, bytes, bits, lo, step]);
    const ref = { $f: bytes, n: v.length, typed, ...(bits < 32 && { q: bits, lo, step }) }; bytes += v.length * size; return ref;
  });
  const head = new TextEncoder().encode(index), at = Math.ceil((8 + head.length) / 4) * 4, out = new ArrayBuffer(at + Math.ceil(bytes / 4) * 4), view = new DataView(out);
  view.setUint32(0, MARK, true); view.setUint32(4, head.length, true); new Uint8Array(out, 8, head.length).set(head);
  for (const [v, offset, bits, lo, step] of chunks) {
    if (bits === 32) { new Float32Array(out, at + offset, v.length).set(v); continue; }
    const a = new (bits === 8 ? Uint8Array : Uint16Array)(out, at + offset, v.length); for (let i = 0; i < v.length; i++) a[i] = Math.round((v[i] - lo) / step);
  }
  return out;
}

// (the arrays put back by a walk after parsing: a reviver, called for every value, takes several times as long)
const parsed = (bytes, array) => {
  const back = (v) => {
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (v[i] !== null && typeof v[i] === 'object') v[i] = back(v[i]); return v; }
    if (v.$f !== undefined) return array(v);
    for (const k in v) if (v[k] !== null && typeof v[k] === 'object') v[k] = back(v[k]);
    return v;
  };
  const value = JSON.parse(new TextDecoder().decode(bytes));
  return value !== null && typeof value === 'object' ? back(value) : value;
};
export function unpack(buffer) {
  if (new DataView(buffer).getUint32(0, true) === MARK) {
    const n = new DataView(buffer).getUint32(4, true), at = Math.ceil((8 + n) / 4) * 4;
    return parsed(new Uint8Array(buffer, 8, n), (v) => {
      const part = v.q ? new Float32Array(v.n) : new Float32Array(buffer.slice(at + v.$f, at + v.$f + v.n * 4));
      if (v.q) { const steps = new (v.q === 8 ? Uint8Array : Uint16Array)(buffer, at + v.$f, v.n); for (let i = 0; i < v.n; i++) part[i] = v.lo + steps[i] * v.step; }
      return v.typed ? part : Array.from(part);
    });
  }
  const n = new DataView(buffer).getUint32(0, true), numbers = new Float32Array(buffer, Math.ceil((4 + n) / 4) * 4);
  return parsed(new Uint8Array(buffer, 4, n), (v) => { const part = numbers.subarray(v.$f, v.$f + v.n); return v.typed ? Float64Array.from(part) : Array.from(part); });
}

export const through = async (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();
// kept on the server in PART-byte parts (`key-p0`, `key-p1`, ...) under a small index at `key` that counts them, so no
// one request holds the whole corpus
const PART = 32 << 20;
// the pack kept on the server under `key`, or null
export async function loadPack(key) {
  const r = await fetch(`/pack/${key}`); if (!r.ok) return null;
  const { parts } = JSON.parse(new TextDecoder().decode(await r.arrayBuffer()));
  const bytes = await Promise.all(Array.from({ length: parts }, async (_, i) => { const p = await fetch(`/pack/${key}-p${i}`); if (!p.ok) throw new Error('a pack part is missing'); return new Uint8Array(await p.arrayBuffer()); }));
  const whole = new Uint8Array(bytes.reduce((a, b) => a + b.length, 0)); let at = 0; for (const b of bytes) { whole.set(b, at); at += b.length; }
  return unpack(await through(whole, new DecompressionStream('gzip')));
}
export async function keepPack(key, value) {
  const data = new Uint8Array(await through(pack(value), new CompressionStream('gzip'))), parts = Math.ceil(data.length / PART);
  for (let i = 0; i < parts; i++) await fetch(`/pack/${key}-p${i}`, { method: 'POST', body: data.subarray(i * PART, (i + 1) * PART) });
  await fetch(`/pack/${key}`, { method: 'POST', body: JSON.stringify({ parts }) });
}
