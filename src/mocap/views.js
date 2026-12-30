// The cameras beside the main one when the Mocap workspace runs several: each its own stream, video and Pose Landmarker
// worker, its newest samples kept for the main camera's to be matched with by time. With a rig calibrated for them the
// main camera's body is placed from every camera's (triangulate.js); while one is calibrated, what each camera sees is
// gathered for it, a few frames a second kept as crops and read again offline, and the rig solved in a worker
// (calibrate.js). Which cameras and their rig are kept on this device; kept frames live only in memory, closed once read.
import { markRaw, reactive, watch } from 'vue';
import { prefJson, setPref } from '@/store/device.js';
import { fuse, rebase, around, sampleAround } from './triangulate.js';
import { clockOf, stepped, refit, WINDOW } from './sync.js';
import { cropOf, autoHeight, setHeight, highest } from './resolution.js';
import { phones, phoneStream } from './phones.js';
import { sideWorker, capture, joinRecording } from './capture.js';
import { headBox } from './crops.js';
import { sceneOf, personBox, greyOf, W as SCENE_W, H as SCENE_H } from './scene.js';
import { looked, aside, seen as seenMoving, sheetsPlaced, watchAfresh } from './moved.js';
import { looked as roomLooked, sightings, held, landmarksFrom, landmarksText } from './landmarks.js';

const KEY = 'aya:mocap-cameras';
// (s a calibration gathers for, the spots it asks the person to stop at, frames a second each camera keeps for the
// offline pass and the most kept in all; the side of a kept body's and head's crop, px; s a camera last saw the body
// within and still sees it; s between light checks and Auto's choices)
export const SECONDS = 20, STOPS = 5;
const KEEP = 3, MOST_KEPT = 240, CROP = 384, HEAD = 192, SEES = 0.5, LOOK = 1, AUTO = 2;
// (grabs a calibration looks for marker sheets in, and s between looks for them otherwise)
const GRABS = 5, SHEET_LOOK = 3;

// the cameras picked beside the main one (by id), the rig calibrated for them and the person's height (m), which makes the rig metres; `views` those live now ({ id, label,
// video, latest }); `seen` each live camera's { sees, fps }; `light` each one's { brightness, sharpness }; a
// calibration's `stage` (capturing, reading, solving), its `progress` (0 to 1), `prompt`, `coverage` so far and `result`;
// `sheets` the marker sheets each camera sees ({ id, corners in picture fractions })
export const several = reactive({ picked: [], rig: null, height: 1.7, ...prefJson(KEY, {}), views: [], seen: {}, light: {}, sheets: {}, status: '', stage: '', progress: 0, prompt: '', coverage: [], result: null });
const keep = () => setPref(KEY, { picked: several.picked, rig: several.rig, height: several.height });
export const setPersonHeight = (m) => { several.height = m; keep(); };
export const landmarker = (onmessage) => Object.assign(new Worker(new URL('./landmarker.worker.js', import.meta.url), { type: 'module' }), { onmessage });

let main = { id: '', label: '', video: null }, auto = false;
const opened = new Map();
// the cameras to pick from: the webcams and each phone connected
// (a camera's device renamed there: its view named so too)
watch(() => phones.list.map((p) => p.name), () => {
  for (const p of phones.list) { const shown = several.views.find((v) => v.id === p.id), view = opened.get(p.id); if (shown) shown.label = p.name; if (view) view.label = p.name; }
});
export const camerasOf = (capture) => [...capture.cameras, ...phones.list.filter((p) => p.state === 'connected').map((p) => ({ id: p.id, label: p.name, phone: true }))];
const trackOf = (video) => video?.srcObject?.getVideoTracks()[0];

