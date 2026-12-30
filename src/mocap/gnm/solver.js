// GNM's expression and pose fitted to GLR's landmarks by Gauss-Newton on the GPU, the identity fixed: each step's normal
// equations solved by preconditioned conjugate gradients. Ported from local_GNM_facial_capture's web/solver.js and
// web/gpu_solver.js (the objective of its live_capture.Solver).
import { EXPRESSIONS, JOINTS, FEATURES } from './gnm.js';

// Rest priors: the neck and eyes are weakly observed by face landmarks, so they drift without one.
const PRIOR = { expression: 0.01, neck: 0.3, head: 0.05, eyes: 0.03, translation: 0 };
export const DAMPING = 0.1, TEMPORAL = { expression: 0.03, rotations: 1.0, eyes: 0.3, translation: 5.0 };
export const POSE = JOINTS * 3 + 3, SIZE = EXPRESSIONS + POSE;
export const REST = Float64Array.from({ length: SIZE }, (_, i) => {
  const joint = Math.floor((i - EXPRESSIONS) / 3);
  return (i < EXPRESSIONS ? PRIOR.expression : [PRIOR.neck, PRIOR.head, PRIOR.eyes, PRIOR.eyes, PRIOR.translation][joint]) ** 2;
});
// Contact pulls eyelid margins and lips shut once they come within GAP metres, like GNM's sticky lips loss.
// Both eyes share one gaze: coupling ties them; LIMIT is the largest eye rotation in radians.
export const EYE = { coupling: 0.3, limit: 0.6 };
export const CONTACT = 10, GAP = [0.0045, 0.0045, 0.003];

export function intrinsics(width, height) {
  return { focal: Math.hypot(width, height) / (2 * Math.tan(Math.PI / 6)), cx: width / 2, cy: height / 2 };
}

// Brow landmarks and how much more they count: few, and less sure than an eye's or a mouth's, they gave way to the rest, and a
// brow rose half as far as it was seen to.
const BROWS = new Set([9, 10, 11, 12, 29, 395, 396, 397, 398, 415]), BROW = 4;
export function landmarkWeights(points, sigmas, inside) {
  const xs = [], ys = [], valid = [];
  inside.forEach((ok, i) => { if (ok) { xs.push(points[2 * i]); ys.push(points[2 * i + 1]); valid.push(sigmas[i]); } });
  const scale = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const median = valid.sort((a, b) => a - b)[valid.length >> 1];
  return Float64Array.from(sigmas, (s, i) => inside[i] ? (BROWS.has(i) ? BROW : 1) * Math.min(median / Math.max(s, 1e-4), 3) / scale : 0);
}

// Squared pull of each parameter toward the previous frame.
export function anchorWeights(temporal) {
  return Float64Array.from({ length: SIZE }, (_, i) =>
    (temporal * (i < EXPRESSIONS ? TEMPORAL.expression : i < EXPRESSIONS + 6 ? TEMPORAL.rotations : i < EXPRESSIONS + 12 ? TEMPORAL.eyes : TEMPORAL.translation)) ** 2);
}

// Upper and lower eyelid GLR landmarks per eye (contact regions 0 and 1), and the eye span's ends.
const EYELIDS = [[[171, 178], [170, 179], [183, 180]], [[542, 549], [541, 550], [554, 551]]], EYE_SPAN = [171, 542];
const SHUT = 0.025, OPEN = 0.055;  // Lid gaps over eye span at which the eyelid contact is full, and fully lets go.
// Upper and lower lip GLR landmarks mid mouth (on GNM's lip contact vertices), and the lip gap over eye span at which the
// lips' contact fully lets go.
const LIPS = [[226, 233], [227, 234], [597, 603]], LIPS_OPEN = 0.1;

