// GNM's ViT models (GLR, GMR), exported from TFLite, run on WebGPU op by op in one command buffer. Ported from
// local_GNM_facial_capture's web/vit/engine.js, its browser path only (tiled matmuls, subgroup flash attention).
import * as K from './kernels.js';

const UNIFORM_SLOT = 256;
const STAGE_BYTES = 4 << 20;
const THROTTLE_BYTES = 64 << 20;
const ALIASES = new Set(['RESHAPE']);

const UNARY = {
  RSQRT: 'inverseSqrt(x0)', GELU: 'gelu(x0)', ABS: 'abs(x0)', SIGN: 'sign(x0)', EXP: 'exp(x0)', COPY: 'x0',
};
const BINARY = {
  ADD: 'x0 + x1', SUB: 'x0 - x1', MUL: 'x0 * x1', DIV: 'x0 / x1', MINIMUM: 'min(x0, x1)',
  MAXIMUM: 'max(x0, x1)', LESS_EQUAL: 'select(0.0, 1.0, x0 <= x1)',
};
const SELECT = 'select(x2, x1, x0 != 0.0)';
const RELU = 1;
const VALID = 1;

// Keeps only the graph outputs at the given positions and the ops that feed them.
function prune(graph, keep) {
  const outputs = keep.map((k) => graph.outputs[k]), producer = {}, needed = new Set();
  graph.ops.forEach((op, k) => op.out.forEach((id) => { producer[id] = k; }));
  const visit = (id) => {
    const k = producer[id];
    if (k === undefined || needed.has(k)) return;
    needed.add(k);
    graph.ops[k].in.forEach(visit);
  };
  outputs.forEach(visit);
  return { ...graph, outputs, ops: graph.ops.filter((_, k) => needed.has(k)) };
}

// A contiguous SLICE as a byte range of its input.
function sliceView(tensors, op) {
  const shape = tensors[op.in[0]].shape, begin = tensors[op.in[1]].values;
  const size = tensors[op.in[2]].values.map((n, d) => (n < 0 ? shape[d] - begin[d] : n));
  const first = size.findIndex((n, d) => n !== shape[d]);
  if (first >= 0 && (size.slice(0, first).some((n) => n !== 1) || size.slice(first + 1).some((n, d) => n !== shape[first + 1 + d]))) {
    throw new Error('non-contiguous SLICE');
  }
  const strides = shape.map((_, d) => product(shape.slice(d + 1)));
  return { offset: 4 * begin.reduce((sum, b, d) => sum + b * strides[d], 0), size: 4 * product(size) };
}

// A ViT model's graph and weights, opened by `open(file)` (a Response), each weights byte counted to `progress(got, total)`
// (`outputs`: only the graph outputs at those positions)
export async function loadVit(device, open, progress = () => {}, { outputs } = {}) {
  const full = await (await open('graph.json')).json(), graph = outputs ? prune(full, outputs) : full;
  const shards = await loadWeights(device, await open('weights.bin'), graph.shards, progress);
  const plan = buildPlan(device, graph, shards);
  return { size: graph.tensors[graph.inputs[0]].shape[1], run: (rgb) => plan.run(rgb), destroy: () => { plan.destroy(); shards.forEach((b) => b.destroy()); } };
}

// (streamed into the shards through a staging block, waiting on the GPU every THROTTLE_BYTES)
async function loadWeights(device, response, shardSizes, progress) {
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
  const shards = shardSizes.map((size) => device.createBuffer({ size, usage }));
  const starts = shardSizes.map((_, i) => shardSizes.slice(0, i).reduce((a, b) => a + b, 0));
  const total = starts.at(-1) + shardSizes.at(-1);
  const stage = new Uint8Array(STAGE_BYTES);
  let filled = 0, written = 0, sinceWait = 0;

  const flush = async () => {
    for (let done = 0; done < filled;) {
      const shard = starts.findLastIndex((start) => start <= written + done);
      const offset = written + done - starts[shard];
      const size = Math.min(filled - done, shardSizes[shard] - offset);
      device.queue.writeBuffer(shards[shard], offset, stage, done, size);
      done += size;
    }
    written += filled;
    sinceWait += filled;
    filled = 0;
    if (sinceWait >= THROTTLE_BYTES) { await device.queue.onSubmittedWorkDone(); sinceWait = 0; }
    progress(written, total);
  };

  const reader = response.body.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    for (let used = 0; used < r.value.length;) {
      const take = Math.min(STAGE_BYTES - filled, r.value.length - used);
      stage.set(r.value.subarray(used, used + take), filled);
      filled += take;
      used += take;
      if (filled === STAGE_BYTES) await flush();
    }
  }
  await flush();
  if (written !== total) throw new Error(`weights.bin: got ${written} of ${total} bytes`);
  return shards;
}