// a camera's sample noted: whether it sees the body, how many it gives a second, and with Auto its resolution fitted,
// never while it records (a recorder's H.264 can't follow a change of size: the rest of its video came out garbled)
const counts = new Map();
function noted(id, sample, video, fingers = false) {
  const now = sample.captured, c = counts.get(id) ?? counts.set(id, { at: now, count: 0, last: -Infinity, fitted: now }).get(id), s = (several.seen[id] ??= { sees: false, fps: 0 });
  if (sample.body) c.last = now;
  const sees = now - c.last < SEES * 1000; if (s.sees !== sees) s.sees = sees;
  c.count++; if (now - c.at > 1000) { s.fps = Math.round(c.count * 1000 / (now - c.at)); c.at = now; c.count = 0; }
  const track = trackOf(video);
  if (auto && !gathering && !capture.recording && track && sample.body && now - c.fitted > AUTO * 1000) { c.fitted = now; setHeight(track, autoHeight(cropOf(sample), track.getSettings().height, { fingers })); }
}
async function open(id, label, { resolution }) {
  const [width, height] = resolution === 'auto' ? [1280, 720] : resolution.split('x').map(Number);
  const stream = phoneStream(id)?.clone() ?? await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: width }, height: { ideal: height } }, audio: false });
  const video = markRaw(Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream }));
  const view = { id, label, video, stream, recent: [], busy: false };
  view.worker = sideWorker(({ data }) => {
    if (data.kind === 'error') several.status = `${label}: ${data.message}`;
    if (data.kind === 'ready') return;
    view.busy = false;
    if (data.kind !== 'found') return;
    const sent = data.captured ?? view.sent, sample = markRaw({ captured: sent, time: sent / 1000, body: data.found.body, hands: data.found.hands ?? [], size: data.found.size });
    view.recent.push(sample); while (view.recent[0].time < sample.time - WINDOW) view.recent.shift();
    noted(id, sample, video); shown(id).latest = sample;
    if (gathering) gathered(id, sample);
  });
  opened.set(id, view); several.views.push({ id, label, video, latest: null }); failed.delete(id);
  await video.play();
  joinRecording({ id, stream });
  // (the newest frame goes as soon as the worker is free)
  const each = (now, meta) => {
    if (opened.get(id) !== view) return;
    if (!view.busy && !resting()) { view.busy = true; view.sent = meta.captureTime ?? now; const frame = new VideoFrame(video, { timestamp: Math.round(view.sent * 1000) }); view.worker.postMessage({ kind: 'frame', frame, time: view.sent / 1000 }, [frame]); }
    video.requestVideoFrameCallback(each);
  };
  video.requestVideoFrameCallback(each);
}
const shown = (id) => several.views.find((v) => v.id === id);
// (live reading rests while a calibration reads its kept frames again or a video is read, leaving them the GPU)
export const resting = () => several.stage === 'reading' || capture.source === 'clip';
function close(id) {
  const view = opened.get(id); if (!view) return;
  opened.delete(id); view.worker.terminate(); view.stream.getTracks().forEach((t) => t.stop()); view.video.srcObject = null;
  several.views.splice(several.views.findIndex((v) => v.id === id), 1); delete several.seen[id]; delete several.light[id]; delete several.sheets[id]; counts.delete(id);
}

// The picked cameras opened beside the main one (`capture`: its camera, resolution, model and delegate; `video` the main
// camera's), the rest closed
let looking = 0;
let synced = null;
export async function syncViews(capture, video = main.video) {
  synced = capture;
  main = { id: capture.camera, label: capture.cameras.find((c) => c.id === capture.camera)?.label ?? 'Main camera', video }; auto = capture.resolution === 'auto';
  const cameras = camerasOf(capture), wanted = several.picked.filter((id) => id !== main.id && cameras.some((c) => c.id === id));
  for (const id of [...opened.keys()]) if (!wanted.includes(id)) close(id);
  looking ||= setInterval(look, LOOK * 1000);
  await Promise.all(wanted.filter((id) => !opened.has(id)).map((id) => open(id, cameras.find((c) => c.id === id).label, capture)
    .catch((e) => { close(id); failed.set(id, e.message); several.status = `${cameras.find((c) => c.id === id).label}: ${e.message}`; })));
}
// the cameras picked beside the main one that are not open, each { id, label, why }
const failed = new Map();
export const unopened = () => several.picked.filter((id) => id !== main.id && !opened.has(id)).map((id) => {
  const cam = camerasOf(capture).find((c) => c.id === id), phone = phones.list.find((p) => p.id === id);
  return { id, label: cam?.label ?? phone?.name ?? 'A camera', why: failed.get(id) ?? (cam ? 'not open yet' : 'not connected') };
});
// (a phone is picked as it connects, and dropped as it leaves)
watch(() => phones.list.map((p) => p.state).join(), () => { phones.list.forEach((p) => pick(p.id, p.state === 'connected')); if (synced?.source === 'camera') syncViews(synced); });
export function closeViews() { mains = []; for (const id of [...opened.keys()]) close(id); clearInterval(looking); looking = 0; several.seen = {}; several.light = {}; several.sheets = {}; counts.clear(); stopCalibrating(); finder?.terminate(); finder = null; }
export function pick(id, on) { several.picked = on ? [...new Set([...several.picked, id])] : several.picked.filter((p) => p !== id); keep(); }
export function forget() { several.rig = null; several.result = null; watchAfresh(); keep(); }
// the cameras live now, the main one first: { id, label, video, latest sample }
const live = () => [{ ...main, latest: lastMain }, ...[...opened.values()].map((v) => ({ id: v.id, label: v.label, video: v.video, latest: v.recent.at(-1) }))];
let lastMain = null;