// how shut detected upper and lower points are, 0 (open) to 1, from their mean gap over the eye span: 0 at `open`, 1 at `shut`
const closure = (points, pairs, open, shut = 0) => Math.min(1, Math.max(0, (open - gapOf(points, pairs)) / (open - shut)));
function gapOf(points, pairs) {
  const [a, b] = EYE_SPAN, span = Math.hypot(points[2 * a] - points[2 * b], points[2 * a + 1] - points[2 * b + 1]);
  return pairs.reduce((sum, [u, l]) => sum + points[2 * l + 1] - points[2 * u + 1], 0) / pairs.length / span;
}
// how far apart a face's lips are, and its lids, over its eye span
export const apartIn = (points) => ({ lips: gapOf(points, LIPS), lids: gapOf(points, EYELIDS.flat()) });
// how shut each eye is, 0 (open) to 1, from its detected lid gap over the eye span
const eyeClosures = (points) => EYELIDS.map((pairs) => closure(points, pairs, OPEN, SHUT));

// Contact strength per region: eyelids and lips engage only as their detected gap closes, so a mouth seen open is free
// to open however the fit starts.
export function contactStrengths(points, weights) {
  const base = CONTACT * [...weights].sort((a, b) => a - b)[weights.length >> 1];
  return [...eyeClosures(points).map((c) => base * c), base * closure(points, LIPS, LIPS_OPEN)];
}

// Pairs of model point slots (upper, lower) with each pair's contact gap.
export function contactPairs(model) {
  let slot = model.landmarks;
  return model.gnm.contact.flatMap(({ upper }, region) => {
    const pairs = upper.map((_, i) => [slot + i, slot + upper.length + i, GAP[region], region]);
    slot += 2 * upper.length;
    return pairs;
  });
}

const VARIANTS = 31, POSE_STATE = 84, STEP = 1e-3, CG_ITERATIONS = 60, CG_TOLERANCE = 1e-5;

function layout(sizes) {
  let offset = 0;
  const offsets = Object.fromEntries(Object.entries(sizes).map(([name, size]) => [name, (offset += size) - size]));
  return { offsets, size: offset };
}

