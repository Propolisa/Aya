// One of MediaPipe's landmarkers in a worker (the Pose Landmarker, or the Hand or Face Landmarker beside it in another,
// so they run at once), on the GPU (WebGL2 on an OffscreenCanvas) where it can: each frame sent ({ frame: VideoFrame, time: s })
// answered with what it found, the body's points, the hands' or the face's with its blend shapes. A frame's `boxes.face`
// ([x, y, width, height], 0 to 1) has the face read from that part of it, as a face across a room is too small to find.
// Loaded `still`, it reads single pictures instead: crops of frames a calibration kept, read again with more care.
import { FilesetResolver, PoseLandmarker, HandLandmarker, FaceLandmarker } from '@mediapipe/tasks-vision';

const BASE = '/api/mocap';
// (the last frame's stamp, ms, and how far stamps are shifted from frames' times: a video read again from its start
// goes on one frame after the last, its frames' spacing kept, as a tracker wants)
let task = null, kind = '', last = -1, shift = 0, renderer = '';

// (each task takes the WASM module's factory and clears it; an ES module is imported once, so it is handed back each time)
const factory = import(/* @vite-ignore */ `${BASE}/wasm/vision_wasm_module_internal.js`).then((m) => m.default);
// a canvas whose WebGL2 context asks for the fast GPU, made before MediaPipe asks for it so MediaPipe takes that one (a
// context of its own would take the default, on a laptop maybe the other GPU from every other worker's), and which GPU it got
function highPerformance() {
  const canvas = new OffscreenCanvas(1, 1), gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }), info = gl?.getExtension('WEBGL_debug_renderer_info');
  renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  return canvas;
}
async function made(Task, model, options, prefer, runningMode) {
  const files = await FilesetResolver.forVisionTasks(`${BASE}/wasm`, true);
  const make = async (delegate) => { self.ModuleFactory ??= await factory; return Task.createFromOptions(files, { baseOptions: { modelAssetPath: `${BASE}/models/${model}`, delegate }, runningMode, canvas: highPerformance(), ...options }); };
  if (prefer === 'CPU') return { task: await make('CPU'), delegate: 'CPU' };
  try { return { task: await make('GPU'), delegate: 'GPU' }; } catch { return { task: await make('CPU'), delegate: 'CPU' }; }
}
async function load({ task: asked, model = 'full', hands = 2, prefer = 'GPU', still = false }) {
  task?.task.close(); task = null; kind = asked; last = -1; shift = 0; held = null; missed = 0;
  const mode = still ? 'IMAGE' : 'VIDEO';
  task = asked === 'pose' ? await made(PoseLandmarker, `pose_landmarker_${model}.task`, { numPoses: 1 }, prefer, mode)
    : asked === 'face' ? await made(FaceLandmarker, 'face_landmarker.task', { numFaces: 1, outputFaceBlendshapes: !still }, prefer, mode)
    : await made(HandLandmarker, 'hand_landmarker.task', { numHands: hands, minTrackingConfidence: 0.3 }, prefer, mode);
  postMessage({ kind: 'ready', delegate: task.delegate, renderer });
}
// (points in a box of the picture, 0 to 1, put back in the whole of it)
const points = (list, [x, y, w, h] = [0, 0, 1, 1]) => list.map((p) => [x + p.x * w, y + p.y * h, (p.z ?? 0) * w]);
// the part of a frame a box covers ([x, y, width, height], 0 to 1), in the frame's coded pixels (a camera scaled down
// shows fewer pixels than it codes) on even ones as the frame's format wants, and that box as it came out
function cropped(frame, box) {
  const { x: X, y: Y, width: W, height: H } = frame.visibleRect, even = (v) => 2 * Math.round(v / 2);
  const x = Math.max(0, even(box[0] * W)), y = Math.max(0, even(box[1] * H)), w = Math.min(W - x, even(box[2] * W)), h = Math.min(H - y, even(box[3] * H));
  return !(w >= 16 && h >= 16) ? null : { frame: new VideoFrame(frame, { visibleRect: { x: X + x, y: Y + y, width: w, height: h }, displayWidth: w, displayHeight: h }), box: [x / W, y / H, w / W, h / H] };
}
// The crop the face is tracked in. The tracker carries the face's place from one picture to the next, so the crop is
// held while the head stays well inside it, kept when a frame has no body, and left for the whole frame only after
// MISSES frames in a row miss the face in it, and then for one frame of every MISSES + 1
const MISSES = 3;
let held = null, missed = 0;
const middle = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
const within = (a, b) => [0, 1].every((c) => Math.abs(middle(a)[c] - middle(b)[c]) < b[c + 2] / 4) && a[2] / b[2] > 0.8 && a[2] / b[2] < 1.25;
function faceBox(want) {
  if (want && !(held && within(want, held))) held = want;
  return missed % (MISSES + 1) === MISSES ? null : held;
}
function detect({ frame, time, boxes }) {
  const ms = Math.round(time * 1000);
  if (ms + shift <= last) shift = last + 33 - ms;
  const box = kind === 'face' && faceBox(boxes?.face);
  const started = performance.now(), at = last = ms + shift, crop = box ? cropped(frame, box) : null;
  try {
    const r = task.task.detectForVideo(crop?.frame ?? frame, at);
    if (kind === 'face') missed = r.faceLandmarks?.[0] ? 0 : missed + 1;
    const face = r.faceLandmarks?.[0], found = kind === 'pose'
      ? { body: r.worldLandmarks[0] ? { world: points(r.worldLandmarks[0]), image: points(r.landmarks[0]), seen: r.landmarks[0].map((l) => l.visibility ?? 1) } : null, size: [frame.displayWidth, frame.displayHeight] }
      : kind === 'face' ? { face: face ? { image: crop ? points(face, crop.box) : points(face), shapes: Object.fromEntries((r.faceBlendshapes?.[0]?.categories ?? []).map((c) => [c.categoryName, c.score])) } : null, size: [frame.displayWidth, frame.displayHeight] }
      : { hands: r.worldLandmarks.map((w, i) => ({ world: points(w), image: points(r.landmarks[i]), label: r.handedness[i]?.[0]?.categoryName, score: 1 })) };
    postMessage({ kind: 'found', found, inference: performance.now() - started });
  } finally { frame.close(); crop?.frame.close(); }
}