// ---- light: each camera's picture round the person, measured for how bright (0 to 1) and how sharp it is (its edges'
// strength, the picture's brightness aside)
const LIT = 64, lightCanvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(LIT, LIT) : null;
let looks = 0;
function look() {
  if (gathering || !opened.size) return;
  if (looks++ % SHEET_LOOK === 0) {
    for (const { id, video, latest } of live()) if (video?.videoWidth && !pending.has(id)) { pending.add(id); find(video, personBox(latest)).then((found) => { pending.delete(id); if (found) { several.sheets[id] = found.markers; corners.set(id, found.features); } }); }
    mapRoom();
    // (a sheet put down or moved since calibrating is placed once two placed cameras see it)
    const places = several.rig && sheetsPlaced(several.rig.sheets?.places ?? [], several.sheets, several.rig.cameras);
    if (places) { several.rig = { ...several.rig, sheets: { ...several.rig.sheets, places } }; keep(); }
  }
  for (const { id, label, video, latest } of live()) lookAround(id, label, video, latest);
  for (const { id, video, latest } of live()) {
    if (!video?.videoWidth) continue;
    const body = squareOf(latest?.body?.image.filter((_, j) => latest.body.seen[j] > 0.5), video, 1.1), [sx, sy, side] = body ?? [0, 0, Math.min(video.videoWidth, video.videoHeight)];
    const ctx = lightCanvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(video, sx, sy, side, side, 0, 0, LIT, LIT);
    const px = ctx.getImageData(0, 0, LIT, LIT).data, luma = Float32Array.from({ length: LIT * LIT }, (_, i) => (0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]) / 255);
    const brightness = luma.reduce((a, v) => a + v, 0) / luma.length;
    let edges = 0;
    for (let y = 1; y < LIT - 1; y++) for (let x = 1; x < LIT - 1; x++) { const i = y * LIT + x; edges += Math.abs(4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - LIT] - luma[i + LIT]); }
    several.light[id] = { brightness: +brightness.toFixed(2), sharpness: body ? +(edges / (LIT - 2) ** 2 / Math.max(0.05, brightness)).toFixed(3) : null };
  }
}
// ---- moves: each calibrated camera's view of its room, the person masked out, kept with the rig and compared each look
// (moved.js); a camera placed again is put back in the rig
const sceneCanvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(SCENE_W, SCENE_H) : null;
function lookAround(id, label, video, latest) {
  const cam = several.rig?.cameras.find((c) => c.id === id);
  if (!cam || !video?.videoWidth || !sceneCanvas) return;
  const grey = greyOf(video, sceneCanvas);
  looked(id, label, sceneOf(grey, personBox(latest)), cam, { keep: (scene) => setCamera(id, { ...cam, scene, picture: pictureOf(video) }, false), place: (placed) => setCamera(id, { ...placed, picture: pictureOf(video) }), sheets: sheetsSeen(id), marks: sighted.get(id) });
  sighted.delete(id);
}
// a small picture of what a camera sees, kept as it is placed, so a camera moved can be lined up with it again
const PICTURE = 480;
function pictureOf(video) {
  const c = document.createElement('canvas'); c.width = PICTURE; c.height = Math.round(PICTURE * video.videoHeight / video.videoWidth);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.6);
}