const shader = (L, LM, model, state) => /* wgsl */ `
struct Params { focal : f32, cx : f32, cy : f32, pad : f32, strength : vec4f }
@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var<storage, read> m : array<f32>;
@group(0) @binding(2) var<storage, read_write> s : array<f32>;
const L = ${L}u; const LM = ${LM}u; const R = ${2 * L}u; const P = ${SIZE}u; const E = ${EXPRESSIONS}u;
const F = ${FEATURES}u; const V = ${VARIANTS}u; const PS = ${POSE_STATE}u; const STEP = ${STEP}; const DAMPING = ${DAMPING};
const EYES = E + 6u; const COUPLING = ${EYE.coupling ** 2}; const EYE_LIMIT = ${EYE.limit};
${Object.entries({ ...model, ...state }).map(([name, o]) => `const O_${name.toUpperCase()} = ${o}u;`).join('\n')}

const UPRIGHT = mat3x3f(vec3f(1, 0, 0), vec3f(0, -1, 0), vec3f(0, 0, -1));

fn rodrigues(a : vec3f) -> mat3x3f {
  let angle = sqrt(max(dot(a, a), 1e-8));
  let k = a / angle;
  let K = mat3x3f(vec3f(0, k.z, -k.y), vec3f(-k.z, 0, k.x), vec3f(k.y, -k.x, 0));
  return mat3x3f(vec3f(1, 0, 0), vec3f(0, 1, 0), vec3f(0, 0, 1)) + sin(angle) * K + (1 - cos(angle)) * (K * K);
}

fn vec3At(o : u32) -> vec3f { return vec3f(m[o], m[o + 1u], m[o + 2u]); }
fn worldAt(l : u32) -> vec3f { return vec3f(s[O_WORLD + 3u * l], s[O_WORLD + 3u * l + 1u], s[O_WORLD + 3u * l + 2u]); }
fn project(p : vec3f) -> vec2f { return params.focal * p.xy / p.z + vec2f(params.cx, params.cy); }

// Pose state per variant: the current pose, then +-STEP on each of the 15 pose parameters.
@compute @workgroup_size(32) fn pose(@builtin(global_invocation_id) id : vec3u) {
  let v = id.x;
  if (v >= V) { return; }
  var rot : array<f32, 15>;
  for (var i = 0u; i < 15u; i++) { rot[i] = s[O_X + E + i]; }
  if (v > 0u) { rot[(v - 1u) / 2u] += select(-STEP, STEP, (v & 1u) == 1u); }
  var rw : array<mat3x3f, ${JOINTS}>;
  var tw : array<vec3f, ${JOINTS}>;
  let base = O_POSES + v * PS;
  for (var j = 0u; j < ${JOINTS}u; j++) {
    let o = O_ORIENT + 9u * j;
    let r = rodrigues(vec3f(dot(vec3At(o), vec3f(rot[3u * j], rot[3u * j + 1u], rot[3u * j + 2u])),
                            dot(vec3At(o + 3u), vec3f(rot[3u * j], rot[3u * j + 1u], rot[3u * j + 2u])),
                            dot(vec3At(o + 6u), vec3f(rot[3u * j], rot[3u * j + 1u], rot[3u * j + 2u]))));
    let joint = vec3At(O_JOINTS + 3u * j);
    if (j == 0u) {
      rw[0] = r;
      tw[0] = joint + vec3f(rot[12], rot[13], rot[14]);
    } else {
      let p = u32(m[O_PARENTS + j]);
      rw[j] = rw[p] * r;
      tw[j] = rw[p] * (joint - vec3At(O_JOINTS + 3u * p)) + tw[p];
    }
    let tb = tw[j] - rw[j] * joint;
    for (var i = 0u; i < 9u; i++) {
      let row = i / 3u; let col = i % 3u;
      s[base + 9u * j + i] = r[col][row] - select(0.0, 1.0, row == col);
      s[base + F + 9u * j + i] = rw[j][col][row];
    }
    for (var d = 0u; d < 3u; d++) { s[base + 2u * F + 3u * j + d] = tb[d]; }
  }
}

@compute @workgroup_size(64) fn bind(@builtin(global_invocation_id) id : vec3u) {
  let row = id.x;
  if (row >= 3u * L) { return; }
  var sum = m[O_REST + row];
  let o = O_BASIS + row * E;
  for (var k = 0u; k < E; k++) { sum += m[o + k] * s[O_X + k]; }
  s[O_BIND + row] = sum;
}

// Skins and projects every point under every pose variant.
@compute @workgroup_size(64) fn world(@builtin(global_invocation_id) id : vec3u) {
  let l = id.x; let v = id.y;
  if (l >= L) { return; }
  let base = O_POSES + v * PS;
  var b : vec3f;
  for (var d = 0u; d < 3u; d++) {
    var sum = s[O_BIND + 3u * l + d];
    let o = O_CORRECTIVES + (3u * l + d) * F;
    for (var f = 0u; f < F; f++) { sum += m[o + f] * s[base + f]; }
    b[d] = sum;
  }
  var a : mat3x3f;
  var t : vec3f;
  for (var j = 0u; j < ${JOINTS}u; j++) {
    let w = m[O_SKIN + ${JOINTS}u * l + j];
    let r = base + F + 9u * j;
    a += w * mat3x3f(vec3f(s[r], s[r + 3u], s[r + 6u]), vec3f(s[r + 1u], s[r + 4u], s[r + 7u]), vec3f(s[r + 2u], s[r + 5u], s[r + 8u]));
    t += w * vec3f(s[base + 2u * F + 3u * j], s[base + 2u * F + 3u * j + 1u], s[base + 2u * F + 3u * j + 2u]);
  }
  a = UPRIGHT * a;
  let p = a * b + UPRIGHT * t;
  let uv = project(p);
  s[O_PROJ + v * R + 2u * l] = uv.x;
  s[O_PROJ + v * R + 2u * l + 1u] = uv.y;
  if (v == 0u) {
    for (var d = 0u; d < 3u; d++) {
      s[O_WORLD + 3u * l + d] = p[d];
      for (var c = 0u; c < 3u; c++) { s[O_BLEND + 9u * l + 3u * d + c] = a[c][d]; }
    }
  }
}

// Detected landmarks keep their targets; contact points target their pair's projected midpoint.
@compute @workgroup_size(64) fn targets(@builtin(global_invocation_id) id : vec3u) {
  let l = id.x;
  if (l >= L) { return; }
  if (l < LM) {
    s[O_TGT + 2u * l] = s[O_TARGET + 2u * l];
    s[O_TGT + 2u * l + 1u] = s[O_TARGET + 2u * l + 1u];
    s[O_W + l] = s[O_WEIGHT + l];
    return;
  }
  let a = worldAt(l); let b = worldAt(u32(m[O_PARTNER + l]));
  let d = distance(a, b); let gap = m[O_GAP + l];
  let uv = project((a + b) * 0.5);
  s[O_TGT + 2u * l] = uv.x;
  s[O_TGT + 2u * l + 1u] = uv.y;
  s[O_W + l] = select(0.0, params.strength[u32(m[O_REGION + l])] * 0.5 * (1.0 + cos(3.14159265 * d / gap)), d < gap);
}

// Residuals, finite-difference pose columns of J, and the per-point projection derivative q.
@compute @workgroup_size(64) fn residual(@builtin(global_invocation_id) id : vec3u) {
  let l = id.x;
  if (l >= L) { return; }
  let w = s[O_W + l];
  // Contact pairs close through expression only: their midpoint targets must not pin head or neck pose.
  let poseWeight = select(w, 0.0, l >= LM);
  for (var c = 0u; c < 2u; c++) {
    let row = 2u * l + c; let goal = s[O_TGT + row];
    s[O_R + row] = (s[O_PROJ + row] - goal) * w;
    for (var p = 0u; p < 15u; p++) {
      s[O_J + row * P + E + p] = (s[O_PROJ + (2u * p + 1u) * R + row] - s[O_PROJ + (2u * p + 2u) * R + row]) * poseWeight / (2.0 * STEP);
    }
  }
  let x = worldAt(l);
  let sc = w * params.focal / x.z;
  let d = array<vec3f, 2>(vec3f(sc, 0, -sc * x.x / x.z), vec3f(0, sc, -sc * x.y / x.z));
  for (var r = 0u; r < 2u; r++) {
    for (var c = 0u; c < 3u; c++) {
      let o = O_BLEND + 9u * l + c;
      s[O_Q + 6u * l + 3u * r + c] = d[r].x * s[o] + d[r].y * s[o + 3u] + d[r].z * s[o + 6u];
    }
  }
}

@compute @workgroup_size(64) fn jacobian(@builtin(global_invocation_id) id : vec3u) {
  let k = id.x; let row = id.y;
  if (k >= E) { return; }
  let l = row / 2u; let q = O_Q + 6u * l + 3u * (row % 2u);
  var sum = 0.0;
  for (var d = 0u; d < 3u; d++) { sum += s[q + d] * m[O_BASIS + (3u * l + d) * E + k]; }
  s[O_J + row * P + k] = sum;
}

var<workgroup> left : array<array<f32, 16>, 16>;
var<workgroup> right : array<array<f32, 16>, 16>;

// N = J^T J, tiled.
@compute @workgroup_size(16, 16) fn normal(@builtin(workgroup_id) wg : vec3u, @builtin(local_invocation_id) t : vec3u) {
  let i = 16u * wg.x + t.x; let j = 16u * wg.y + t.y;
  var sum = 0.0;
  for (var r0 = 0u; r0 < R; r0 += 16u) {
    let a = r0 + t.y; let b = r0 + t.x; let jb = 16u * wg.y + t.y;
    left[t.y][t.x] = select(0.0, s[O_J + min(a, R - 1u) * P + min(i, P - 1u)], a < R && i < P);
    right[t.x][t.y] = select(0.0, s[O_J + min(b, R - 1u) * P + min(jb, P - 1u)], b < R && jb < P);
    workgroupBarrier();
    for (var k = 0u; k < 16u; k++) { sum += left[k][t.x] * right[k][t.y]; }
    workgroupBarrier();
  }
  if (i < P && j < P) { s[O_N + i * P + j] = sum; }
}

// Gradient plus temporal and rest priors, and Levenberg-Marquardt damping on the diagonal.
@compute @workgroup_size(64) fn gradient(@builtin(global_invocation_id) id : vec3u) {
  let i = id.x;
  if (i >= P) { return; }
  var g = 0.0;
  for (var row = 0u; row < R; row++) { g += s[O_J + row * P + i] * s[O_R + row]; }
  let anchor = s[O_ANCHOR + i]; let prior = s[O_PRIOR + i]; let x = s[O_X + i];
  let eye = i >= EYES && i < EYES + 6u;
  let partner = select(i, select(i + 3u, i - 3u, i >= EYES + 3u), eye);
  let coupling = select(0.0, COUPLING, eye);
  let fixed = anchor + prior + coupling; let nii = s[O_N + i * P + i];
  s[O_N + i * P + i] = nii + fixed + DAMPING * (nii + fixed + 1e-6);
  if (eye) { s[O_N + i * P + partner] -= coupling; }
  s[O_G + i] = g + anchor * (x - s[O_PREV + i]) + prior * (x - s[O_CENTER + i]) + coupling * (x - s[O_X + partner]);
}

fn sync() { storageBarrier(); workgroupBarrier(); }

const T = 256u;
var<workgroup> vx : array<f32, P>;
var<workgroup> vr : array<f32, P>;
var<workgroup> vp : array<f32, P>;
var<workgroup> vq : array<f32, P>;
var<workgroup> vd : array<f32, P>;
var<workgroup> partial : array<f32, T>;

fn total(t : u32, value : f32) -> f32 {
  partial[t] = value;
  workgroupBarrier();
  for (var half = T / 2u; half > 0u; half >>= 1u) {
    if (t < half) { partial[t] += partial[t + half]; }
    workgroupBarrier();
  }
  return workgroupUniformLoad(&partial[0]);
}

// Solves N delta = g by Jacobi-preconditioned conjugate gradients in workgroup memory, then x -= delta.
@compute @workgroup_size(256) fn solve(@builtin(local_invocation_index) t : u32) {
  var rz = 0.0; var gg = 0.0;
  for (var i = t; i < P; i += T) {
    vx[i] = 0.0; vr[i] = s[O_G + i]; vd[i] = s[O_N + i * P + i]; vp[i] = vr[i] / vd[i];
    rz += vr[i] * vp[i]; gg += vr[i] * vr[i];
  }
  rz = total(t, rz);
  let tolerance = ${CG_TOLERANCE ** 2} * total(t, gg);
  for (var it = 0u; it < ${CG_ITERATIONS}u; it++) {
    var pq = 0.0;
    for (var i = t; i < P; i += T) {
      var sum = 0.0;
      for (var j = 0u; j < P; j++) { sum += s[O_N + j * P + i] * vp[j]; }
      vq[i] = sum; pq += vp[i] * sum;
    }
    let alpha = rz / total(t, pq);
    var next = 0.0; var rr = 0.0;
    for (var i = t; i < P; i += T) {
      vx[i] += alpha * vp[i]; vr[i] -= alpha * vq[i];
      next += vr[i] * vr[i] / vd[i]; rr += vr[i] * vr[i];
    }
    next = total(t, next);
    if (total(t, rr) <= tolerance) { break; }
    let beta = next / rz;
    rz = next;
    for (var i = t; i < P; i += T) { vp[i] = vr[i] / vd[i] + beta * vp[i]; }
    workgroupBarrier();
  }
  for (var i = t; i < P; i += T) { s[O_X + i] -= vx[i]; }
  sync();
  if (t < 2u) {
    let o = O_X + EYES + 3u * t;
    let r = vec3f(s[o], s[o + 1u], s[o + 2u]);
    let scale = min(1.0, EYE_LIMIT / max(length(r), 1e-6));
    for (var d = 0u; d < 3u; d++) { s[o + d] *= scale; }
  }
}
`;

