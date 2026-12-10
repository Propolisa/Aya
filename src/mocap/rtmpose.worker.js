// RTMPose in a worker, spoken to as landmarker.worker.js is: { kind: 'load', task, model, prefer } loads (task 'pose',
// 'hands' or 'face'; a whole-body model answers all three), each frame ({ frame: VideoFrame, time: s, boxes, cam }) is
// answered with what it found (and its `cam`), in picture points (0 to 1 across and down) with how sure each is, and a kept crop ({ kind: 'read',
// bitmap, box }) is read as a frame. The body comes as MediaPipe's 33 (unseen where RTMPose has none), so it is placed
// from several cameras as MediaPipe's is; hands as MediaPipe's 21; a face in its own layout. A top-down model reads a
// crop: the person's from RTMDet, kept from the last body while it is sure; a face or hand model's from its own last
// points, else from the body: the frame's own (`boxes.body`, MediaPipe's 33 with how sure each is) or one found here by
// the `body` model (none: `body: null`, the frame's body alone); a frame's boxes may give the crops outright. Runs on WebGPU, else WASM.
// Several cameras may share the worker, each frame naming its `cam`: each camera is tracked on its own, and the newest
// frame of each waiting when the worker comes free are read together, each model run once over all their crops.
// While a model is fetched from its source it says how far: { kind: 'progress', model, got, total } bytes.
import { MODELS } from './engines.js';
import { cropOf, decoded, letterbox, asMediaPipe, partsOf, sureness, LABEL } from './rtmpose.js';
import { boxAround, isSure, handFromBody, faceFromBody } from './crops.js';

const BASE = '/api/mocap';
// (onnxruntime-web, loaded with the first model)
let ort = null;
async function runtime() {
  ort ??= await import(/* @vite-ignore */ `${BASE}/ort/ort.webgpu.bundle.min.mjs`);
  Object.assign(ort.env.wasm, { wasmPaths: `${BASE}/ort/` }); ort.env.webgpu.powerPreference = 'high-performance';
}
const MEAN = [123.675, 116.28, 103.53], STD = [58.395, 57.12, 57.375], LETTERBOX = 114;
const SIDES = ['left', 'right'];