// ---- landmarks: the corners each camera finds, mapped where the cameras standing still agree on them (landmarks.js),
// kept with the rig; each camera's sightings of them go to moved.js once a round
const corners = new Map(), sighted = new Map();
let marks = null, marksOf = null;
function mapRoom() {
  if (!several.rig) { marks = null; return; }
  if (marksOf !== several.rig.at) { marks = landmarksFrom(several.rig.landmarks); marksOf = several.rig.at; }
  const views = several.rig.cameras.flatMap((cam) => (corners.has(cam.id) ? [{ id: cam.id, cam, features: corners.get(cam.id) }] : []));
  corners.clear();
  if (!views.length) return;
  const still = views.filter((v) => !aside(v.id)), result = roomLooked(marks, still), was = marks.filter(held).length;
  marks = result.marks;
  for (const v of views) sighted.set(v.id, (aside(v.id) ? sightings(marks.filter(held), [v])[v.id] : result.seen[v.id]).filter((s) => held(s.mark)));
  if (marks.filter(held).length !== was) { several.rig = { ...several.rig, landmarks: landmarksText(marks) }; keep(); }
}
// (`placedAgain`: its place changed, not only what it keeps of its room)
const setCamera = (id, cam, placedAgain = true) => { if (placedAgain) placements++; several.rig = { ...several.rig, cameras: several.rig.cameras.map((c) => (c.id === id ? cam : c)) }; keep(); };
// the known marker sheets a camera sees: each { corners in the rig, at: in its picture }
function sheetsSeen(id) {
  const places = several.rig?.sheets?.places ?? [];
  return (several.sheets[id] ?? []).flatMap((m) => { const p = places.find((q) => q.id === m.id); return p ? [{ corners: p.corners, at: m.corners }] : []; });
}

// ---- marker sheets: a camera's whole picture looked over in a worker (markers.worker.js), answered with what it
// found, or null where the frame could not be had
let finder = null, finding = 0;
const replies = new Map(), pending = new Set();
// (a look that fails or takes longer than LATE s finds nothing, so a calibration never waits on it)
const LATE = 5;
async function find(video, mask) {
  finder ??= Object.assign(new Worker(new URL('./markers.worker.js', import.meta.url), { type: 'module' }), {
    onmessage: ({ data }) => { replies.get(data.n)?.(data); replies.delete(data.n); },
    onerror: (e) => { e.preventDefault(); replies.forEach((done) => done(null)); replies.clear(); finder?.terminate(); finder = null; },
  });
  const n = ++finding, bitmap = await createImageBitmap(video).catch(() => null);
  if (!bitmap || !finder) { bitmap?.close(); return null; }
  return new Promise((done) => { replies.set(n, done); finder.postMessage({ bitmap, n, mask }, [bitmap]); setTimeout(() => { if (replies.delete(n)) done(null); }, LATE * 1000); });
}
// a square round picture points (0 to 1), `room` times their extent, in the video's px: [x, y, side]; null for none
// the face's square in px ([x, y, side]) as the live face reads it (crops.js headBox)
const headSquare = (body, video) => { const b = headBox(body, [video.videoWidth, video.videoHeight]); return b && [b[0] * video.videoWidth, b[1] * video.videoHeight, b[2] * video.videoWidth].map(Math.round); };
function squareOf(points, video, room) {
  if (!points?.length) return null;
  const W = video.videoWidth, H = video.videoHeight, xs = points.map((p) => p[0] * W), ys = points.map((p) => p[1] * H);
  const side = room * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 16);
  return [(Math.max(...xs) + Math.min(...xs) - side) / 2, (Math.max(...ys) + Math.min(...ys) - side) / 2, side].map(Math.round);
}