const product = (shape) => shape.reduce((a, b) => a * b, 1);
const pad4 = (shape) => [...Array(4 - shape.length).fill(1), ...shape];
const contiguous = (shape) => shape.map((_, d) => product(shape.slice(d + 1)));
const broadcastStrides = (shape, outShape) => {
  const padded = pad4(shape), strides = contiguous(padded);
  return padded.map((dim, d) => (dim === 1 && outShape[d] !== 1 ? 0 : strides[d]));
};
const groups1D = (count) => [Math.min(count, K.MAX_GROUPS), Math.ceil(count / K.MAX_GROUPS)];

class BufferPool {
  constructor(device) { this.device = device; this.free = []; this.all = []; }

  take(bytes) {
    const fit = this.free.filter((b) => b.size >= bytes).sort((a, b) => a.size - b.size)[0];
    if (fit) { this.free.splice(this.free.indexOf(fit), 1); return fit; }
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const buffer = this.device.createBuffer({ size: Math.ceil(bytes / 256) * 256, usage });
    this.all.push(buffer);
    return buffer;
  }

  give(buffer) { this.free.push(buffer); }
  own(buffer) { this.all.push(buffer); return buffer; }
  destroy() { this.all.forEach((b) => b.destroy()); }
}

const TILES = { narrow: [64, 128], wide: [128, 128] };

// Folds a FULLY_CONNECTED's sole GELU or residual ADD into its epilogue (only shapes the tiled kernel takes).
function fuseEpilogue(graph) {
  const tensors = graph.tensors, users = {}, made = {};
  graph.ops.forEach((op, i) => { op.in.forEach((id) => { (users[id] ??= []).push(op); }); op.out.forEach((id) => { made[id] = i; }); });
  const only = (id) => ((users[id] ?? []).length === 1 ? users[id][0] : null);
  const fused = new Map(), skip = new Set();
  for (const [index, fc] of graph.ops.entries()) {
    if (fc.op !== 'FULLY_CONNECTED' || fc.opt.fusedActivationFunction) continue;
    const [width, ...rest] = tensors[fc.in[1]].shape, rows = product(tensors[fc.in[0]].shape) / product(rest);
    const next = only(fc.out[0]);
    if (rows < 64 || width % 64 || !next) continue;
    const other = next.in.find((id) => id !== fc.out[0]);
    if (next.op === 'GELU' && next.opt.approximate) {
      fused.set(fc, { ...fc, out: next.out, opt: { ...fc.opt, fusedActivationFunction: K.GELU } });
    } else if (next.op === 'ADD' && !next.opt.fusedActivationFunction && other >= 0 && !tensors[other].dtype
      && String(tensors[other].shape) === String(tensors[fc.out[0]].shape) && (made[other] ?? -1) < index) {
      fused.set(fc, { ...fc, in: [fc.in[0], fc.in[1], fc.in[2] ?? -1, other], out: next.out });
    } else continue;
    skip.add(next);
  }
  return { ...graph, ops: graph.ops.flatMap((op) => (fused.has(op) ? [fused.get(op)] : skip.has(op) ? [] : [op])) };
}