export class GpuSolver {
  constructor(device, model, camera) {
    const L = model.count, R = 2 * L;
    this.device = device;
    this.model = model;
    const modelLayout = layout({ basis: L * 3 * EXPRESSIONS, rest: L * 3, correctives: L * 3 * FEATURES, skin: L * JOINTS,
                                 orient: JOINTS * 9, joints: JOINTS * 3, parents: JOINTS, partner: L, gap: L, region: L });
    const stateLayout = layout({ x: SIZE, prev: SIZE, anchor: SIZE, prior: SIZE, center: SIZE, target: R, weight: L,
                                 tgt: R, w: L, poses: VARIANTS * POSE_STATE, bind: L * 3, world: L * 3, blend: L * 9,
                                 proj: VARIANTS * R, r: R, q: L * 6, j: R * SIZE, n: SIZE * SIZE, g: SIZE });
    this.offsets = { ...modelLayout.offsets, ...stateLayout.offsets };
    const buffer = (size, usage) => device.createBuffer({ size: size * 4, usage: usage | GPUBufferUsage.COPY_DST });
    this.params = buffer(8, GPUBufferUsage.UNIFORM);
    this.modelBuffer = buffer(modelLayout.size, GPUBufferUsage.STORAGE);
    this.state = buffer(stateLayout.size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    this.readback = device.createBuffer({ size: SIZE * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.camera = camera;
    this.writeModel(model);
    this.write(this.state, 'prior', REST);
    const module = device.createShaderModule({ code: shader(L, model.landmarks, modelLayout.offsets, stateLayout.offsets) });
    const bindGroupLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ] });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
    this.bindGroup = device.createBindGroup({ layout: bindGroupLayout, entries: [this.params, this.modelBuffer, this.state].map((b, i) => ({ binding: i, resource: { buffer: b } })) });
    const groups = n => Math.ceil(n / 64);
    this.steps = Object.entries({ pose: [1], bind: [groups(3 * L)], world: [groups(L), VARIANTS], targets: [groups(L)], residual: [groups(L)],
                                  jacobian: [groups(EXPRESSIONS), R], normal: [Math.ceil(SIZE / 16), Math.ceil(SIZE / 16)], gradient: [groups(SIZE)], solve: [1] })
      .map(([entryPoint, size]) => [device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } }), size]);
  }

  write(buffer, name, values) {
    this.device.queue.writeBuffer(buffer, this.offsets[name] * 4, Float32Array.from(values));
  }

  writeModel(model) {
    const { basis, correctives, weights, gnm, count } = model;
    const partner = new Float32Array(count), gap = new Float32Array(count), region = new Float32Array(count);
    for (const [u, l, g, r] of contactPairs(model)) { partner[u] = l; partner[l] = u; gap[u] = gap[l] = g; region[u] = region[l] = r; }
    Object.entries({ basis, correctives, skin: weights, orient: gnm.arrays.joint_orientations, parents: gnm.joint_parents, partner, gap, region })
      .forEach(([name, values]) => this.write(this.modelBuffer, name, values));
    this.writeIdentity();
  }

  writeIdentity() {
    this.write(this.modelBuffer, 'rest', this.model.rest);
    this.write(this.modelBuffer, 'joints', this.model.joints);
  }

  // the person's identity (rest vertices and joints); the rest priors pull toward the neutral pose
  setIdentity(restVertices, joints) {
    this.model.setIdentity(restVertices, joints);
    this.writeIdentity();
  }

  // the parameters after `iterations` Gauss-Newton steps from x toward the landmarks (`temporal`: how hard x holds)
  async fit(x, target, weights, iterations, temporal = 1) {
    const { device, camera } = this;
    device.queue.writeBuffer(this.params, 0, new Float32Array([camera.focal, camera.cx, camera.cy, 0, ...contactStrengths(target, weights), 0]));
    Object.entries({ x, prev: x, anchor: anchorWeights(temporal), target, weight: weights }).forEach(([name, v]) => this.write(this.state, name, v));
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setBindGroup(0, this.bindGroup);
    for (let it = 0; it < iterations; it++)
      for (const [pipeline, size] of this.steps) { pass.setPipeline(pipeline); pass.dispatchWorkgroups(...size); }
    pass.end();
    encoder.copyBufferToBuffer(this.state, this.offsets.x * 4, this.readback, 0, SIZE * 4);
    device.queue.submit([encoder.finish()]);
    await this.readback.mapAsync(GPUMapMode.READ);
    const result = Float64Array.from(new Float32Array(this.readback.getMappedRange()));
    this.readback.unmap();
    return result;
  }
}
