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