// Replaces each decomposed layer norm (mean, mean of squares, rsqrt, scale, shift) with one LAYER_NORM op.
function fuseLayerNorm(graph) {
  const tensors = graph.tensors, producer = {}, users = {};
  graph.ops.forEach((op) => { op.out.forEach((id) => { producer[id] = op; }); op.in.forEach((id) => { (users[id] ??= []).push(op); }); });
  const by = (id, kind) => (producer[id]?.op === kind ? producer[id] : null);
  const only = (op, kind) => { const u = users[op?.out[0]] ?? []; return u.length === 1 && u[0].op === kind ? u[0] : null; };
  const isConst = (id) => !!tensors[id]?.dtype;
  const other = (op, id) => op.in.find((i) => i !== id);
  const fused = new Map(), skip = new Set();
  for (const rsqrt of graph.ops.filter((op) => op.op === 'RSQRT')) {
    const ve = by(rsqrt.in[0], 'RESHAPE'), plus = ve && by(ve.in[0], 'ADD'), variance = plus && by(plus.in.find((i) => !isConst(i)), 'SUB');
    const squareMean = variance && by(variance.in[0], 'MEAN'), meanSquare = variance && by(variance.in[1], 'MUL');
    const square = squareMean && by(squareMean.in[0], 'MUL'), mean = meanSquare && by(meanSquare.in[0], 'MEAN');
    const eps = plus?.in.find(isConst), x = mean?.in[0];
    if (!square || !mean || square.in[0] !== x || !isConst(eps)) continue;
    // Each gamma applied to the shared statistics is one layer norm: x_hat * (rsqrt * gamma) + beta.
    const norms = (users[rsqrt.out[0]] ?? []).map((scale) => {
      const scaled = scale.op === 'MUL' && only(scale, 'MUL'), shifted = scaled && only(scaled, 'ADD');
      const centered = scaled && by(other(scaled, scale.out[0]), 'SUB'), meanRow = centered && by(centered.in[1], 'RESHAPE');
      const [gamma, beta] = [other(scale, rsqrt.out[0]), shifted && other(shifted, scaled.out[0])];
      return shifted && centered.in[0] === x && meanRow && isConst(gamma) && isConst(beta) && { scale, scaled, shifted, centered, meanRow, gamma, beta };
    });
    if (!norms.length || !norms.every(Boolean)) continue;
    [ve, plus, variance, squareMean, meanSquare, square, mean, rsqrt].forEach((op) => skip.add(op));
    for (const n of norms) {
      [n.scale, n.scaled, n.centered, n.meanRow].forEach((op) => skip.add(op));
      fused.set(n.shifted, { op: 'LAYER_NORM', in: [x, n.gamma, n.beta, eps], out: n.shifted.out, opt: {} });
    }
  }
  return { ...graph, ops: graph.ops.flatMap((op) => (fused.has(op) ? [fused.get(op)] : skip.has(op) ? [] : [op])) };
}