// the rig's cameras for the main one and the live views, in that order (null for one it has not calibrated, or at
// another shape of picture), placed from the main one, and its floor
// (`all`: aside ones too; `stored`: those in the rig's own axes, as a moved camera is placed again in them)
function rigFor(samples) {
  const ids = [main.id, ...opened.keys()], at = several.rig?.cameras.findIndex((c) => c.id === main.id) ?? -1;
  if (at < 0) return null;
  const placed = rebase(several.rig, at), fits = (c, k) => c && (!samples[k]?.size || Math.abs(samples[k].size[0] / samples[k].size[1] - c.aspect) < 0.01);
  const all = ids.map((id, k) => { const c = placed.cameras.find((p) => p.id === id); return fits(c, k) ? c : null; });
  const stored = ids.map((id, k) => { const c = several.rig.cameras.find((p) => p.id === id); return fits(c, k) ? c : null; });
  return { floor: placed.floor, ids, all, stored, cameras: all.map((c, k) => (aside(ids[k]) ? null : c)) };
}

// (the main camera's samples over the last WINDOW s, the side cameras' clocks fitted to them)
let mains = [];
// a camera's offset at a moment: the calibrated one, kept in step with the main camera's (sync.js)
function offsetOf(view, main, cam, t, mains) {
  if (!cam || !main) return cam?.offset ?? 0;
  if (view.clock?.base !== (cam.offset ?? 0)) view.clock = clockOf(cam.offset ?? 0);
  refit(view.clock, t, mains, view.recent.filter((s) => s.time > t - WINDOW && s.time < t + 1), [main, cam]);
  return stepped(view.clock, t);
}
// The main camera's sample placed from the other cameras' (`sides`: each { recent: its samples by time, clock }) at its
// moment, each read at its own clock, with `rig` ({ cameras: the main one's first, floor }); `mains` the main camera's
// samples so far, which keep the clocks in step
export function placed(sample, sides, rig, mains) {
  const t = sample.time;
  mains.push({ time: t, body: sample.body }); while (mains[0].time < t - WINDOW) mains.shift();
  if (!rig) return sample;
  const all = rig.all ?? rig.cameras, others = sides.map((v, k) => sampleAround(around(v.recent, t + offsetOf(v, all[0], all[k + 1], t, mains))));
  if (rig.stored) seenMoving(rig.ids, [sample, ...others], rig.stored);
  if (!rig.cameras[0]) return sample;
  const both = [sample, ...others].map((s, k) => [s, rig.cameras[k]]).filter(([, c], k) => c || k === 0);
  return fuse(both.map(([s]) => s), { cameras: both.map(([, c]) => c), floor: rig.floor });
}
// The main camera's sample matched with the views' at its moment (each read at its own clock): noted, gathered while
// calibrating, and its body placed from every calibrated camera that sees it
export function matched(sample, fingers) {
  noted(main.id, sample, main.video, fingers); lastMain = sample;
  if (gathering) gathered(main.id, sample);
  if (!opened.size) return sample;
  const sides = [...opened.values()];
  return placed(sample, sides, rigFor([sample, ...sides.map((v) => v.recent.at(-1))]), mains);
}
// what recording keeps beside the main camera's video: each camera beside it ({ id, stream }) and the rig placing them,
// in that order, from the main one (null where none is calibrated)
export const recordedBeside = () => {
  const sides = [...opened.values()], rig = rigFor([lastMain, ...sides.map((v) => v.recent.at(-1))]);
  return { sides: sides.map(({ id, stream }) => ({ id, stream })), rig: rig?.cameras[0] ? { floor: rig.floor, cameras: rig.cameras } : null };
};
// this device's rig for a take's cameras by id (by their place in it where none is known), the main one first, placed
// from it: null where it has not calibrated the main one
export function rigOf(ids) {
  const r = several.rig, k = ids.map((id, n) => (id ? r?.cameras.findIndex((c) => c.id === id) : n));
  if (!r?.cameras[k[0]]) return null;
  const placed = rebase(r, k[0]);
  return { floor: placed.floor, cameras: k.map((i) => placed.cameras[i] ?? null) };
}
// what tells one rig from another as a take records: the calibration, cameras placed again since, and those set aside
let placements = 0;
export const rigKey = () => `${several.rig?.at}|${placements}|${several.rig?.cameras.filter((c) => aside(c.id)).map((c) => c.id).join()}`;

