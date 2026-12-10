// The perceptron (mlp.js) on WebAssembly SIMD: one dense layer as a hand-assembled module (no toolchain), 16 outputs at a
// time in four f32x4 accumulators, weights transposed so each input is one broadcast against a row of outputs; ELU on
// the result in JavaScript. The same interface as mlp(): run(input, output, batch).
import { dequantized } from './mlp.js';

const I32 = 0x7f, V128 = 0x7b, LANES = 16;
const uleb = (n) => { const out = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n); return out; };
const sleb = (n) => { const out = []; for (;;) { const b = n & 0x7f; n >>= 7; if ((n === 0 && !(b & 0x40)) || (n === -1 && b & 0x40)) { out.push(b); return out; } out.push(b | 0x80); } };
const vec = (items) => [...uleb(items.length), ...items.flat()];
const section = (id, body) => [id, ...uleb(body.length), ...body];
const str = (s) => vec([...s].map((c) => c.charCodeAt(0)));

// instructions
const get = (l) => [0x20, l], set = (l) => [0x21, l], i32 = (n) => [0x41, ...sleb(n)];
const add = [0x6a], mul = [0x6c], shl = [0x74], geu = [0x4f], end = [0x0b];
const block = [0x02, 0x40], loop = [0x03, 0x40], br = (d) => [0x0c, d], brIf = (d) => [0x0d, d];
const simd = (op, ...memarg) => [0xfd, ...uleb(op), ...memarg];
const f32load = [0x2a, 2, 0], v128load = (offset) => simd(0x00, 4, ...uleb(offset)), v128store = (offset) => simd(0x0b, 4, ...uleb(offset));
const splat = simd(0x13), fadd = simd(0xe4), fmul = simd(0xe6);

// dense(w, b, x, y, inputs, outputs, batch): y[n][o] = b[o] + sum_i x[n][i] w[i][o], outputs a multiple of 16
const [W, B, X, Y, IN, OUT, BATCH, n, o, i, xr, wp, stride, acc] = Array.from({ length: 14 }, (_, k) => k);
const forLoop = (v, limit, step, body) => [...i32(0), ...set(v), ...block, ...loop, ...get(v), ...get(limit), ...geu, ...brIf(1), ...body, ...get(v), ...i32(step), ...add, ...set(v), ...br(0), ...end, ...end];
const at = (base, index, shift = 2) => [...get(base), ...get(index), ...i32(shift), ...shl, ...add];
const body = [
  ...get(OUT), ...i32(2), ...shl, ...set(stride),
  ...forLoop(o, OUT, LANES, forLoop(n, BATCH, 1, [
    ...[0, 1, 2, 3].flatMap((k) => [...at(B, o), ...v128load(16 * k), ...set(acc + k)]),
    ...get(X), ...get(n), ...get(IN), ...mul, ...i32(2), ...shl, ...add, ...set(xr),
    ...at(W, o), ...set(wp),
    ...forLoop(i, IN, 1, [
      ...at(xr, i), ...f32load, ...splat, ...set(acc + 4),
      ...[0, 1, 2, 3].flatMap((k) => [...get(acc + k), ...get(acc + 4), ...get(wp), ...v128load(16 * k), ...fmul, ...fadd, ...set(acc + k)]),
      ...get(wp), ...get(stride), ...add, ...set(wp),
    ]),
    ...[0, 1, 2, 3].flatMap((k) => [...get(Y), ...get(n), ...get(stride), ...mul, ...add, ...get(o), ...i32(2), ...shl, ...add, ...get(acc + k), ...v128store(16 * k)]),
  ])),
];
const code = [...vec([[...uleb(6), I32], [...uleb(5), V128]]), ...body, ...end];
const BYTES = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  ...section(1, vec([[0x60, ...vec(Array(7).fill([I32])), 0]])),
  ...section(2, vec([[...str('env'), ...str('memory'), 0x02, 0x00, 1]])),
  ...section(3, vec([[0]])),
  ...section(7, vec([[...str('dense'), 0x00, 0]])),
  ...section(10, vec([[...uleb(code.length), ...code]])),
]);

export const simdSupported = () => typeof WebAssembly === 'object' && WebAssembly.validate(BYTES);

const pad = (v) => Math.ceil(v / LANES) * LANES;
// the layers (mlp.js Layer) on WebAssembly SIMD for batches of up to `most`
export function simdMlp(layers, most = 1) {
  const shapes = layers.map((l) => ({ ...dequantized(l), rows: pad(l.outputs), cols: l.inputs })), floats = (k) => 4 * k;
  let size = 0; const take = (count) => { const p = size; size += floats(count); return p; };
  const placed = shapes.map((s) => ({ ...s, w: take(s.cols * s.rows), b: take(s.rows) }));
  const widest = pad(Math.max(...placed.map((s) => s.rows), placed[0].cols)), xs = [take(widest * most), take(widest * most)];
  const memory = new WebAssembly.Memory({ initial: Math.ceil(size / 65536) + 1 }), heap = new Float32Array(memory.buffer);
  const { dense } = new WebAssembly.Instance(new WebAssembly.Module(BYTES), { env: { memory } }).exports;
  for (const s of placed) {
    for (let o = 0; o < s.outputs; o++) {
      for (let i = 0; i < s.cols; i++) heap[s.w / 4 + i * s.rows + o] = s.weights[o * s.cols + i];
      heap[s.b / 4 + o] = s.bias[o];
    }
  }
  function run(input, output, batch = 1) {
    heap.set(input.subarray(0, batch * placed[0].cols), xs[0] / 4);
    placed.forEach((s, k) => {
      const from = xs[k % 2], to = xs[(k + 1) % 2];
      dense(s.w, s.b, from, to, s.cols, s.rows, batch);
      const last = k === placed.length - 1, next = placed[k + 1];
      for (let r = 0; r < batch; r++) for (let o = 0; o < s.outputs; o++) {
        const v = heap[to / 4 + r * s.rows + o], a = s.activation === 'elu' && v < 0 ? Math.exp(v) - 1 : v;
        if (last) output[r * s.outputs + o] = a; else heap[to / 4 + r * next.cols + o] = a;
      }
    });
    return output;
  }
  return { inputs: placed[0].cols, outputs: placed.at(-1).outputs, run };
}