// Replaces each BATCH_MATMUL > SOFTMAX > BATCH_MATMUL head-split chain with one ATTENTION op on token-major tensors.
function fuseAttention(graph) {
  const tensors = graph.tensors, producer = {}, users = {};
  graph.ops.forEach((op) => { op.out.forEach((id) => { producer[id] = op; }); op.in.forEach((id) => { (users[id] ??= []).push(op); }); });
  const through = (id, kind) => (producer[id]?.op === kind ? producer[id] : null);
  const sameValues = (id, values) => String(tensors[id]?.values) === String(values);
  // Follows RESHAPE > TRANSPOSE(perm) > RESHAPE back from a head-split operand to its token-major source.
  const source = (id, perm, skip) => {
    const reshape = through(id, 'RESHAPE'), transpose = reshape && through(reshape.in[0], 'TRANSPOSE');
    if (!transpose || !sameValues(transpose.in[1], perm) || (users[transpose.out[0]] ?? []).length !== 1) return null;
    skip.add(transpose);
    return transpose.in[0];
  };
  // The bias-only FULLY_CONNECTED that feeds a head-split operand, if nothing else reads it.
  const projection = (id) => {
    const reshape = through(id, 'RESHAPE'), fc = reshape && through(reshape.in[0], 'FULLY_CONNECTED');
    return fc && !fc.opt.fusedActivationFunction && fc.in[2] >= 0 && (users[fc.out[0]] ?? []).length === 1 ? fc : null;
  };
  let nextId = Math.max(...Object.keys(tensors).map(Number)) + 1;
  const fused = new Map(), skip = new Set();
  for (const softmax of graph.ops.filter((op) => op.op === 'SOFTMAX')) {
    const parts = new Set([softmax]);
    const scores = through(softmax.in[0], 'RESHAPE'), first = scores && through(scores.in[0], 'BATCH_MATMUL');
    const after = (users[softmax.out[0]] ?? [])[0], second = after?.op === 'RESHAPE' && (users[after.out[0]] ?? [])[0];
    if (!first || first.opt.adjX || first.opt.adjY || second?.op !== 'BATCH_MATMUL' || second.opt.adjX || !second.opt.adjY) continue;
    const back = (users[second.out[0]] ?? [])[0], untranspose = back?.op === 'RESHAPE' && (users[back.out[0]] ?? [])[0];
    if (untranspose?.op !== 'TRANSPOSE' || !sameValues(untranspose.in[1], [0, 3, 1, 2])) continue;
    const [q, k, v] = [source(first.in[0], [0, 2, 1, 3], parts), source(first.in[1], [0, 2, 3, 1], parts), source(second.in[0], [0, 2, 3, 1], parts)];
    const [heads, , depth] = tensors[first.in[0]].shape;
    if (!q || !k || !v || depth !== 64) continue;
    [first, second, untranspose].forEach((op) => parts.add(op));
    parts.forEach((op) => skip.add(op));
    const width = heads * depth, views = [q, k, v].map((id) => ({ id, offset: 0, stride: width }));
    const projections = [q, k, v].map(projection);
    const group = projections.every((fc) => fc?.in[0] === projections[0]?.in[0]) ? [0, 1, 2]
      : projections[1] && projections[1].in[0] === projections[2]?.in[0] ? [1, 2] : [];
    if (group.length) {
      const fcs = group.map((i) => projections[i]), id = nextId++;
      tensors[id] = { shape: [...tensors[fcs[0].out[0]].shape.slice(0, -1), width * fcs.length] };
      fcs.forEach((fc) => skip.add(fc));
      fused.set(fcs[0], { op: 'FC_CAT', in: [fcs[0].in[0]], out: [id], opt: { weights: fcs.map((fc) => fc.in[1]), biases: fcs.map((fc) => fc.in[2]) } });
      group.forEach((i, j) => { views[i] = { id, offset: j * width, stride: width * fcs.length }; });
    }
    fused.set(second, { op: 'ATTENTION', in: views.map((view) => view.id), out: untranspose.out,
      opt: { heads, Tq: tensors[first.in[0]].shape[1], Tk: tensors[first.in[1]].shape[2], views, outStride: width } });
  }
  return { ...graph, ops: graph.ops.flatMap((op) => (fused.has(op) ? [fused.get(op)] : skip.has(op) ? [] : [op])) };
}

