// WGSL sources for the ViT engine. Activations are f32; "f16" weights are packed pairs in u32.

export const MAX_GROUPS = 65535;
const ROWS = 4;
export const TILE_M = 16 * ROWS;
export const TILE_N = 64;

const flatIndex = `let i = g.x + g.y * n.x * 256u;`;

const unpackF16 = (name) => `fn load_${name}(i: u32) -> f32 { return unpack2x16float(${name}[i >> 1u])[i & 1u]; }`;
const loadF32 = (name) => `fn load_${name}(i: u32) -> f32 { return ${name}[i]; }`;
const storage = (binding, name, dtype) =>
  `@group(0) @binding(${binding}) var<storage, read> ${name}: array<${dtype === 'f16' ? 'u32' : 'f32'}>;\n` +
  (dtype === 'f16' ? unpackF16(name) : loadF32(name));

// One thread per element of a 4D iteration space; each operand has its own strides and offset.
export function elementwise(expr, arity) {
  const inputs = Array.from({ length: arity }, (_, k) => storage(k + 2, `in${k}`, 'f32')).join('\n');
  const loads = Array.from({ length: arity }, (_, k) => `let x${k} = load_in${k}(p.offs[${k + 1}] + dot(c, p.inStride[${k}]));`).join('\n  ');
  return `
struct P { shape: vec4u, outStride: vec4u, inStride: array<vec4u, 3>, offs: vec4u, total: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
${inputs}
fn gelu(x: f32) -> f32 { return 0.5 * x * (1.0 + tanh(clamp(0.7978845608 * (x + 0.044715 * x * x * x), -15.0, 15.0))); }
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  ${flatIndex}
  if (i >= p.total) { return; }
  let s = p.shape;
  let c = vec4u(i / (s.y * s.z * s.w), (i / (s.z * s.w)) % s.y, (i / s.w) % s.z, i % s.w);
  ${loads}
  out[p.offs[0] + dot(c, p.outStride)] = ${expr};
}`;
}

const workgroupReduce = (name, op) => `
fn ${name}(t: u32, v: f32) -> f32 {
  scratch[t] = v;
  workgroupBarrier();
  for (var w = 128u; w > 0u; w >>= 1u) {
    if (t < w) { scratch[t] = ${op}(scratch[t], scratch[t + w]); }
    workgroupBarrier();
  }
  let total = scratch[0];
  workgroupBarrier();
  return total;
}`;

// One workgroup per row of the last axis.
const rowKernel = (body) => `
struct P { rows: u32, cols: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> x: array<f32>;
var<workgroup> scratch: array<f32, 256>;
fn add(a: f32, b: f32) -> f32 { return a + b; }
${workgroupReduce('rowSum', 'add')}
${workgroupReduce('rowMax', 'max')}
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) n: vec3u, @builtin(local_invocation_index) t: u32) {
  let row = wg.x + wg.y * n.x;
  if (row >= p.rows) { return; }
  let base = row * p.cols;
  ${body}
}`;

export const mean = rowKernel(`var sum = 0.0;
  for (var j = t; j < p.cols; j += 256u) { sum += x[base + j]; }
  let total = rowSum(t, sum);
  if (t == 0u) { out[row] = total / f32(p.cols); }`);

export const softmax = rowKernel(`var peak = -3.4e38;
  for (var j = t; j < p.cols; j += 256u) { peak = max(peak, x[base + j]); }
  peak = rowMax(t, peak);
  var sum = 0.0;
  for (var j = t; j < p.cols; j += 256u) {
    let e = exp(x[base + j] - peak);
    out[base + j] = e;
    sum += e;
  }
  let scale = 1.0 / rowSum(t, sum);
  for (var j = t; j < p.cols; j += 256u) { out[base + j] *= scale; }`);

export const GELU = 4;
const activation = `fn activate(v: f32, act: u32) -> f32 {
  if (act == 1u) { return max(v, 0.0); }
  if (act == 3u) { return clamp(v, 0.0, 6.0); }
  if (act == ${GELU}u) { return 0.5 * v * (1.0 + tanh(clamp(0.7978845608 * (v + 0.044715 * v * v * v), -15.0, 15.0))); }
  return v;
}`;

const vectorLoad = {
  f32: (name) => `@group(0) @binding(BINDING) var<storage, read> ${name}: array<vec4f>;
fn load4_${name}(i: u32) -> vec4f { return ${name}[i / 4u]; }`,
  f16: (name) => `@group(0) @binding(BINDING) var<storage, read> ${name}: array<vec2u>;
fn load4_${name}(i: u32) -> vec4f { let w = ${name}[i / 4u]; return vec4f(unpack2x16float(w.x), unpack2x16float(w.y)); }`,
};