// A kept crop read again ({ bitmap, box: [x, y, width, height] of its frame, 0 to 1 }): the pose averaged over the crop as
// it is, mirrored, a little smaller and a little shifted (each read mapped back, a mirrored one's sides swapped), the face
// as it is; answered with the points in the frame's terms
const VARIANTS = [{ flip: 1, s: 1, dx: 0, dy: 0 }, { flip: -1, s: 1, dx: 0, dy: 0 }, { flip: 1, s: 0.9, dx: 0, dy: 0 }, { flip: 1, s: 1, dx: 0.04, dy: 0.03 }];
// each Pose Landmarker point's twin on the other side
const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
function read({ bitmap, box, ...rest }) {
  const { width: W, height: H } = bitmap, canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d'), reads = [];
  for (const v of kind === 'pose' ? VARIANTS : VARIANTS.slice(0, 1)) {
    const a = v.flip * v.s, e = W / 2 + v.dx * W - a * W / 2, f = H / 2 + v.dy * H - v.s * H / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.setTransform(a, 0, 0, v.s, e, f); ctx.drawImage(bitmap, 0, 0);
    const r = task.task.detect(canvas.transferToImageBitmap()), image = (kind === 'pose' ? r.landmarks : r.faceLandmarks)[0];
    if (!image) continue;
    const back = (p) => [box[0] + box[2] * (p.x * W - e) / (a * W), box[1] + box[3] * (p.y * H - f) / (v.s * H), p.z ?? 0], side = (j) => (v.flip < 0 ? MIRROR[j] : j);
    reads.push(kind === 'pose' ? { image: image.map((_, j) => back(image[side(j)])), world: r.worldLandmarks[0].map((_, j) => { const p = r.worldLandmarks[0][side(j)]; return [v.flip * p.x, p.y, p.z]; }), seen: image.map((_, j) => image[side(j)].visibility ?? 1) } : { image: image.map(back) });
  }
  bitmap.close();
  const mean = (list, j, w) => [0, 1, 2].map((c) => list.reduce((s, x, n) => s + x[j][c] * w[n], 0) / Math.max(1e-9, w.reduce((s, x) => s + x, 0)));
  const found = !reads.length ? null : kind === 'face' ? { face: reads[0] } : { body: { image: reads[0].image.map((_, j) => mean(reads.map((r) => r.image), j, reads.map((r) => r.seen[j]))),
    world: reads[0].world.map((_, j) => mean(reads.map((r) => r.world), j, reads.map((r) => r.seen[j]))), seen: reads[0].seen.map((_, j) => reads.reduce((s, r) => s + r.seen[j], 0) / reads.length) } };
  postMessage({ kind: 'read', found, ...rest });
}
onmessage = ({ data }) => {
  if (data.kind === 'load') load(data).catch((e) => postMessage({ kind: 'error', message: e.message }));
  else if (data.kind === 'read') { try { read(data); } catch { data.bitmap.close(); postMessage({ kind: 'read', found: null, ...data, bitmap: undefined, box: undefined }); } }
  else if (data.kind === 'frame') { waiting?.frame.close(); if (waiting) postMessage({ kind: 'skipped' }); waiting = data; setTimeout(next); }
};
// (frames that arrive while one is read wait as one: the newest, the older skipped, so a stall never builds a queue)
let waiting = null;
function next() {
  const data = waiting; waiting = null;
  if (!data) return;
  if (!task) { data.frame.close(); postMessage({ kind: 'skipped' }); return; }
  // (a frame that fails is answered all the same, so whoever sent it sends the next)
  try { detect(data); } catch (e) { postMessage({ kind: 'error', message: e.message }); }
}