function buildPlan(device, rawGraph, shards, tiles = TILES) {
  const graph = fuseEpilogue(fuseAttention(fuseLayerNorm(rawGraph)));
  const pool = new BufferPool(device);
  const tensors = graph.tensors;
  const storage = {};
  const lastUse = {};
  const root = (id) => (storage[id]?.alias !== undefined ? root(storage[id].alias) : id);
  const dispatches = [];
  const pipelines = new Map();

  const constRef = (t) => ({ buffer: shards[t.shard], offset: t.offset, size: Math.ceil(t.bytes / 4) * 4, dtype: t.dtype });
  const ref = (id) => {
    const s = storage[id];
    if (s?.alias === undefined) return tensors[id].dtype ? constRef(tensors[id]) : s.ref;
    const r = ref(s.alias);
    return s.view ? { ...r, offset: r.offset + s.view.offset, size: s.view.size } : r;
  };
  const isActivation = (id) => id >= 0 && !tensors[root(id)].dtype && !tensors[root(id)].values;
  const allocate = (id, bytesPerElement = 4) => {
    const bytes = Math.ceil(product(tensors[id].shape) * bytesPerElement / 4) * 4;
    const buffer = pool.take(bytes);
    storage[id] = { ref: { buffer, offset: 0, size: bytes, dtype: 'f32' } };
  };

  const pipeline = (key, code) => {
    if (!pipelines.has(key)) {
      const module = device.createShaderModule({ code });
      pipelines.set(key, device.createComputePipeline({ label: key, layout: 'auto', compute: { module, entryPoint: 'main' } }));
    }
    return pipelines.get(key);
  };

  const dispatch = (pipe, uniforms, refs, workgroups) => dispatches.push({ pipe, uniforms, refs, workgroups, kind: pipe.label });

  const elementwise = (expr, outRef, inRefs, shape, outStrides, inStrides, outOffset = 0) => {
    const total = product(shape);
    const u = new Uint32Array(28);
    u.set(shape, 0);
    u.set(outStrides, 4);
    inStrides.forEach((s, k) => u.set(s, 8 + 4 * k));
    u[20] = outOffset;
    u[24] = total;
    const pipe = pipeline(`ew:${inRefs.length}:${expr}`, K.elementwise(expr, inRefs.length));
    dispatch(pipe, u, [outRef, ...inRefs], groups1D(Math.ceil(total / 256)));
  };

  const pointwise = (expr, op) => {
    const outShape = pad4(tensors[op.out[0]].shape);
    const inStrides = op.in.map((id) => broadcastStrides(tensors[id].shape, outShape));
    elementwise(expr, ref(op.out[0]), op.in.map(ref), outShape, contiguous(outShape), inStrides);
  };

  const matmul = ({ outRef, a, b, bias, residual, M, N, K: depth, batch, aStrides, bStrides, act = 0 }) => {
    const u = new Uint32Array([M, N, depth, act, ...aStrides, 0, ...bStrides, 0]);
    const layout = ([batchStride, rowStride, kStride]) => {
      if (kStride === 1 && depth % 4 === 0 && rowStride % 4 === 0 && batchStride % 4 === 0) return 'vec4';
      return rowStride === 1 ? 'rowFast' : 'kFast';
    };
    const [bB, bK, bN] = bStrides;
    const [aLayout, bLayout] = [layout(aStrides), layout([bB, bN, bK])];
    if (aLayout === 'vec4' && bLayout === 'vec4' && depth % 16 === 0 && N % 4 === 0 && M >= 64 && (!bias || bias.offset % 16 === 0)) {
      const [TM, TN] = tiles[N >= 2048 ? 'wide' : 'narrow'];
      const pipe = pipeline(`mt:${b.dtype}:${!!bias}:${!!residual}:${TM}x${TN}`, K.matmulTiled(b.dtype, !!bias, TM, TN, !!residual));
      return dispatch(pipe, u, [outRef, a, b, ...(bias ? [bias] : []), ...(residual ? [residual] : [])], [Math.ceil(N / TN), Math.ceil(M / TM), batch]);
    }
    if (residual) throw new Error('matmul: residual needs the tiled kernel');
    const pipe = pipeline(`mm:${b.dtype}:${!!bias}:${aLayout}:${bLayout}`, K.matmul(b.dtype, !!bias, aLayout, bLayout));
    dispatch(pipe, u, [outRef, a, b, ...(bias ? [bias] : [])], [Math.ceil(N / K.TILE_N), Math.ceil(M / K.TILE_M), batch]);
  };

  const rowOp = (code, op, cols) => {
    const rows = product(tensors[op.in[0]].shape) / cols;
    dispatch(pipeline(code === K.mean ? 'mean' : 'softmax', code), new Uint32Array([rows, cols]),
      [ref(op.out[0]), ref(op.in[0])], groups1D(rows));
  };

  const fullyConnected = (op, input = ref(op.in[0]), inShape = tensors[op.in[0]].shape) => {
    const [N, ...rest] = tensors[op.in[1]].shape;
    const depth = product(rest);
    const bias = op.in[2] >= 0 ? ref(op.in[2]) : null;
    const residual = op.in[3] >= 0 ? ref(op.in[3]) : null;
    matmul({ outRef: ref(op.out[0]), a: input, b: ref(op.in[1]), bias, residual, M: product(inShape) / depth, N, K: depth,
      batch: 1, aStrides: [0, depth, 1], bStrides: [0, 1, depth], act: op.opt.fusedActivationFunction ?? 0 });
  };

  const batchMatmul = (op) => {
    const [aShape, bShape] = op.in.map((id) => tensors[id].shape);
    const [ar, ac] = aShape.slice(-2), [br, bc] = bShape.slice(-2);
    const [M, depth] = op.opt.adjX ? [ac, ar] : [ar, ac];
    const N = op.opt.adjY ? br : bc;
    const batch = product(aShape.slice(0, -2));
    const bBatch = product(bShape.slice(0, -2)) === 1 ? 0 : br * bc;
    matmul({ outRef: ref(op.out[0]), a: ref(op.in[0]), b: ref(op.in[1]), M, N, K: depth, batch,
      aStrides: [ar * ac, ...(op.opt.adjX ? [1, ac] : [ac, 1])],
      bStrides: [bBatch, ...(op.opt.adjY ? [1, bc] : [bc, 1])] });
  };

  const convGeometry = (op, kernelShape) => {
    const [, H, W, C] = tensors[op.in[0]].shape;
    const [, OH, OW] = tensors[op.out[0]].shape;
    const { strideH, strideW, dilationHFactor: dilH = 1, dilationWFactor: dilW = 1, padding } = op.opt;
    const [KH, KW] = kernelShape;
    const pad = (size, out, k, stride, dil) => (padding === VALID ? 0 : Math.floor(Math.max((out - 1) * stride + (k - 1) * dil + 1 - size, 0) / 2));
    return { H, W, C, OH, OW, KH, KW, strideH, strideW, dilH, dilW,
      padTop: pad(H, OH, KH, strideH, dilH), padLeft: pad(W, OW, KW, strideW, dilW) };
  };
  const convUniforms = (g, total, act) => new Uint32Array([g.H, g.W, g.C, g.OH, g.OW, g.KH, g.KW, total,
    g.strideH, g.strideW, g.dilH, g.dilW, g.padTop, g.padLeft, act, 0]);

  // Pointwise convs are a matmul over pixels; others gather zero-padded patches first.
  const conv = (op) => {
    const g = convGeometry(op, tensors[op.in[1]].shape.slice(1, 3));
    const pointwiseConv = g.KH * g.KW === 1 && g.strideH * g.strideW === 1 && g.padTop + g.padLeft === 0;
    if (pointwiseConv) return fullyConnected(op);
    const cols = g.KH * g.KW * g.C, total = g.OH * g.OW * cols;
    const patchRef = { buffer: pool.take(total * 4), offset: 0, size: total * 4, dtype: 'f32' };
    dispatch(pipeline('im2col', K.im2col), convUniforms(g, total, 0), [patchRef, ref(op.in[0])], groups1D(Math.ceil(total / 256)));
    fullyConnected(op, patchRef, [g.OH * g.OW, cols]);
    pool.give(patchRef.buffer);
  };

  const depthwiseConv = (op) => {
    const [, KH, KW, C] = tensors[op.in[1]].shape;
    if (C !== tensors[op.in[0]].shape[3]) throw new Error('depthMultiplier must be 1');
    const g = convGeometry(op, [KH, KW]);
    const total = g.OH * g.OW * C;
    const w = ref(op.in[1]);
    dispatch(pipeline(`dw:${w.dtype}`, K.depthwise(w.dtype)), convUniforms(g, total, op.opt.fusedActivationFunction ?? 0),
      [ref(op.out[0]), ref(op.in[0]), w, ref(op.in[2])], groups1D(Math.ceil(total / 256)));
  };

  const castInput = (op) => {
    const total = product(tensors[op.out[0]].shape);
    dispatch(pipeline('castU8', K.castU8), new Uint32Array([total]), [ref(op.out[0]), ref(op.in[0])], groups1D(Math.ceil(total / 256)));
    dispatches.at(-1).inputBinding = 2;
  };

  const transpose = (op) => {
    const perm = tensors[op.in[1]].values;
    const inStrides = contiguous(tensors[op.in[0]].shape);
    const outShape = tensors[op.out[0]].shape;
    const permuted = pad4(perm.map((d) => inStrides[d])).map((s, d) => (d < 4 - perm.length ? 0 : s));
    elementwise(UNARY.COPY, ref(op.out[0]), [ref(op.in[0])], pad4(outShape), contiguous(pad4(outShape)), [permuted]);
  };

  const concat = (op) => {
    const outShape = tensors[op.out[0]].shape;
    const axis = op.opt.axis < 0 ? op.opt.axis + outShape.length : op.opt.axis;
    const outStrides = contiguous(outShape);
    let start = 0;
    for (const id of op.in) {
      const shape = tensors[id].shape;
      elementwise(UNARY.COPY, ref(op.out[0]), [ref(id)], pad4(shape), pad4(outStrides), [contiguous(pad4(shape))],
        start * outStrides[axis]);
      start += shape[axis];
    }
  };

  const lastAxis = (op) => {
    const shape = tensors[op.in[0]].shape;
    const axes = tensors[op.in[1]]?.values ?? [shape.length - 1];
    if (axes.length !== 1 || (axes[0] + shape.length) % shape.length !== shape.length - 1) throw new Error('MEAN: last axis only');
    return shape.at(-1);
  };

  const attention = (op) => {
    const { heads, Tq, Tk, views: [q, k, v], outStride } = op.opt;
    if (k.stride !== v.stride) throw new Error('attention: K and V strides differ');
    const view = ({ id, offset }) => { const r = ref(id); return { ...r, offset: r.offset + offset * 4, size: r.size - offset * 4 }; };
    const flash = device.features.has('subgroups') && device.limits.maxComputeWorkgroupStorageSize >= 32768;
    dispatch(flash ? pipeline('flashAttention', K.flashAttention) : pipeline('attention', K.attention),
      new Uint32Array([Tq, Tk, q.stride, k.stride, outStride, 0, 0, 0]), [ref(op.out[0]), view(q), view(k), view(v)],
      [Math.ceil(Tq / (flash ? 64 : K.ATTENTION_ROWS)), heads]);
  };

  // Concatenates the weights (and biases) of projections that share an input, once at build time.
  const concatConstants = (ids) => {
    const parts = ids.map((id) => constRef(tensors[id])), size = parts.reduce((sum, r) => sum + r.size, 0);
    const buffer = pool.own(device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })), encoder = device.createCommandEncoder();
    parts.reduce((at, r) => { encoder.copyBufferToBuffer(r.buffer, r.offset, buffer, at, r.size); return at + r.size; }, 0);
    device.queue.submit([encoder.finish()]);
    return { buffer, offset: 0, size, dtype: parts[0].dtype };
  };
  const fcCat = (op) => {
    const { weights, biases } = op.opt, [N, depth] = tensors[weights[0]].shape;
    if (weights.some((id) => tensors[id].dtype !== tensors[weights[0]].dtype)) throw new Error('FC_CAT: mixed weight types');
    const total = N * weights.length, inShape = tensors[op.in[0]].shape;
    matmul({ outRef: ref(op.out[0]), a: ref(op.in[0]), b: concatConstants(weights), bias: concatConstants(biases),
      M: product(inShape) / depth, N: total, K: depth, batch: 1, aStrides: [0, depth, 1], bStrides: [0, 1, depth], act: 0 });
  };

  const layerNorm = (op) => {
    const cols = tensors[op.in[0]].shape.at(-1), rows = product(tensors[op.in[0]].shape) / cols;
    dispatch(pipeline('layerNorm', K.layerNorm), new Uint32Array([rows, cols]), [ref(op.out[0]), ...op.in.map(ref)], groups1D(rows));
  };

  const emit = {
    ATTENTION: attention,
    FC_CAT: fcCat,
    LAYER_NORM: layerNorm,
    FULLY_CONNECTED: (op) => fullyConnected(op),
    BATCH_MATMUL: batchMatmul,
    CONV_2D: conv,
    DEPTHWISE_CONV_2D: depthwiseConv,
    CAST: castInput,
    TRANSPOSE: transpose,
    CONCATENATION: concat,
    MEAN: (op) => rowOp(K.mean, op, lastAxis(op)),
    SOFTMAX: (op) => { if (op.opt.beta !== 1) throw new Error('softmax beta'); rowOp(K.softmax, op, tensors[op.in[0]].shape.at(-1)); },
    SELECT: (op) => pointwise(SELECT, op),
  };
  for (const [name, expr] of Object.entries(UNARY)) emit[name] = (op) => pointwise(expr, op);
  for (const [name, expr] of Object.entries(BINARY)) {
    emit[name] = (op) => pointwise(op.opt.fusedActivationFunction === RELU ? `max(${expr}, 0.0)` : expr, op);
  }
  emit.GELU = (op) => { if (!op.opt.approximate) throw new Error('exact GELU'); pointwise(UNARY.GELU, op); };

  graph.ops.forEach((op, index) => {
    if (ALIASES.has(op.op)) storage[op.out[0]] = { alias: op.in[0] };
    if (op.op === 'SLICE') storage[op.out[0]] = { alias: op.in[0], view: sliceView(tensors, op) };
    op.in.filter(isActivation).forEach((id) => { lastUse[root(id)] = index; });
  });
  const outputs = new Set(graph.outputs.map(root));
  graph.inputs.forEach((id) => allocate(id, 1));
  graph.ops.forEach((op, index) => {
    if (ALIASES.has(op.op) || op.op === 'SLICE') return;
    if (!emit[op.op]) throw new Error(`unsupported op ${op.op}`);
    op.out.forEach((id) => allocate(id));
    emit[op.op](op);
    new Set(op.in.filter(isActivation).map(root)).forEach((id) => {
      if (lastUse[id] === index && !outputs.has(id) && !graph.inputs.includes(id)) pool.give(storage[id].ref.buffer);
    });
  });

  return finalizePlan(device, graph, dispatches, ref, pool);
}