// Fills a 16 (k) x size tile: 4 k-contiguous values per load, or scalars with k or the row index fastest.
const tileLoader = (name, size, layout, rows, rowStride, kStride) => {
  const tile = (k, r) => `${name}Tile[(${k}) * ${size / 4}u + (${r}) / 4u][(${r}) % 4u]`;
  if (layout === 'vec4') return `
  for (var l = 0u; l < ${size / 64}u; l++) {
    let r = li / 4u + l * 64u;
    let kq = (li % 4u) * 4u;
    var v = vec4f(0.0);
    if (${rows}0 + r < p.${rows} && k0 + kq < p.K) { v = load4_${name}(${name}Base + (${rows}0 + r) * p.${rowStride} + k0 + kq); }
    for (var j = 0u; j < 4u; j++) { ${tile('kq + j', 'r')} = v[j]; }
  }`;
  const [r, k] = layout === 'rowFast' ? ['e % ' + size + 'u', 'e / ' + size + 'u'] : ['e / 16u', 'e % 16u'];
  return `
  for (var l = 0u; l < ${size / 16}u; l++) {
    let e = li + l * 256u;
    let r = ${r};
    let k = ${k};
    let ok = ${rows}0 + r < p.${rows} && k0 + k < p.K;
    ${tile('k', 'r')} = select(0.0, load_${name}(${name}Base + (${rows}0 + r) * p.${rowStride} + (k0 + k) * p.${kStride}), ok);
  }`;
};

// C[b,m,n] = sum_k A[b,m,k] B[b,k,n] (+ bias[n]) over strided A and B; each thread computes ROWS x 4.
export function matmul(bType, hasBias, aLayout, bLayout) {
  const operand = (binding, name, dtype, layout) =>
    (layout === 'vec4' ? vectorLoad[dtype](name) : storage(binding, name, dtype)).replace('BINDING', binding);
  const quads = ROWS / 4;
  return `
struct P { M: u32, N: u32, K: u32, act: u32, aB: u32, aM: u32, aK: u32, pad0: u32, bB: u32, bK: u32, bN: u32, pad1: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
${operand(2, 'a', 'f32', aLayout)}
${operand(3, 'b', bType, bLayout)}
${hasBias ? storage(4, 'bias', 'f32') : 'fn load_bias(i: u32) -> f32 { return 0.0; }'}
${activation}
var<workgroup> aTile: array<vec4f, ${TILE_M * 4}>;
var<workgroup> bTile: array<vec4f, ${TILE_N * 4}>;
@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) lid: vec3u, @builtin(local_invocation_index) li: u32) {
  let M0 = wg.y * ${TILE_M}u;
  let N0 = wg.x * ${TILE_N}u;
  let aBase = wg.z * p.aB;
  let bBase = wg.z * p.bB;
  var acc: array<vec4f, ${ROWS}>;
  for (var k0 = 0u; k0 < p.K; k0 += 16u) {
    ${tileLoader('a', TILE_M, aLayout, 'M', 'aM', 'aK')}
    ${tileLoader('b', TILE_N, bLayout, 'N', 'bN', 'bK')}
    workgroupBarrier();
    for (var kk = 0u; kk < 16u; kk++) {
      let bv = bTile[kk * ${TILE_N / 4}u + lid.x];
      for (var q = 0u; q < ${quads}u; q++) {
        let av = aTile[kk * ${TILE_M / 4}u + lid.y * ${quads}u + q];
        for (var c = 0u; c < 4u; c++) { acc[q * 4u + c] += av[c] * bv; }
      }
    }
    workgroupBarrier();
  }
  for (var i = 0u; i < ${ROWS}u; i++) {
    let m = M0 + lid.y * ${ROWS}u + i;
    for (var j = 0u; j < 4u; j++) {
      let n = N0 + lid.x * 4u + j;
      if (m < p.M && n < p.N) { out[(wg.z * p.M + m) * p.N + n] = activate(acc[i][j] + load_bias(n), p.act); }
    }
  }
}`;
}

// Packed uint8 RGB to f32.
export const castU8 = `
@group(0) @binding(0) var<uniform> total: u32;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> x: array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  ${flatIndex}
  if (i < total) { out[i] = f32((x[i >> 2u] >> (8u * (i & 3u))) & 255u); }
}`;