// ---- A calibration: for SECONDS each camera's samples gathered at its highest mode while the person stops at STOPS
// spots arms out and walks and turns between them, a few frames a second kept as crops round the person; then the crops
// read again offline (the heavy pose model, its reads averaged over small changes, and the face), and the rig solved
// from everything in a worker, kept unless poor
let gathering = null;
const PROMPTS = { still: (n) => `Stand still, arms out (spot ${n} of ${STOPS})`, walk: 'Walk to another spot, turning a quarter', sheets: 'The sheets place the cameras. Walk through to refine, or wait.' };
// whether the sheets each camera sees link them all, each camera sharing one with another
const linked = (ids) => ids.length > 1 && ids.every((id) => ids.some((other) => other !== id && several.sheets[id]?.some((m) => several.sheets[other]?.some((n) => n.id === m.id))));
export function startCalibrating() {
  stopCalibrating();
  const cams = live(), still = { task: 'pose', model: 'heavy', still: true }, g = { cameras: cams.map(({ id, label }) => ({ id, label })), ids: cams.map((c) => c.id), videos: cams.map((c) => c.video), tracks: cams.map(() => []), sizes: [], kept: [], grabs: cams.map(() => []), grabbing: [], took: [], started: performance.now() };
  g.heights = g.videos.map((v) => trackOf(v)?.getSettings().height);
  g.videos.forEach((v) => { const track = trackOf(v); if (track) setHeight(track, highest(track)); });
  g.readers = [still, { task: 'face', still: true }].map((load) => { const w = landmarker(null); w.ready = new Promise((done, fail) => { w.onmessage = ({ data }) => (data.kind === 'ready' ? done() : data.kind === 'error' && fail(new Error(data.message))); }); w.postMessage({ kind: 'load', ...load }); return w; });
  g.keeping = setInterval(() => keepFrames(g), 1000 / KEEP); g.ticking = setInterval(() => tick(g), 100);
  gathering = g;
  Object.assign(several, { stage: 'capturing', progress: 0, prompt: PROMPTS.still(1), coverage: cams.map(() => 0), result: null });
}
function ended(g) {
  clearInterval(g.keeping); clearInterval(g.ticking);
  g.videos.forEach((v, k) => { const track = trackOf(v); if (track && g.heights[k]) setHeight(track, g.heights[k]); });
  if (gathering === g) gathering = null;
}
export function stopCalibrating() {
  for (const g of new Set([gathering, solving])) {
    if (!g) continue;
    ended(g); g.kept.forEach((f) => { f.body.close(); f.head?.close(); }); g.kept = []; g.readers?.forEach((w) => w.terminate()); g.solver?.terminate();
  }
  solving = null; Object.assign(several, { stage: '', progress: 0, prompt: '' });
}
function gathered(id, sample) {
  const g = gathering, k = g.ids.indexOf(id); if (k < 0) return;
  g.sizes[k] ??= sample.size; g.tracks[k].push({ time: sample.captured / 1000, body: sample.body ?? null });
}
function tick(g) {
  const t = (performance.now() - g.started) / 1000, stop = SECONDS / STOPS, n = Math.min(STOPS - 1, Math.floor(t / stop));
  several.progress = Math.min(1, t / SECONDS);
  several.prompt = !g.tracks.some((list) => list.some((s) => s.body)) && linked(g.ids) ? PROMPTS.sheets : t % stop < stop / 2 || n === STOPS - 1 ? PROMPTS.still(n + 1) : PROMPTS.walk;
  several.coverage = g.tracks.map((list) => (list.length ? list.filter((s) => s.body).length / list.length : 0));
  if (g.grabbing.length < Math.min(GRABS, Math.floor(t / SECONDS * GRABS + 0.5))) g.grabbing.push(grab(g));
  if (t >= SECONDS) read(g);
}
// each camera's whole picture, at its highest mode, looked over for marker sheets
function grab(g) {
  return Promise.all(g.videos.map(async (video, k) => {
    const found = video?.videoWidth ? await find(video) : null;
    if (!found) return;
    g.grabs[k].push(found.markers); g.took.push(found.took); several.sheets[g.ids[k]] = found.markers;
  }));
}
// each camera's next frame kept as crops round the person's body and head, as its newest sample has them
function keepFrames(g) {
  g.videos.forEach((video, k) => {
    const body = g.tracks[k].at(-1)?.body;
    if (!video?.videoWidth || !body || g.kept.length >= MOST_KEPT) return;
    video.requestVideoFrameCallback(async (now, meta) => {
      const time = (meta.captureTime ?? now) / 1000, seen = body.image.filter((_, j) => body.seen[j] > 0.5), around = squareOf(seen, video, 1.3), head = headSquare(body, video);
      if (!around || gathering !== g) return;
      const crop = ([x, y, side], size) => createImageBitmap(video, x, y, side, side, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
      const boxOf = ([x, y, side]) => [x / video.videoWidth, y / video.videoHeight, side / video.videoWidth, side / video.videoHeight];
      const kept = { k, time, body: await crop(around, CROP), box: boxOf(around), head: head && await crop(head, HEAD), headBox: head && boxOf(head) };
      if (gathering === g) g.kept.push(kept); else { kept.body.close(); kept.head?.close(); }
    });
  });
}
// the kept crops read again, each added to its camera's samples as a sharp one; then the rig solved
let solving = null;
async function read(g) {
  ended(g); solving = g;
  Object.assign(several, { stage: 'reading', progress: 0, prompt: '' });
  try { await Promise.all(g.readers.map((w) => w.ready)); } catch (e) { g.kept.forEach((f) => { f.body.close(); f.head?.close(); }); g.kept = []; several.status = `Offline pass: ${e.message}`; }
  const total = g.kept.length * 2; let done = 0;
  const answers = g.readers.map((w, r) => new Promise((finish) => {
    const found = [];
    w.onmessage = ({ data }) => { if (data.kind !== 'read' || solving !== g) return; found[data.n] = data.found; several.progress = ++done / Math.max(1, total); if (found.filter(() => true).length === g.kept.length) finish(found); };
    if (!g.kept.length) finish(found);
    g.kept.forEach((f, n) => { const bitmap = r ? f.head : f.body; if (bitmap) w.postMessage({ kind: 'read', bitmap, box: r ? f.headBox : f.box, n }, [bitmap]); else w.onmessage({ data: { kind: 'read', n, found: null } }); });
  }));
  const [bodies, faces] = await Promise.all([...answers, Promise.all(g.grabbing)]);
  if (solving !== g) return;
  g.readers.forEach((w) => w.terminate());
  g.kept.forEach((f, n) => { if (bodies[n]?.body) g.tracks[f.k].push({ time: f.time, body: bodies[n].body, ...(faces[n]?.face && { face: faces[n].face }), sharp: true }); });
  g.kept = [];
  g.tracks.forEach((list) => list.sort((a, b) => a.time - b.time));
  Object.assign(several, { stage: 'solving', progress: 0 });
  g.solver = new Worker(new URL('./calibrate.worker.js', import.meta.url), { type: 'module' });
  g.solver.onmessage = ({ data: result }) => {
    g.solver.terminate(); if (solving !== g) return;
    solving = null; Object.assign(several, { result, stage: '', progress: 0 });
    if (result.cameras && result.quality !== 'poor') { several.rig = { ...result, at: new Date().toISOString() }; watchAfresh(); keep(); }
  };
  g.solver.onerror = (e) => { e.preventDefault(); g.solver.onmessage({ data: { cameras: null, error: null, quality: 'poor', hint: `The solve failed: ${e.message}` } }); };
  g.solver.postMessage({ tracks: g.tracks, cameras: g.cameras.map((c, k) => ({ ...c, size: g.sizes[k] ?? [16, 9] })), height: several.height, grabs: g.grabs });
}