function finalizePlan(device, graph, dispatches, ref, pool) {
  const uniformBuffer = device.createBuffer({ size: dispatches.length * UNIFORM_SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const uniformData = new Uint8Array(dispatches.length * UNIFORM_SLOT);
  const bindGroup = ({ pipe, uniforms, refs }, i) => device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer, offset: i * UNIFORM_SLOT, size: uniforms.byteLength } },
      ...refs.map((r, k) => ({ binding: k + 1, resource: { buffer: r.buffer, offset: r.offset, size: r.size } }))],
  });
  const steps = dispatches.map((d, i) => {
    uniformData.set(new Uint8Array(d.uniforms.buffer), i * UNIFORM_SLOT);
    return { ...d, index: i, group: bindGroup(d, i) };
  });
  device.queue.writeBuffer(uniformBuffer, 0, uniformData);

  const input = ref(graph.inputs[0]);
  const inputSteps = steps.filter((s) => s.inputBinding);
  const inputGroups = new WeakMap();
  const groupsFor = (buffer) => {
    if (!inputGroups.has(buffer)) {
      const source = { buffer, offset: 0, size: input.size, dtype: 'u8' };
      inputGroups.set(buffer, new Map(inputSteps.map((s) => [s,
        bindGroup({ ...s, refs: s.refs.map((r, k) => (k + 1 === s.inputBinding ? source : r)) }, s.index)])));
    }
    return inputGroups.get(buffer);
  };
  // Read back only the tensor itself, not the slack rows behind it.
  const outputs = graph.outputs.map((id) => ({ ...ref(id), size: product(graph.tensors[id].shape) * 4 }));
  const readback = outputs.map((r) => device.createBuffer({ size: r.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));

  const encode = (encoder, selected, groups = new Map()) => {
    const pass = encoder.beginComputePass();
    for (const step of selected) {
      pass.setPipeline(step.pipe);
      pass.setBindGroup(0, groups.get(step) ?? step.group);
      pass.dispatchWorkgroups(...step.workgroups);
    }
    pass.end();
  };

  // rgb: packed uint8 HWC as a Uint8Array or a GPUBuffer with STORAGE usage on this device.
  const run = async (rgb) => {
    const external = rgb instanceof GPUBuffer;
    if (!external) device.queue.writeBuffer(input.buffer, 0, rgb);
    const encoder = device.createCommandEncoder();
    encode(encoder, steps, external ? groupsFor(rgb) : undefined);
    outputs.forEach((r, k) => encoder.copyBufferToBuffer(r.buffer, r.offset, readback[k], 0, r.size));
    device.queue.submit([encoder.finish()]);
    const results = await Promise.all(readback.map(async (b) => {
      await b.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(b.getMappedRange().slice(0));
      b.unmap();
      return data;
    }));
    return Object.assign(results, { points: results[0], variances: results[1] });
  };

  const destroy = () => { pool.destroy(); uniformBuffer.destroy(); readback.forEach((b) => b.destroy()); };
  return { run, destroy };
}