const convHeader = (wType) => `
struct G { H: u32, W: u32, C: u32, OH: u32, OW: u32, KH: u32, KW: u32, total: u32,
  strideH: u32, strideW: u32, dilH: u32, dilW: u32, padTop: u32, padLeft: u32, act: u32, pad0: u32 }
@group(0) @binding(0) var<uniform> p: G;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> x: array<f32>;
${wType ? storage(3, 'w', wType) + '\n' + storage(4, 'bias', 'f32') : ''}
${activation}
fn inputAt(oy: u32, ox: u32, ky: u32, kx: u32, c: u32) -> f32 {
  let iy = i32(oy * p.strideH + ky * p.dilH) - i32(p.padTop);
  let ix = i32(ox * p.strideW + kx * p.dilW) - i32(p.padLeft);
  if (iy < 0 || ix < 0 || iy >= i32(p.H) || ix >= i32(p.W)) { return 0.0; }
  return x[(u32(iy) * p.W + u32(ix)) * p.C + c];
}`;

const convMain = (body) => `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  ${flatIndex}
  if (i >= p.total) { return; }
  ${body}
}`;

// Patches as rows of (ky, kx, c), zero padded, for a conv done as matmul.
export const im2col = convHeader(null) + convMain(`
  let cols = p.KH * p.KW * p.C;
  let col = i % cols;
  let pixel = i / cols;
  out[i] = inputAt(pixel / p.OW, pixel % p.OW, col / (p.KW * p.C), (col / p.C) % p.KW, col % p.C);`);

export const depthwise = (wType) => convHeader(wType) + convMain(`
  let c = i % p.C;
  let pixel = i / p.C;
  var acc = load_bias(c);
  for (var ky = 0u; ky < p.KH; ky++) {
    for (var kx = 0u; kx < p.KW; kx++) {
      acc += inputAt(pixel / p.OW, pixel % p.OW, ky, kx, c) * load_w((ky * p.KW + kx) * p.C + c);
    }
  }
  out[i] = activate(acc, p.act);`);

// Register-tiled C = A B^T (+ bias) for k-contiguous A and B, fully unrolled: each thread owns a (TM/16) x (TN/16) block.
// The next k tile is prefetched into registers while the current one is multiplied.
export function matmulTiled(bType, hasBias, TM, TN, hasResidual = false) {
  const RM = TM / 64, RN = TN / 64, range = (n) => [...Array(n).keys()];
  const loads = (name, size) => range(size / 64);
  const fetch = (name, size, rows) => loads(name, size).map((l) => `
    { let r = (li + ${l * 256}u) / 4u; pf_${name}${l} = vec4f(0.0);
      if (${rows}0 + r < p.${rows}) { pf_${name}${l} = load4_${name}(${name}Base + (${rows}0 + r) * p.${name}${rows} + k0 + kq); } }`).join('');
  const store = (name, size) => loads(name, size).map((l) => `
    { let r = (li + ${l * 256}u) / 4u; let at = kq * ${size / 4}u + r / 4u; let c = r % 4u;
      ${range(4).map((j) => `${name}T[at + ${j * size / 4}u][c] = pf_${name}${l}[${j}];`).join(' ')} }`).join('');
  const acc = (i, c, j) => `acc${i}_${c}_${j}`;
  const step = (kk) => `{
      ${range(RM).map((i) => `let av${i} = aT[${kk * TM / 4}u + lid.y + ${16 * i}u];`).join(' ')}
      ${range(RN).map((j) => `let bv${j} = bT[${kk * TN / 4}u + lid.x + ${16 * j}u];`).join(' ')}
      ${range(RM).flatMap((i) => range(4).flatMap((c) => range(RN).map((j) => `${acc(i, c, j)} = fma(vec4f(av${i}[${c}]), bv${j}, ${acc(i, c, j)});`))).join(' ')} }`;
  const write = range(RM).flatMap((i) => range(4).flatMap((c) => range(RN).map((j) => `
  { let m = M0 + (lid.y + ${16 * i}u) * 4u + ${c}u; let n = N0 + (lid.x + ${16 * j}u) * 4u;
    if (m < p.M && n < p.N) { out[((wg.z * p.M + m) * p.N + n) / 4u] = activate4(${acc(i, c, j)}${hasBias ? ' + bias[n / 4u]' : ''}, p.act)${hasResidual ? ' + residual[((wg.z * p.M + m) * p.N + n) / 4u]' : ''}; } }`))).join('');
  return `
struct P { M: u32, N: u32, K: u32, act: u32, aB: u32, aM: u32, aK: u32, pad0: u32, bB: u32, bK: u32, bN: u32, pad1: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<vec4f>;
${vectorLoad.f32('a').replace('BINDING', 2)}
${vectorLoad[bType]('b').replace('BINDING', 3)}
${hasBias ? `@group(0) @binding(4) var<storage, read> bias: array<vec4f>;` : ''}
${hasResidual ? `@group(0) @binding(${hasBias ? 5 : 4}) var<storage, read> residual: array<vec4f>;` : ''}
${activation}
fn activate4(v: vec4f, act: u32) -> vec4f {
  if (act == 0u) { return v; }
  return vec4f(activate(v.x, act), activate(v.y, act), activate(v.z, act), activate(v.w, act));
}
var<workgroup> aT: array<vec4f, ${TM * 4}>;
var<workgroup> bT: array<vec4f, ${TN * 4}>;
@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) lid: vec3u, @builtin(local_invocation_index) li: u32) {
  let M0 = wg.y * ${TM}u;
  let N0 = wg.x * ${TN}u;
  let aBase = wg.z * p.aB;
  let bBase = wg.z * p.bB;
  let kq = (li % 4u) * 4u;
  ${range(RM).flatMap((i) => range(4).flatMap((c) => range(RN).map((j) => `var ${acc(i, c, j)} = vec4f(0.0);`))).join(' ')}
  ${loads('a', TM).map((l) => `var pf_a${l}: vec4f;`).join(' ')} ${loads('b', TN).map((l) => `var pf_b${l}: vec4f;`).join(' ')}
  var k0 = 0u;
  ${fetch('a', TM, 'M')}${fetch('b', TN, 'N')}
  for (; k0 < p.K; ) {
    ${store('a', TM)}${store('b', TN)}
    workgroupBarrier();
    k0 += 16u;
    if (k0 < p.K) { ${fetch('a', TM, 'M')}${fetch('b', TN, 'N')} }
    ${range(16).map(step).join('')}
    workgroupBarrier();
  }
  ${write}
}`;
}