let job = null, delegate = 'GPU';
const download = async (url, tries = 3) => {
  try { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status} ${await r.text()}`); return await r.arrayBuffer(); } catch (e) { if (tries <= 1) throw e; return download(url, tries - 1); }
};
async function session(name, prefer) {
  const told = setInterval(() => fetch(`${BASE}/fetching/${name}.onnx`).then((r) => r.json()).then((p) => postMessage({ kind: 'progress', model: name, ...p }), () => {}), 250);
  const bytes = await download(`${BASE}/models/${name}.onnx`).finally(() => clearInterval(told));
  postMessage({ kind: 'progress', model: name, got: bytes.byteLength, total: bytes.byteLength });
  // (onnxruntime-web cannot fall back to WASM in a worker where WebGPU failed: the worker asks to be made again on the CPU)
  try { return { s: await ort.InferenceSession.create(bytes, { executionProviders: [prefer === 'CPU' ? 'wasm' : 'webgpu'] }), ...MODELS[name] }; } catch (e) { throw prefer === 'CPU' ? e : Object.assign(new Error(`WebGPU failed: ${e.message}`), { fallback: true }); }
}

// pictures' crops ([{ picture, crop: [x, y, w, h] px }]) at the model's input size as one NCHW batch, RGB or BGR,
// normalised or raw: on the GPU straight into the model's input where the model runs there and the pictures are frames,
// else cut and scaled on the GPU and read back
const canvas = new OffscreenCanvas(1, 1), g = canvas.getContext('2d', { willReadFrequently: true });
function tensorOf(pieces, size, options = {}) {
  return gpu && pieces.every((p) => p.picture instanceof VideoFrame) ? gpuTensor(pieces, size, options) : cpuTensor(pieces, size, options);
}
async function cpuTensor(pieces, [w, h], { bgr = false, raw = false, fill = 0, keepRatio = false } = {}) {
  const crops = pieces.map((p) => p.crop);
  canvas.width = w; canvas.height = h * crops.length;
  g.fillStyle = `rgb(${fill},${fill},${fill})`; g.fillRect(0, 0, w, canvas.height);
  const cut = await Promise.all(pieces.map(({ picture, crop: [x, y, cw, ch] }) => {
    const s = keepRatio ? Math.min(w / cw, h / ch) : 0;
    return createImageBitmap(picture, Math.round(x), Math.round(y), Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)), { resizeWidth: keepRatio ? Math.round(cw * s) : w, resizeHeight: keepRatio ? Math.round(ch * s) : h, resizeQuality: 'medium' });
  }));
  cut.forEach((b, k) => { g.drawImage(b, 0, k * h); b.close(); });
  const px = g.getImageData(0, 0, w, canvas.height).data, n = w * h, data = new Float32Array(3 * n * crops.length);
  for (let k = 0; k < crops.length; k++) {
    for (let i = 0; i < n; i++) {
      const p = (k * n + i) * 4, o = k * 3 * n + i;
      for (let c = 0; c < 3; c++) { const rgb = bgr ? 2 - c : c, v = px[p + rgb]; data[o + c * n] = raw ? v : (v - MEAN[rgb]) / STD[rgb]; }
    }
  }
  return new ort.Tensor('float32', data, [crops.length, 3, h, w]);
}
// a top-down model run once over crops round boxes in pictures ([{ picture, box }])
// (each input pixel sampled from its crop of the frame, the crop scaled by `scale` into the input's corner, the rest
// `fill`; written to the batch at `at`, channels RGB or BGR, normalised by MMPose's mean and spread or raw)
const SHADER = `
struct Piece { crop: vec4f, size: vec2f, scale: vec2f, at: u32, bgr: u32, raw: u32, fill: f32 };
@group(0) @binding(0) var picture: texture_external;
@group(0) @binding(1) var sampling: sampler;
@group(0) @binding(2) var<uniform> p: Piece;
@group(0) @binding(3) var<storage, read_write> batch: array<f32>;
const MEAN = vec3f(${MEAN}); const STD = vec3f(${STD});
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let w = u32(p.size.x); let h = u32(p.size.y);
  if (id.x >= w || id.y >= h) { return; }
  let at = p.crop.xy + (vec2f(id.xy) + 0.5) / p.scale;
  let dims = vec2f(textureDimensions(picture));
  var rgb = vec3f(p.fill);
  if (all(vec2f(id.xy) < p.crop.zw * p.scale) && all(at >= vec2f(0.0)) && all(at < dims)) { rgb = textureSampleBaseClampToEdge(picture, sampling, at / dims).rgb * 255.0; }
  if (p.raw == 0u) { rgb = (rgb - MEAN) / STD; }
  if (p.bgr == 1u) { rgb = rgb.bgr; }
  let plane = w * h;
  let o = p.at + id.y * w + id.x;
  batch[o] = rgb.r; batch[o + plane] = rgb.g; batch[o + 2u * plane] = rgb.b;
}`;
// (the GPU onnxruntime runs on, its pipeline, and a batch buffer of each size, reused as one run waits for the last)
let gpu = null;
async function gpuReady() {
  const device = await ort.env.webgpu.device, pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
  gpu = { device, pipeline, sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }), batches: new Map() };
}
function gpuTensor(pieces, [w, h], { bgr = false, raw = false, fill = 0, keepRatio = false } = {}) {
  const { device, pipeline, sampler, batches } = gpu, bytes = pieces.length * 3 * w * h * 4;
  if (!batches.has(bytes)) batches.set(bytes, device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }));
  const batch = batches.get(bytes), encoder = device.createCommandEncoder(), pass = encoder.beginComputePass(), uniforms = [];
  pass.setPipeline(pipeline);
  pieces.forEach(({ picture, crop: [x, y, cw, ch] }, k) => {
    const s = keepRatio ? Math.min(w / cw, h / ch) : 0, piece = new ArrayBuffer(48), f = new Float32Array(piece), u = new Uint32Array(piece);
    f.set([x, y, cw, ch, w, h, keepRatio ? s : w / cw, keepRatio ? s : h / ch]); u.set([k * 3 * w * h, +bgr, +raw], 8); f[11] = fill;
    const uniform = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); uniforms.push(uniform);
    device.queue.writeBuffer(uniform, 0, piece);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: device.importExternalTexture({ source: picture }) }, { binding: 1, resource: sampler }, { binding: 2, resource: { buffer: uniform } }, { binding: 3, resource: { buffer: batch } }] }));
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
  });
  pass.end(); device.queue.submit([encoder.finish()]); uniforms.forEach((b) => b.destroy());
  return ort.Tensor.fromGpuBuffer(batch, { dataType: 'float32', dims: [pieces.length, 3, h, w] });
}
async function topDown(model, pieces) {
  if (!pieces.length) return [];
  const crops = pieces.map((p) => cropOf(p.box, model.input)), out = await model.s.run({ input: await tensorOf(pieces.map((p, k) => ({ picture: p.picture, crop: crops[k] })), model.input) });
  return decoded(out.simcc_x, out.simcc_y, crops, model.input);
}
// the picture letterboxed into a square model's input (BGR; RTMO's unnormalised), its answer and the scale it took
async function letterboxed(model, picture, size) {
  const s = letterbox(size, model.input);
  return { s, out: await model.s.run({ input: await tensorOf([{ picture, crop: [0, 0, ...size] }], model.input, { bgr: true, raw: !!model.oneStage, fill: LETTERBOX, keepRatio: true }) }) };
}
// RTMDet's surest person
async function person(picture, size) {
  const { s, out } = await letterboxed(job.detector, picture, size), d = out.dets.data;
  let best = null;
  for (let i = 0; i < out.dets.dims[1]; i++) { const [x0, y0, x1, y1, score] = d.subarray(i * 5, i * 5 + 5); if (score >= 0.3 && (!best || score > best.score)) best = { box: [x0 / s, y0 / s, (x1 - x0) / s, (y1 - y0) / s], score }; }
  return best?.box ?? null;
}
// RTMO's surest person and its 17 points
async function onePass(picture, size) {
  const { s, out } = await letterboxed(job.pose, picture, size), d = out.dets.data, kp = out.keypoints.data, [, N, K] = out.keypoints.dims;
  let best = -1;
  for (let i = 0; i < N; i++) if (d[i * 5 + 4] >= 0.3 && (best < 0 || d[i * 5 + 4] > d[best * 5 + 4])) best = i;
  if (best < 0) return null;
  const at = (k) => (best * K + k) * 3;
  return { image: Array.from({ length: K }, (_, k) => [kp[at(k)] / s, kp[at(k) + 1] / s]), seen: Array.from({ length: K }, (_, k) => Math.min(1, kp[at(k) + 2])), layout: job.pose.layout };
}

// a part's next crop from its own last points, while they are sure
const tracked = (part) => (isSure(part) ? boxAround(part) : null);
// what each picture holds ([{ picture, size, boxes, last }]: `last` what its camera's last frame held), each model run
// once over every picture's crops: the bodies only where needed, as they place the parts' crops
async function findAll(items) {
  const { pose, part } = job;
  const bodies = async (want) => {
    const boxes = [];
    for (const it of want) boxes.push(pose.oneStage ? null : it.boxes.person ?? tracked(it.last.body) ?? await person(it.picture, it.size));
    const read = pose.oneStage ? [] : await topDown(pose, want.filter((_, k) => boxes[k]).map((it, k) => ({ picture: it.picture, box: boxes.filter(Boolean)[k] })));
    for (const [k, it] of want.entries()) {
      const whole = pose.oneStage ? await onePass(it.picture, it.size) : boxes[k] && read[boxes.slice(0, k).filter(Boolean).length];
      it.body = whole ? { ...whole, layout: pose.layout } : null;
    }
  };
  if (!part) {
    await bodies(items);
    // (a whole body's own joints are its first 23, so its crop follows the body as a body model's does)
    return items.map(({ body }) => (body?.layout === 'wholebody133' ? { body: { ...body, image: body.image.slice(0, 23), seen: body.seen.slice(0, 23) }, ...partsOf(body) } : { body }));
  }
  const face = part.layout === 'face106', slots = face ? [0] : [0, 1];
  // (a crop given, else the part's own while sure; else one placed from the body: given with the frame, as another
  // engine found it, or found here. A pose task with a part's model reads the body too: a side camera's body and hands)
  const given = (it, k) => (face ? it.boxes.face : it.boxes.hands?.find((h) => h.label === LABEL[k])?.box) ?? tracked(face ? it.last.face : it.last.hands?.[k]);
  for (const it of items) it.crops = slots.map((k) => given(it, k));
  if (pose) await bodies(items.filter((it) => job.task === 'pose' || (!it.boxes.body && it.crops.some((c) => !c))));
  for (const it of items) {
    const b = it.boxes.body ? { layout: 'mp_body33', ...it.boxes.body, image: it.boxes.body.image.map(([x, y]) => [x * it.size[0], y * it.size[1]]) } : it.body;
    it.crops = it.crops.map((c, k) => c ?? (b ? (face ? faceFromBody(b) : handFromBody(b, SIDES[k])) : null));
  }
  const pieces = items.flatMap((it, n) => slots.filter((k) => it.crops[k]).map((k) => ({ picture: it.picture, box: it.crops[k], n, k })));
  const read = await topDown(part, pieces);
  return items.map((it, n) => {
    const mine = pieces.map((p, i) => ({ ...p, read: read[i] })).filter((p) => p.n === n), found = it.body ? { body: it.body } : {};
    if (face) found.face = mine[0] ? { ...mine[0].read, layout: part.layout } : null;
    else found.hands = mine.map(({ k, read: r }) => ({ ...r, layout: part.layout, label: LABEL[k], score: sureness(r.seen), side: k }));
    return found;
  });
}

const inPicture = ([W, H], box = [0, 0, 1, 1]) => (part) => part && { ...part, image: part.image.map(([x, y]) => [box[0] + (x / W) * box[2], box[1] + (y / H) * box[3], 0]) };
// what a task answers, its points in the picture
function answerOf(found, size, box) {
  const at = inPicture(size, box), body = found.body && at({ ...asMediaPipe(found.body), layout: 'mp_body33' });
  const all = { body, face: at(found.face) ?? null, hands: (found.hands ?? []).map(at) };
  return job.task === 'pose' ? (found.face || found.hands ? all : { body }) : job.task === 'face' ? { face: all.face } : { hands: all.hands };
}
// what each camera's frame holds, and what each camera holds now kept (a body not needed this frame is kept from
// before, to place the person's crop when it is)
async function detected(items) {
  for (const it of items) it.last = job.last.get(it.cam) ?? {};
  const all = await findAll(items);
  all.forEach((found, n) => job.last.set(items[n].cam, { body: found.body ?? items[n].last.body, face: found.face, hands: [0, 1].map((k) => found.hands?.find((h) => h.side === k)) }));
  return all;
}

async function load({ task, model, body = 'rtmpose-m-body17', prefer = 'GPU' }) {
  job = null; delegate = prefer === 'CPU' ? 'CPU' : 'GPU';
  await runtime();
  const own = MODELS[model], partModel = own.layout === 'face106' || own.layout === 'hand21';
  const pose = partModel && !body ? null : await session(partModel ? body : model, prefer);
  job = { task, last: new Map(), pose, part: partModel ? await session(model, prefer) : null, detector: pose && !pose.oneStage ? await session('rtmdet-nano-person', prefer) : null };
  gpu = null; if (delegate === 'GPU') await gpuReady();
  const info = gpu?.device.adapterInfo;
  postMessage({ kind: 'ready', delegate, renderer: info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') : '' });
}
// the newest frame of each camera waiting, read together
async function framesIn(frames) {
  const started = performance.now(), items = frames.map(({ frame, boxes = {}, cam, time }) => ({ picture: frame, size: [frame.displayWidth, frame.displayHeight], boxes, cam, time }));
  try {
    const all = await detected(items), inference = performance.now() - started;
    all.forEach((found, n) => postMessage({ kind: 'found', cam: items[n].cam, time: items[n].time, found: { ...answerOf(found, items[n].size), size: items[n].size }, inference }));
  } catch (e) { for (const { cam } of frames) postMessage({ kind: 'error', cam, message: e.message }); } finally { frames.forEach((f) => f.frame.close()); }
}
// (a kept crop is read on its own: what was tracked before is no guide to it)
async function read({ bitmap, box, ...rest }) {
  const size = [bitmap.width, bitmap.height];
  const found = await findAll([{ picture: bitmap, size, boxes: {}, last: {} }]).then(([f]) => answerOf(f, size, box), () => null).finally(() => bitmap.close());
  postMessage({ kind: 'read', found, ...rest });
}
// (frames that arrive while others are read wait, the newest of each camera, an older one skipped; reads wait in turn.
// An idle worker waits up to GATHER ms for the frames of the moment of every camera heard from in the last s, so they
// are read together)
const waiting = new Map(), reads = [], heard = new Map(), GATHER = 8;
let busy = false;
async function next() {
  if (busy || !job || (!waiting.size && !reads.length)) return;
  busy = true;
  const frames = [...waiting.values()]; waiting.clear();
  try { await (frames.length ? framesIn(frames) : read(reads.shift())); } finally { busy = false; next(); }
}
onmessage = ({ data }) => {
  if (data.kind === 'load') { load(data).then(next, (e) => postMessage({ kind: e.fallback ? 'fallback' : 'error', message: e.message })); return; }
  if (data.kind === 'read') { reads.push(data); next(); return; }
  const older = waiting.get(data.cam);
  if (older) { older.frame.close(); postMessage({ kind: 'skipped', cam: data.cam }); }
  waiting.set(data.cam, data); heard.set(data.cam, performance.now());
  const live = [...heard.values()].filter((t) => performance.now() - t < 1000).length;
  if (waiting.size < live) setTimeout(next, GATHER); else next();
};