// Fused softmax(Q K^T) V per head with online softmax; Q, K, V and out are token-major [T, heads * 64].
export const ATTENTION_ROWS = 64;
const KEYS = 32;
export const attention = `
struct P { Tq: u32, Tk: u32, qStride: u32, kvStride: u32, outStride: u32, pad0: u32, pad1: u32, pad2: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<vec4f>;
@group(0) @binding(2) var<storage, read> q: array<vec4f>;
@group(0) @binding(3) var<storage, read> k: array<vec4f>;
@group(0) @binding(4) var<storage, read> v: array<vec4f>;
var<workgroup> kT: array<vec4f, ${KEYS * 16}>;
var<workgroup> vT: array<vec4f, ${KEYS * 16}>;
@compute @workgroup_size(${ATTENTION_ROWS})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) t: u32) {
  let head = wg.y * 16u;
  let row = wg.x * ${ATTENTION_ROWS}u + t;
  let valid = row < p.Tq;
  var query: array<vec4f, 16>;
  var acc: array<vec4f, 16>;
  for (var c = 0u; c < 16u; c++) { query[c] = select(vec4f(0.0), q[min(row, p.Tq - 1u) * p.qStride / 4u + head + c], valid); }
  var peak = -3.4e38;
  var total = 0.0;
  for (var j0 = 0u; j0 < p.Tk; j0 += ${KEYS}u) {
    for (var e = t; e < ${KEYS * 16}u; e += ${ATTENTION_ROWS}u) {
      let key = min(j0 + e / 16u, p.Tk - 1u);
      let at = key * p.kvStride / 4u + head + e % 16u;
      kT[e] = k[at];
      vT[e] = v[at];
    }
    workgroupBarrier();
    var score: array<f32, ${KEYS}>;
    var blockPeak = peak;
    for (var r = 0u; r < ${KEYS}u; r++) {
      var d = vec4f(0.0);
      for (var c = 0u; c < 16u; c++) { d = fma(query[c], kT[r * 16u + c], d); }
      score[r] = select(-3.4e38, d.x + d.y + d.z + d.w, j0 + r < p.Tk);
      blockPeak = max(blockPeak, score[r]);
    }
    let rescale = exp(peak - blockPeak);
    total *= rescale;
    for (var c = 0u; c < 16u; c++) { acc[c] *= rescale; }
    for (var r = 0u; r < ${KEYS}u; r++) {
      let w = exp(score[r] - blockPeak);
      total += w;
      for (var c = 0u; c < 16u; c++) { acc[c] = fma(vec4f(w), vT[r * 16u + c], acc[c]); }
    }
    peak = blockPeak;
    workgroupBarrier();
  }
  if (valid) {
    for (var c = 0u; c < 16u; c++) { out[row * p.outStride / 4u + head + c] = acc[c] / total; }
  }
}`;


// out = (x - mean) * rsqrt(var + eps) * gamma + beta over each row.
export const layerNorm = `
struct P { rows: u32, cols: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> x: array<f32>;
@group(0) @binding(3) var<storage, read> gamma: array<f32>;
@group(0) @binding(4) var<storage, read> beta: array<f32>;
@group(0) @binding(5) var<storage, read> eps: array<f32>;
var<workgroup> scratch: array<f32, 256>;
fn add(a: f32, b: f32) -> f32 { return a + b; }
${workgroupReduce('rowSum', 'add')}
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) n: vec3u, @builtin(local_invocation_index) t: u32) {
  let row = wg.x + wg.y * n.x;
  if (row >= p.rows) { return; }
  let base = row * p.cols;
  var s = 0.0;
  var s2 = 0.0;
  for (var j = t; j < p.cols; j += 256u) { let v = x[base + j]; s += v; s2 += v * v; }
  let mean = rowSum(t, s) / f32(p.cols);
  let scale = inverseSqrt(rowSum(t, s2) / f32(p.cols) - mean * mean + eps[0]);
  for (var j = t; j < p.cols; j += 256u) { out[base + j] = (x[base + j] - mean) * scale * gamma[j] + beta[j]; }
}`;

// Tiled flash attention: 64 queries x 32 keys per step on 16x16 threads. Thread (x, y) scores rows 4y..4y+3
// against keys x and x+16, and accumulates output dims 4x..4x+3. Rows reduce over the 16 x lanes by shuffle.
const rows4 = (f) => [0, 1, 2, 3].map(f).join('\n    ');
export const flashAttention = `
enable subgroups;
struct P { Tq: u32, Tk: u32, qStride: u32, kvStride: u32, outStride: u32, pad0: u32, pad1: u32, pad2: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<vec4f>;
@group(0) @binding(2) var<storage, read> q: array<vec4f>;
@group(0) @binding(3) var<storage, read> k: array<vec4f>;
@group(0) @binding(4) var<storage, read> v: array<vec4f>;
var<workgroup> qT: array<vec4f, 1024>;
var<workgroup> kT: array<vec4f, 512>;
var<workgroup> vT: array<vec4f, 512>;
fn rowMax(v: f32) -> f32 {
  var m = max(v, subgroupShuffleXor(v, 1u));
  m = max(m, subgroupShuffleXor(m, 2u));
  m = max(m, subgroupShuffleXor(m, 4u));
  return max(m, subgroupShuffleXor(m, 8u));
}
fn rowSum(v: f32) -> f32 {
  var s = v + subgroupShuffleXor(v, 1u);
  s += subgroupShuffleXor(s, 2u);
  s += subgroupShuffleXor(s, 4u);
  return s + subgroupShuffleXor(s, 8u);
}
// 1D so that subgroup lanes follow li (2D workgroups swizzle lanes on some GPUs).
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32, @builtin(subgroup_invocation_id) lane: u32) {
  let lid = vec2u(li % 16u, li / 16u);
  let head = wg.y * 16u;
  let q0 = wg.x * 64u;
  for (var e = li; e < 1024u; e += 256u) {
    let r = q0 + e / 16u;
    qT[e] = select(vec4f(0.0), q[min(r, p.Tq - 1u) * p.qStride / 4u + head + e % 16u], r < p.Tq);
  }
  let first = lane - lid.x;
  ${rows4((r) => `var o${r} = vec4f(0.0); var m${r} = -3.4e38; var l${r} = 0.0; var a${r} = 0.0; var b${r} = 0.0;`)}
  for (var j0 = 0u; j0 < p.Tk; j0 += 32u) {
    for (var e = li; e < 512u; e += 256u) {
      let key = e / 16u;
      let at = min(j0 + key, p.Tk - 1u) * p.kvStride / 4u + head + e % 16u;
      kT[key * 16u + ((e % 16u) ^ (key % 16u))] = k[at];
      vT[e] = v[at];
    }
    workgroupBarrier();
    ${rows4((r) => `a${r} = 0.0; b${r} = 0.0;`)}
    for (var d = 0u; d < 16u; d++) {
      let ka = kT[lid.x * 16u + (d ^ lid.x)];
      let kb = kT[(lid.x + 16u) * 16u + (d ^ lid.x)];
      ${rows4((r) => `{ let qv = qT[(lid.y * 4u + ${r}u) * 16u + d]; a${r} += dot(qv, ka); b${r} += dot(qv, kb); }`)}
    }
    let validA = j0 + lid.x < p.Tk;
    let validB = j0 + lid.x + 16u < p.Tk;
    ${rows4((r) => `{
      a${r} = select(-3.4e38, a${r}, validA); b${r} = select(-3.4e38, b${r}, validB);
      let peak = max(m${r}, rowMax(max(a${r}, b${r})));
      let rescale = exp(m${r} - peak);
      a${r} = exp(a${r} - peak); b${r} = exp(b${r} - peak);
      l${r} = l${r} * rescale + rowSum(a${r} + b${r});
      o${r} *= rescale; m${r} = peak; }`)}
    for (var kk = 0u; kk < 16u; kk++) {
      let va = vT[kk * 16u + lid.x];
      let vb = vT[(kk + 16u) * 16u + lid.x];
      ${rows4((r) => `o${r} = fma(vec4f(subgroupShuffle(a${r}, first + kk)), va, fma(vec4f(subgroupShuffle(b${r}, first + kk)), vb, o${r}));`)}
    }
    workgroupBarrier();
  }
  ${rows4((r) => `{ let row = q0 + lid.y * 4u + ${r}u; if (row < p.Tq) { out[row * p.outStride / 4u + head + lid.x] = o${r} / l${r}; } }`)}
}`;

// Native only (wgpu/naga on Vulkan): C = A B^T (+ bias, activation, residual) on tensor cores, f16 inputs, f32 accumulation.
// A TM x TN tile per workgroup of WM x WN subgroups, each owning a (TM/WM) x (TN/WN) block of 16x16 matrices.
// K advances KS at a time; the next step is fetched into registers while the current one multiplies.
// Results are stored straight to `out` (callers leave TM rows of slack), then the epilogue rewrites them in place.
// p.pad0 carries the staging stride KS + 8: naga needs a runtime cooperative stride.
// With acc 'f16' the fragments accumulate in f16 (double tensor rate) and results stage through shared memory.
export function matmulCoop(bType, hasBias, hasResidual, { TM, TN, KS, WM, WN }, acc = 'f32') {
  const range = (n) => [...Array(n).keys()], threads = 32 * WM * WN, S = KS + 8, RM = TM / WM / 16, RN = TN / WN / 16;
  const tiles = range(RM).flatMap((i) => range(RN).map((j) => [i, j])), perRow = KS / 4;
  const count = (rows) => (rows * perRow) / threads;
  const loads = (name, rows, limit, origin, base, stride) => range(count(rows)).map((l) => `
    { let e = li + ${l * threads}u; let r = e / ${perRow}u;
      r${name}${l} = vec4<f16>(0.0); if (${origin} + r < p.${limit}) { r${name}${l} = vec4<f16>(${name}[(${base} + (${origin} + r) * p.${stride} + k0 + (e % ${perRow}u) * 4u) / 4u]); } }`).join('');
  const stash = (name, rows) => range(count(rows)).map((l) => `
    { let e = li + ${l * threads}u; let at = (e / ${perRow}u) * ${S}u + (e % ${perRow}u) * 4u;
      ${name}S[at] = r${name}${l}.x; ${name}S[at + 1u] = r${name}${l}.y; ${name}S[at + 2u] = r${name}${l}.z; ${name}S[at + 3u] = r${name}${l}.w; }`).join('');
  const fetch = loads('a', TM, 'M', 'M0', 'aBase', 'aM') + loads('b', TN, 'N', 'N0', 'bBase', 'bN');
  const store = stash('a', TM) + stash('b', TN);
  return `
enable f16;
enable wgpu_cooperative_matrix;
struct P { M: u32, N: u32, K: u32, act: u32, aB: u32, aM: u32, aK: u32, pad0: u32, bB: u32, bK: u32, bN: u32, pad1: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> a: array<vec4f>;
@group(0) @binding(3) var<storage, read> b: array<${bType === 'f16' ? 'vec4<f16>' : 'vec4f'}>;
${hasBias ? '@group(0) @binding(4) var<storage, read> bias: array<f32>;' : ''}
${hasResidual ? `@group(0) @binding(${hasBias ? 5 : 4}) var<storage, read> residual: array<f32>;` : ''}
${activation}
var<workgroup> aS: array<f16, ${TM * S}>;
var<workgroup> bS: array<f16, ${TN * S}>;
${acc === 'f16' ? `var<workgroup> cS: array<f16, ${TM * TN}>;` : ''}
@compute @workgroup_size(${threads})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
  let M0 = wg.y * ${TM}u;
  let N0 = wg.x * ${TN}u;
  let warp = li / 32u;
  let wr = (warp / ${WN}u) * ${TM / WM}u;
  let wc = (warp % ${WN}u) * ${TN / WN}u;
  let stride = p.pad0;
  let aBase = wg.z * p.aB;
  let bBase = wg.z * p.bB;
  ${range(count(TM)).map((l) => `var ra${l}: vec4<f16>;`).join(' ')} ${range(count(TN)).map((l) => `var rb${l}: vec4<f16>;`).join(' ')}
  ${tiles.map(([i, j]) => `var c${i}_${j} = coop_mat16x16<${acc}, C>();`).join('\n  ')}
  var k0 = 0u;
  ${fetch}
  ${store}
  workgroupBarrier();
  let steps = p.K / ${KS}u;
  for (var t = 0u; t < steps; t++) {
    k0 = (t + 1u) * ${KS}u;
    if (t + 1u < steps) { ${fetch} }
    for (var kk = 0u; kk < ${KS}u; kk += 16u) {
      ${range(RM).map((i) => `let oa${i} = (wr + ${16 * i}u) * ${S}u + kk;\n      let a${i} = coopLoadT<coop_mat16x16<f16, A>>(&aS[oa${i}], stride);`).join('\n      ')}
      ${range(RN).map((j) => `let ob${j} = (wc + ${16 * j}u) * ${S}u + kk;\n      let b${j} = coopLoad<coop_mat16x16<f16, B>>(&bS[ob${j}], stride);`).join('\n      ')}
      ${tiles.map(([i, j]) => `c${i}_${j} = coopMultiplyAdd(a${i}, b${j}, c${i}_${j});`).join('\n      ')}
    }
    workgroupBarrier();
    if (t + 1u < steps) { ${store} }
    workgroupBarrier();
  }
  ${acc === 'f16' ? `let cStride = p.pad1;
  ${tiles.map(([i, j]) => `let oc${i}_${j} = (wr + ${16 * i}u) * ${TN}u + wc + ${16 * j}u;\n  coopStoreT(c${i}_${j}, &cS[oc${i}_${j}], cStride);`).join('\n  ')}
  workgroupBarrier();` : `let outStride = p.N;
  ${tiles.map(([i, j]) => `let oc${i}_${j} = (wg.z * p.M + M0 + wr + ${16 * i}u) * p.N + N0 + wc + ${16 * j}u;\n  coopStoreT(c${i}_${j}, &out[oc${i}_${j}], outStride);`).join('\n  ')}
  storageBarrier();
  workgroupBarrier();`}
  for (var e = li; e < ${TM * TN}u; e += ${threads}u) {
    let m = M0 + e / ${TN}u;
    let n = N0 + e % ${TN}u;
    if (m < p.M && n < p.N) {
      let at = (wg.z * p.M + m) * p.N + n;
      out[at] = activate(${acc === 'f16' ? 'f32(cS[e])' : 'out[at]'}${hasBias ? ' + bias[n]' : ''}, p.act)${hasResidual ? ' + residual[at]' : ''};
    }
  }
}`;
}

// One sweep over the keys: stage 32 keys, write this subgroup's 16x32 scores to sS, then run `body`.
const scoreLoop = (_, body) => `for (var j0 = 0u; j0 < p.Tk; j0 += 32u) {
    loadKeys(j0, head, li);
    workgroupBarrier();
    for (var t = 0u; t < 2u; t++) {
      let ok = t * 16u * S;
      var s = coop_mat16x16<f32, C>();
      s = coopMultiplyAdd(q0m, coopLoad<coop_mat16x16<f16, B>>(&kS[ok], stride), s);
      s = coopMultiplyAdd(q1m, coopLoad<coop_mat16x16<f16, B>>(&kS[ok + 16u], stride), s);
      s = coopMultiplyAdd(q2m, coopLoad<coop_mat16x16<f16, B>>(&kS[ok + 32u], stride), s);
      s = coopMultiplyAdd(q3m, coopLoad<coop_mat16x16<f16, B>>(&kS[ok + 48u], stride), s);
      let os = sBase + t * 16u;
      coopStoreT(s, &sS[os], sStride);
    }
    subgroupBarrier();${body}
    workgroupBarrier();
  }`;

export const attentionCoop = `
enable f16;
enable wgpu_cooperative_matrix;
struct P { Tq: u32, Tk: u32, qStride: u32, kvStride: u32, outStride: u32, pad0: u32, pad1: u32, pad2: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> out: array<f32>;
@group(0) @binding(2) var<storage, read> q: array<vec4f>;
@group(0) @binding(3) var<storage, read> k: array<vec4f>;
@group(0) @binding(4) var<storage, read> v: array<vec4f>;
const S = 72u;
var<workgroup> qS: array<f16, ${64 * 72}>;
var<workgroup> kS: array<f16, ${32 * 72}>;
var<workgroup> vS: array<f16, ${32 * 72}>;
var<workgroup> sS: array<f32, ${4 * 16 * 32}>;
var<workgroup> pS: array<f16, ${4 * 16 * 32}>;
fn put(at: u32, x: vec4f, which: u32) {
  let h = vec4<f16>(x);
  if (which == 0u) { qS[at] = h.x; qS[at + 1u] = h.y; qS[at + 2u] = h.z; qS[at + 3u] = h.w; }
  else if (which == 1u) { kS[at] = h.x; kS[at + 1u] = h.y; kS[at + 2u] = h.z; kS[at + 3u] = h.w; }
  else { vS[at] = h.x; vS[at + 1u] = h.y; vS[at + 2u] = h.z; vS[at + 3u] = h.w; }
}
fn loadKeys(j0: u32, head: u32, li: u32) {
  for (var e = li; e < 512u; e += 128u) {
    let key = e / 16u;
    let c = (e % 16u) * 4u;
    var kv = vec4f(0.0);
    var vv = vec4f(0.0);
    if (j0 + key < p.Tk) {
      let at = ((j0 + key) * p.kvStride + head + c) / 4u;
      kv = k[at];
      vv = v[at];
    }
    put(key * S + c, kv, 1u);
    put(key * S + c, vv, 2u);
  }
}
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32, @builtin(subgroup_invocation_id) lane: u32) {
  let head = wg.y * 64u;
  let q0 = wg.x * 64u;
  let warp = li / 32u;
  let stride = p.pad0;
  let sStride = p.pad1;
  for (var e = li; e < 1024u; e += 128u) {
    let r = e / 16u;
    let c = (e % 16u) * 4u;
    var x = vec4f(0.0);
    if (q0 + r < p.Tq) { x = q[((q0 + r) * p.qStride + head + c) / 4u]; }
    put(r * S + c, x, 0u);
  }
  workgroupBarrier();
  let oq = warp * 16u * S;
  let q0m = coopLoadT<coop_mat16x16<f16, A>>(&qS[oq], stride);
  let q1m = coopLoadT<coop_mat16x16<f16, A>>(&qS[oq + 16u], stride);
  let q2m = coopLoadT<coop_mat16x16<f16, A>>(&qS[oq + 32u], stride);
  let q3m = coopLoadT<coop_mat16x16<f16, A>>(&qS[oq + 48u], stride);
  let row = lane / 2u;
  let half = (lane % 2u) * 16u;
  let sBase = warp * 512u;
  var peak = -3.4e38;
  var total = 0.0;
  var o0 = coop_mat16x16<f32, C>();
  var o1 = coop_mat16x16<f32, C>();
  var o2 = coop_mat16x16<f32, C>();
  var o3 = coop_mat16x16<f32, C>();
  ${scoreLoop('', `
      var m = peak;
      for (var c = 0u; c < 16u; c++) { m = max(m, select(-3.4e38, sS[sBase + row * 32u + half + c], j0 + half + c < p.Tk)); }
      var sum = 0.0;
      for (var c = 0u; c < 16u; c++) { sum += select(0.0, exp(sS[sBase + row * 32u + half + c] - m), j0 + half + c < p.Tk); }
      total = total * exp(peak - m) + sum;
      peak = m;`)}
  let otherPeak = subgroupShuffleXor(peak, 1u);
  let otherTotal = subgroupShuffleXor(total, 1u);
  let merged = max(peak, otherPeak);
  let scale = 1.0 / (total * exp(peak - merged) + otherTotal * exp(otherPeak - merged));
  ${scoreLoop('', `
      for (var c = 0u; c < 16u; c++) {
        let at = sBase + row * 32u + half + c;
        pS[at] = f16(select(0.0, exp(sS[at] - merged) * scale, j0 + half + c < p.Tk));
      }
      subgroupBarrier();
      let p0 = coopLoadT<coop_mat16x16<f16, A>>(&pS[sBase], sStride);
      let p1 = coopLoadT<coop_mat16x16<f16, A>>(&pS[sBase + 16u], sStride);
      let ov = 16u * S;
      ${[0, 1, 2, 3].map((d) => `o${d} = coopMultiplyAdd(p0, coopLoadT<coop_mat16x16<f16, B>>(&vS[${16 * d}u], stride), o${d});
      o${d} = coopMultiplyAdd(p1, coopLoadT<coop_mat16x16<f16, B>>(&vS[ov + ${16 * d}u], stride), o${d});`).join('\n      ')}`)}
  let oStride = p.pad2;
  for (var t = 0u; t < 4u; t++) {
    if (t == 0u) { coopStoreT(o0, &sS[sBase], oStride); }
    if (t == 1u) { coopStoreT(o1, &sS[sBase], oStride); }
    if (t == 2u) { coopStoreT(o2, &sS[sBase], oStride); }
    if (t == 3u) { coopStoreT(o3, &sS[sBase], oStride); }
    subgroupBarrier();
    for (var e = lane; e < 256u; e += 32u) {
      let r = q0 + warp * 16u + e / 16u;
      if (r < p.Tq) { out[r * p.outStride + head + t * 16u + e % 16u] = sS[sBase + e]; }
    }
    subgroupBarrier();
  }
}`;
