// Capture for the Mocap workspace: the camera (getUserMedia) or a clip played into the landmarker workers (the pose's,
// and the hands' and the face's beside it) one frame at a time, each frame stamped with the video's own time. The camera feeds the live sample the Mocap layer reads; a
// recording keeps the camera's video (MediaRecorder) and its samples; a clip is read frame by frame, every frame
// answered before the next, for the quality a take wants over speed. Cameras picked beside the main one run
// with it (views.js), their bodies placing the main camera's. Body, hands and face each run the engine picked for them
// (engines.js) where the cameras calibrated allow it, else MediaPipe's; MediaPipe's pose always runs on the main camera,
// for the depth one camera gives.
import { reactive, shallowRef } from 'vue';
import { publish, stop as stopFeed } from './feed.js';
import { landmarker, matched, placed, recordedBeside, rigKey, syncViews, closeViews, resting, several, unopened } from './views.js';
import { rigsFromFootage, LOOK } from './footage.js';
import { startOf } from './sync.js';
import { greyOf, W, H } from './scene.js';
import { cropOf, setHeight } from './resolution.js';
import { CHOICES, DEFAULTS, unavailable, isWholeBody } from './engines.js';
import { remoteWorker, whereOf } from './backend.js';
import { withPoints } from './rtmpose.js';
import { headBox } from './crops.js';

export { RESOLUTIONS } from './resolution.js';
// (`crop`: the newest sample's body and hand crops, px, as Auto reads them)
// (`keepVideo`: recording keeps the cameras' videos, so a take can be read again; `engines`: each part's choice by id; `fetching`: models being fetched, by name, { got, total } bytes; `gpus`: the GPU
// each worker runs on, by task; `webgpu` false once RTMPose could not have it)
export const capture = reactive({ source: null, cameras: [], camera: '', resolution: 'auto', model: 'full', engines: { ...DEFAULTS }, fetching: {}, gpus: {}, webgpu: true, fingers: true, face: true, faceWeight: 1, hands: 2, prefer: 'GPU', mirror: true, keepVideo: true,
  delegate: '', status: '', recording: false, paused: false, progress: 0, took: {}, handsOut: false, crop: { body: 0, hand: 0 } });
// the newest sample, for drawing its landmarks over the video
export const latest = shallowRef(null);
// (SURE: the least score a hand counts as seen at, MediaPipe's hands sure as its own presence check passed them, its
// left or right guess no measure of that; OUT: s without one before the header says it is out of frame)
const SURE = 0.6, OUT = 0.3;
let handSeen = 0;

let pending = null, stream = null, video = null, recorder = null, kept = null, answered = null, rereading = null, placing = null, unplaced = false;
const workers = {};

// the cameras live now that the rig has calibrated (one without a rig), or a take's while it is read again
export function calibrated() {
  if (rereading) return rereading.calibrated;
  const live = [capture.camera, ...several.views.map((v) => v.id)];
  return Math.max(1, several.rig?.cameras.filter((c) => live.includes(c.id)).length ?? 0);
}
// why a part's choice can't run now, or '' (`setup`: { engines, model, calibrated } other than the header's, as a
// re-read's)
export const whyNot = (part, choice, setup = capture) => unavailable(choice, { cameras: setup.calibrated ?? calibrated(), body: part === 'body' ? null : running('body', setup).id, gpu: capture.webgpu });
// a part's choice as it runs now: the one picked, else (where it can't run now) MediaPipe's
export function running(part, setup = capture) {
  const picked = CHOICES[part].find((c) => c.id === setup.engines[part]);
  if (picked && !whyNot(part, picked, setup)) return picked;
  return CHOICES[part].find((c) => c.engine === 'mediapipe' && (part !== 'body' || c.model === (setup.model ?? capture.model)));
}
// a part picked: MediaPipe's pose model is the one the main camera keeps running
export function pickEngine(part, id) {
  capture.engines[part] = id;
  const choice = CHOICES[part].find((c) => c.id === id);
  if (part === 'body' && choice.engine === 'mediapipe') capture.model = choice.model;
}
// what each task's worker runs ({ engine, load }), by task: MediaPipe's pose; the hands' and the face's, or a whole-body
// model beside the pose where it gives them (its points then placing MediaPipe's). An RTMPose body otherwise runs on the
// other cameras only: on the main camera it places the body no better than MediaPipe's own points
export function tasksNow({ fingers = capture.fingers, face = capture.face } = {}) {
  const body = running('body'), hands = running('hands'), faceChoice = running('face'), rtm = (task, model) => ({ engine: 'rtmpose', load: { task, model, body: null } });
  const whole = (fingers && hands.wholebody) || (face && faceChoice.wholebody);
  return {
    pose: { engine: 'mediapipe', load: { task: 'pose', model: capture.model } },
    ...(whole && { body: { engine: 'rtmpose', load: { task: 'pose', model: body.model } } }),
    ...(fingers && !hands.wholebody && { hands: hands.engine === 'rtmpose' ? rtm('hands', hands.model) : { engine: 'mediapipe', load: { task: 'hands', hands: capture.hands } } }),
    ...(face && !faceChoice.wholebody && { face: faceChoice.engine === 'gnm' ? { engine: 'gnm', load: { task: 'face', model: faceChoice.model }, where: whereOf(faceChoice) }
      : faceChoice.engine === 'rtmpose' ? rtm('face', faceChoice.model) : { engine: 'mediapipe', load: { task: 'face' } } }),
  };
}
// a task's worker for an engine, spoken to alike wherever it runs (docs/mocap-engines.md): on the capture backend, or in
// the browser as MediaPipe's landmarker, RTMPose's worker or GNM's
export const engineWorker = (engine, onmessage, where = 'browser') => (where === 'backend' ? remoteWorker(engine, onmessage)
  : engine === 'rtmpose' ? rtmposeWorker(onmessage) : engine === 'gnm' ? gnmWorker(onmessage) : landmarker(onmessage));
function gnmWorker(onmessage) {
  const w = new Worker(new URL('./gnm/gnm.worker.js', import.meta.url), { type: 'module' }), handle = { onmessage };
  w.onmessage = (e) => handle.onmessage(e);
  return Object.assign(handle, { postMessage: (message, transfer) => w.postMessage(message, transfer), terminate: () => w.terminate() });
}
// RTMPose's worker, made again on the CPU when WebGPU fails in it (frames in the old one answered skipped); live, the
// parts then go back to MediaPipe
function rtmposeWorker(onmessage) {
  const handle = { onmessage }, made = new URL('./rtmpose.worker.js', import.meta.url);
  let w = null, load = null;
  const make = () => { w = new Worker(made, { type: 'module' }); w.onmessage = ({ data }) => (data.kind === 'fallback' ? cpu(data.message) : handle.onmessage({ data })); };
  const cpu = (why) => { capture.webgpu = false; capture.status = `RTMPose runs on the CPU (${why})`; w.terminate(); make(); w.postMessage({ ...load, prefer: 'CPU' }); handle.onmessage({ data: { kind: 'skipped' } }); };
  make();
  return Object.assign(handle, { postMessage(message, transfer) { if (message.kind === 'load') load = message; w.postMessage(message, transfer); }, terminate: () => w.terminate() });
}
// each task's worker, made or loaded again when what it runs changes, the rest closed
function workersFor() {
  const tasks = tasksNow();
  for (const [task, w] of Object.entries(workers)) if (!tasks[task] || w.engine !== tasks[task].engine || w.where !== (tasks[task].where ?? 'browser')) { w.terminate(); delete workers[task]; }
  for (const [task, { engine, load, where = 'browser' }] of Object.entries(tasks)) {
    const w = (workers[task] ??= Object.assign(engineWorker(engine, (e) => heard(task, e.data), where), { engine, where, loaded: '' })), want = JSON.stringify({ ...load, prefer: capture.prefer });
    if (w.loaded !== want) { w.loaded = want; w.ready = new Promise((r) => { w.isReady = r; }); capture.status = 'Loading the pose models'; w.postMessage({ kind: 'load', ...load, prefer: capture.prefer }); }
  }
  return Object.keys(tasks);
}
// what a camera beside the main one runs: its body, and its hands where the rig places them from every camera. Only
// their points in the picture count there (the main camera's give the depth), so with RTMPose's body the hands are
// RTMPose's too, read in the same worker from crops round the body's wrists: one GPU context a camera, as each context
// more slows every camera
const SIDE_HANDS = 'rtmpose-m-hand5';
export function sideTasks() {
  const { pose, hands } = tasksNow({ face: false }), body = running('body'), withHands = hands && calibrated() > 1;
  // (a whole-body model reads the hands itself)
  if (body.engine === 'rtmpose') return { pose: { engine: 'rtmpose', load: withHands && !isWholeBody(body.model) ? { task: 'pose', model: SIDE_HANDS, body: body.model } : { task: 'pose', model: body.model } } };
  return { pose, ...(withHands && { hands }) };
}
// A camera beside the main one, spoken to as views.js speaks to a worker: made again when what the cameras run changes.
// Where they run RTMPose alone, every such camera shares one worker, which reads their newest frames together: each
// frame goes to it as it comes, at once answered 'skipped' so the camera sends the next, and what it finds comes back
// with its frame's time
export function sideWorker(onmessage) {
  const handle = { onmessage, shared: null, impl: null };
  const ready = () => {
    const shared = Object.values(sideTasks()).every((t) => t.engine === 'rtmpose');
    if (handle.impl && handle.shared === shared) return;
    handle.impl?.terminate(); handle.shared = shared; handle.impl = shared ? sharedSide(handle) : ownWorkers(handle);
  };
  ready();
  return Object.assign(handle, { terminate: () => handle.impl.terminate(), postMessage(message) { ready(); handle.impl.postMessage(message); } });
}
// the one RTMPose worker the cameras beside the main one share, each camera's answers routed back to it by its `cam`
const sides = { w: null, wants: '', cams: new Map(), n: 0 };
function sharedWorker() {
  const tasks = sideTasks(), wants = JSON.stringify(tasks);
  if (sides.wants === wants) return sides.w;
  sides.w?.terminate(); sides.wants = wants;
  // (frames in the old worker are lost: their cameras are told so, to send again)
  for (const h of sides.cams.values()) h.onmessage({ data: { kind: 'skipped' } });
  sides.w = engineWorker('rtmpose', ({ data }) => {
    if (data.kind === 'progress') return fetched(data);
    if (data.kind === 'skipped') return;
    for (const [cam, h] of sides.cams) if (data.cam === undefined || data.cam === cam) h.onmessage({ data: data.time === undefined ? data : { ...data, captured: data.time * 1000 } });
  });
  sides.w.postMessage({ kind: 'load', ...tasks.pose.load, prefer: capture.prefer });
  return sides.w;
}
function sharedSide(handle) {
  const cam = ++sides.n;
  sides.cams.set(cam, handle); sharedWorker();
  return {
    postMessage(message) { sharedWorker().postMessage({ ...message, cam }, [message.frame]); queueMicrotask(() => handle.onmessage({ data: { kind: 'skipped' } })); },
    terminate() { sides.cams.delete(cam); if (!sides.cams.size) { sides.w?.terminate(); Object.assign(sides, { w: null, wants: '' }); } },
  };
}
// a camera's own workers as one: each frame to all of them, their answers merged into one `found`. An RTMPose part is
// placed from the camera's last body
function ownWorkers(handle) {
  const group = { parts: [], wants: '', body: null, answer: null };
  const make = () => {
    group.parts.forEach((p) => p.w.terminate());
    const tasks = sideTasks(); group.wants = JSON.stringify(tasks);
    group.parts = Object.entries(tasks).map(([task, { engine }]) => ({ task, engine, w: engineWorker(engine, ({ data }) => heardBeside(part(task), data)) }));
    const part = (task) => group.parts.find((p) => p.task === task);
    group.parts.forEach((p) => p.w.postMessage({ kind: 'load', ...tasks[p.task].load, prefer: capture.prefer }));
  };
  const heardBeside = (p, data) => {
    if (data.kind === 'progress') return fetched(data);
    if (data.kind === 'ready') { p.ready = true; if (group.parts.every((q) => q.ready)) handle.onmessage({ data }); return; }
    if (data.kind === 'error') handle.onmessage({ data });
    const a = group.answer; if (!a) return;
    if (data.kind === 'found') Object.assign(a.found, data.found);
    if (--a.waiting > 0) return;
    group.answer = null; group.body = a.found.body ?? group.body;
    handle.onmessage({ data: { kind: 'found', found: a.found } });
  };
  make();
  return {
    terminate: () => group.parts.forEach((p) => p.w.terminate()),
    postMessage(message) {
      if (JSON.stringify(sideTasks()) !== group.wants) make();
      group.answer = { waiting: group.parts.length, found: {} };
      const frames = group.parts.map((_, k) => (k ? message.frame.clone() : message.frame));
      group.parts.forEach((p, k) => p.w.postMessage({ ...message, frame: frames[k], boxes: p.engine === 'rtmpose' && p.task === 'hands' && group.body ? { body: group.body } : undefined }, [frames[k]]));
    },
  };
}
// what a frame's worker is told besides it: where the face is for MediaPipe's, the body for RTMPose's parts
function boxesFor(task, size) {
  const body = latest.value?.body;
  if (!body || task === 'pose' || task === 'body') return undefined;
  return workers[task].engine === 'rtmpose' ? { body } : task === 'face' ? { face: headBox(body, size) } : undefined;
}
// a model's fetch, as far as it has come
function fetched({ model, got, total }) {
  capture.fetching[model] = { got, total };
  if (total && got >= total) delete capture.fetching[model];
}
// (a part's answer joined to the pose's: RTMPose's body only places MediaPipe's points; a whole-body model's hands and
// face are its own)
function joined(sample, task, found) {
  const { body, ...rest } = found;
  Object.assign(sample, task === 'body' ? { ...rest, points: body } : found);
}
// Each worker's answer. Live, each part runs at its own pace and the pose's answer makes the sample, with each other
// part's newest answer (a frame or so older, within STALE s); a clip's frame waits for every worker
const STALE = 0.3;
let answers = {};
function heard(task, data) {
  if (data.kind === 'progress') return fetched(data);
  if (data.kind === 'ready') { if (task === 'pose') capture.delegate = data.delegate; capture.gpus[task] = data.renderer; capture.status = ''; workers[task]?.isReady(); return; }
  // (an error answers the frame with nothing, so the next frame still goes)
  if (data.kind === 'error') { capture.status = data.message; workers[task]?.isReady(); }
  if (capture.source === 'camera') { heardLive(task, data); return; }
  if (!pending?.owed.has(task)) return;
  pending.owed.delete(task);
  if (data.kind === 'found') {
    capture.took[task] = data.inference; joined(pending.sample, task, data.found); pending.sample.inference = Math.max(pending.sample.inference, data.inference);
  }
  if (pending.owed.size) return;
  const sample = pending.sample; pending = null;
  made(sample);
}
function heardLive(task, data) {
  const w = workers[task];
  if (!w || !['found', 'skipped', 'error'].includes(data.kind)) return;
  w.busy = false;
  if (data.kind === 'found') { capture.took[task] = data.inference; answers[task] = { found: data.found, captured: w.captured, inference: data.inference }; }
  if (task === 'pose' && data.kind === 'found') {
    const sample = { time: w.captured / 1000, captured: w.captured, inference: data.inference, body: null, hands: [] };
    for (const [t, a] of Object.entries(answers)) if (t !== 'pose' && workers[t] && w.captured - a.captured < STALE * 1000) joined(sample, t, a.found);
    joined(sample, 'pose', data.found);
    made(sample);
  }
  sendNewest();
}
// a sample made from the workers' answers: placed by the other cameras, laid on the Character and kept
function made({ points, ...found }) {
  found.body = withPoints(found.body, points); found.hands = found.hands.filter((h) => h.score >= SURE);
  if (unplaced) { if (found.body) latest.value = found; kept?.push(found); answered?.(found); return; }
  const at = capture.source === 'camera' ? matched(found, capture.fingers) : placing ? placed(found, placing.sides, placing.rig, placing.mains) : found;
  // (a hand found in the picture alone has its 3D only once two cameras place it)
  const sample = { ...at, hands: at.hands.filter((h) => h.world) };
  if (sample.body) capture.crop = cropOf(sample);
  if (sample.hands.length) handSeen = sample.captured;
  capture.handsOut = capture.fingers && sample.captured - handSeen > OUT * 1000;
  if (!sample.body && !sample.face) { answered?.(null); return; }
  latest.value = sample;
  if (capture.source === 'camera' && sample.body) publish(sample);
  kept?.push(sample); answered?.(sample);
  // (a recording keeps the rig as it changes, a camera set aside or placed again, so a read again places each frame as live)
  const beside = recorder?.beside;
  if (beside && rigKey() !== beside.key) { beside.key = rigKey(); beside.rigs.push({ captured: sample.captured, rig: recordedBeside().rig }); }
}

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  // (before the camera is allowed, a browser lists cameras with no id: the default camera stands for them)
  capture.cameras = devices.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
  capture.camera ||= capture.cameras[0]?.id ?? '';
}

// a clip's frame into the workers (`to`, those owing it an answer), each given its own copy
function send(frame, time, to) {
  const size = [frame.displayWidth, frame.displayHeight];
  pending ??= { owed: new Set(to), sample: { time, captured: performance.now(), inference: 0, body: null, hands: [] } };
  for (const task of to) { const f = new VideoFrame(frame, { timestamp: Math.round(time * 1e6) }); workers[task].postMessage({ kind: 'frame', frame: f, time, boxes: boxesFor(task, size) }, [f]); }
}
// a clip's frame read by every worker, answered once each has answered; a worker silent for ANSWER s is made again and
// given the frame once more, then named as failing
const ANSWER = 20;
async function readFrame(frame, time) {
  const done = new Promise((resolve) => { answered = () => { answered = null; resolve(); }; });
  send(frame, time, workersFor());
  for (let tries = 0; ; tries++) {
    if (await Promise.race([done.then(() => true), new Promise((r) => setTimeout(r, ANSWER * 1000, false))])) return;
    const silent = [...pending.owed];
    if (tries || capture.source !== 'clip') { pending = null; answered = null; throw new Error(`The ${silent.join(' and ')} reader stopped answering`); }
    for (const task of silent) { workers[task].terminate(); delete workers[task]; }
    workersFor(); await Promise.all(silent.map((task) => workers[task].ready));
    send(frame, time, silent);
  }
}

export async function startCamera(el) {
  stopCapture(); video = el;
  const [width, height] = capture.resolution === 'auto' ? [1280, 720] : capture.resolution.split('x').map(Number);
  stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: capture.camera ? { exact: capture.camera } : undefined, width: { ideal: width }, height: { ideal: height } }, audio: false });
  await listCameras();
  capture.camera = stream.getVideoTracks()[0].getSettings().deviceId || capture.camera;
  el.srcObject = stream; await el.play();
  capture.source = 'camera'; workersFor(); syncViews(capture, el);
  // (a frame goes as it arrives while the workers are free, else the newest one as soon as they answer, so solving
  // never waits on the camera's next frame)
  const each = (now, meta) => {
    if (capture.source !== 'camera' || video !== el) return;
    newest = { captured: meta.captureTime ?? now }; sendNewest();
    el.requestVideoFrameCallback(each);
  };
  el.requestVideoFrameCallback(each);
}
let newest = null;
// the camera's newest frame to each worker free and not yet given it
function sendNewest() {
  if (capture.source !== 'camera' || capture.paused || resting() || !newest) return;
  const to = workersFor().filter((task) => !workers[task].busy && workers[task].captured !== newest.captured);
  if (!to.length) return;
  const frame = new VideoFrame(video, { timestamp: Math.round(newest.captured * 1000) }), size = [frame.displayWidth, frame.displayHeight];
  to.forEach((task, k) => {
    const w = workers[task], f = k === to.length - 1 ? frame : frame.clone();
    Object.assign(w, { busy: true, captured: newest.captured });
    w.postMessage({ kind: 'frame', frame: f, time: newest.captured / 1000, boxes: boxesFor(task, size) }, [f]);
  });
}

// a resolution chosen: a fixed one applied to the live camera at once, Auto fitted from its next samples
export function setResolution(resolution) {
  capture.resolution = resolution;
  if (capture.source !== 'camera') return;
  if (resolution !== 'auto') setHeight(stream.getVideoTracks()[0], +resolution.split('x')[1]);
  syncViews(capture);
}

// The camera frozen on its frame, or going on: what the Character shows holds while it is frozen, and a recording waits
export function pauseCapture(on = !capture.paused) {
  if (capture.source !== 'camera') return;
  capture.paused = on;
  if (on) { video.pause(); recorders().forEach((r) => r.state === 'recording' && r.pause()); } else { video.play(); recorders().forEach((r) => r.state === 'paused' && r.resume()); }
}
export function stopCapture() {
  capture.paused = false;
  if (recorder) stopRecording();
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  if (video) { video.pause(); video.srcObject = null; }
  capture.source = null; latest.value = null; pending = null; answers = {}; newest = null;
  // (a frame in flight as the camera stops is never answered live: each worker is free again)
  for (const w of Object.values(workers)) Object.assign(w, { busy: false, captured: null });
  stopFeed(); closeViews();
}

// what the camera is read with now: a take keeps it, and Live reads the take again with it
export const setupNow = () => ({ model: capture.model, engines: { ...capture.engines }, fingers: capture.fingers, face: capture.face });
// `read()` with another setup ({ model, engines, fingers, face }) and as many calibrated cameras, the header's after
export async function readingWith(setup, cameras, read) {
  const was = setupNow();
  Object.assign(capture, { ...setup, engines: { ...setup.engines } }); rereading = { calibrated: cameras };
  try { return await read(); } finally { Object.assign(capture, was); rereading = null; }
}

const recorders = () => (recorder ? [recorder, ...(recorder.beside?.sides ?? [])].filter((r) => r.state) : []);
// recording the camera: its video and every sample solved while it records, kept for a take; with cameras beside it,
// their videos too and the rig placing them (null where none is calibrated), so the take can be read again from every
// camera. A picked camera not open is named in `missing` with why; one opening meanwhile joins from then
// a stream recorded: `video` its Blob once stopped, `started` when it began (performance ms)
// (what records each camera, the first the browser has: with three cameras recording, H.264 keeps the main camera's
// solving at 30 fps against VP9's 22, in half the bytes, with shorter gaps between the frames kept)
const RECORDED = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'];
function record(stream, id) {
  const type = RECORDED.find((t) => MediaRecorder.isTypeSupported(t)), chunks = [];
  const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1.5e6 });
  r.ondataavailable = (e) => chunks.push(e.data);
  r.video = new Promise((resolve) => { r.onstop = () => resolve(new Blob(chunks, { type })); });
  r.start(1000); r.started = performance.now(); r.id = id;
  return r;
}
export async function startRecording() {
  if (!stream || recorder) return [];
  const { sides, rig } = recordedBeside(), beside = capture.keepVideo && sides.length, missing = capture.keepVideo ? unopened() : [];
  kept = []; capture.recording = true;
  const [main, ...others] = capture.keepVideo ? [{ stream }, ...(beside ? sides : [])].map((v) => record(v.stream, v.id)) : [{ started: performance.now(), stop() {}, video: Promise.resolve(null) }];
  recorder = Object.assign(main, { missing, beside: beside ? { rig, sides: others, rigs: [], key: rigKey() } : null });
  return missing;
}
// a camera opened beside the main one while it records, recorded from then, the rig noted with it
export function joinRecording({ id, stream: from }) {
  if (!recorder || !capture.keepVideo) return;
  recorder.beside ??= { rig: null, sides: [], rigs: [], key: '' };
  recorder.beside.sides.push(record(from, id)); recorder.missing = recorder.missing.filter((m) => m.id !== id);
  recorder.beside.key = rigKey(); recorder.beside.rigs.push({ captured: performance.now(), rig: recordedBeside().rig });
}
export async function stopRecording() {
  if (!recorder) return null;
  const r = recorder; recorder = null; capture.recording = false;
  [r, ...(r.beside?.sides ?? [])].forEach((x) => x.stop());
  const video = await r.video, samples = kept.map((x) => ({ ...x, time: (x.captured - r.started) / 1000 })).filter((x) => x.time >= 0); kept = null;
  const sides = r.beside && await Promise.all(r.beside.sides.map(async (x) => ({ camera: x.id, video: await x.video, start: (x.started - r.started) / 1000 })));
  return { video, samples, source: 'camera', camera: capture.camera, missing: r.missing ?? [], ...(sides && { sides, rig: r.beside.rig, rigs: r.beside.rigs.filter((x) => x.rig).map(({ captured, rig }) => ({ time: (captured - r.started) / 1000, rig })) }) };
}

// (how far each video being read is, the main one's and every camera's beside it: the progress told is their mean)
const shares = new Map();
// every frame of a video file decoded in order into `read(time, frame)`, each read before the next, until it ends (or
// `until` s) or the capture leaves the clip: no frame is skipped, however long reading takes. `el` shows each frame
async function everyFrame(el, file, read, until = Infinity) {
  const { Input, BlobSource, WEBM, MATROSKA, MP4, QTFF, VideoSampleSink, CanvasSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: [WEBM, MATROSKA, MP4, QTFF] }), track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error(`${file.name ?? 'The video'} has no video track that can be read`);
  const total = Math.min(until, await track.computeDuration()), url = el && URL.createObjectURL(file);
  if (el) { el.srcObject = null; el.src = url; el.muted = true; el.pause(); }
  try {
    // (a video kept turned, as a phone held upright keeps it, read the way it is shown: its frames turned upright)
    const turned = track.rotation !== 0, frames = turned ? new CanvasSink(track, { poolSize: 1 }).canvases(0, until) : new VideoSampleSink(track).samples(0, until);
    for await (const sample of frames) {
      const time = sample.timestamp, frame = turned ? new VideoFrame(sample.canvas, { timestamp: Math.round(time * 1e6) }) : sample.toVideoFrame();
      if (!turned) sample.close();
      try {
        if (capture.source !== 'clip') break;
        if (el?.readyState) el.currentTime = time;
        await read(time, frame);
      } finally { frame.close(); }
      shares.set(file, Math.min(1, time / (total || Infinity))); capture.progress = [...shares.values()].reduce((a, b) => a + b, 0) / shares.size;
    }
  } finally { input.dispose?.(); if (url) URL.revokeObjectURL(url); }
}
// A video read whole after its first WARM s were read once and let go: a tracking model (MediaPipe's) settles on the
// person over its first frames, so the take's first frames are read as well as the rest
const WARM = 1;
async function warmedThenRead(el, file, read, warmed, until) {
  await everyFrame(el, file, read, WARM);
  if (capture.source !== 'clip') return;
  warmed();
  await everyFrame(el, file, read, until);
}
// the rig a take placed a moment by: its first, or the latest it changed to by then
const rigAt = ({ rig, rigs }, time) => rigs?.filter((r) => r.time <= time).at(-1)?.rig ?? rig;
// a clip read frame by frame (until `until` s): each frame answered before the next. `beside`: the cameras beside the
// main one ({ sides: () => each one's samples by time, once read, rig, rigs: as it changed, unsynced: whether each
// one's start is unknown }), read meanwhile, each sample then placed by them in turn as live; `starts` those found,
// `cancelled` where the capture left the clip before its end
export async function readClip(el, file, { beside = null, until = Infinity } = {}) {
  stopCapture(); video = el; capture.source = 'clip'; capture.progress = 0; shares.clear();
  // (each read tracks afresh, whatever was read before)
  for (const w of Object.values(workers)) w.loaded = '';
  workersFor(); kept = null; unplaced = !!beside;
  const sides = beside?.sides();
  await Promise.all(Object.values(workers).map((w) => w.ready));
  // (a main read that fails stops the others)
  // (with cameras beside it, a small picture every LOOK s of each, to find the moves in the footage)
  const greys = beside ? [] : null, pictures = beside && new OffscreenCanvas(W, H);
  const look = (list, time, frame) => { if (list && time >= (list.at(-1)?.time ?? -Infinity) + LOOK) list.push({ time, grey: greyOf(frame, pictures) }); };
  try { await warmedThenRead(el, file, (time, frame) => { look(greys, time, frame); return readFrame(frame, time); }, () => { kept = []; greys?.splice(0); }, until); } catch (e) { capture.source = null; sides?.catch(() => {}); throw e; }
  let samples = kept ?? [], starts = null, views = [];
  kept = null; unplaced = false;
  if (sides) {
    const read = await sides, recents = read.map(({ samples: recent }) => ({ recent })), mains = [], all = samples; samples = []; views = read.map((r) => r.samples);
    // (a camera whose start is not known put on the main one's clock, found from what both see)
    const cams = rigAt(beside, 0).cameras;
    starts = read.map((r, k) => (beside.unsynced?.[k] && cams[0] && cams[k + 1] ? shifted(r, startOf(all, r.samples, [cams[0], cams[k + 1]])) : null));
    // (the rig as the footage shows the cameras moved; else as the recording noted)
    const found = rigsFromFootage(beside.rig, [{ greys, samples: all }, ...read]);
    if (found.length) beside = { ...beside, rigs: found };
    // (each laid on the Character as it is placed, so the read is seen whole)
    for (const s of all) {
      const at = placed(s, recents, rigAt(beside, s.time), mains), sample = { ...at, hands: at.hands.filter((h) => h.world) };
      if (!sample.body && !sample.face) continue;
      samples.push(sample); latest.value = sample; await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
    }
  }
  const take = { video: file, samples, views, source: 'clip', name: file.name?.replace(/\.\w+$/, '') ?? 'clip', cancelled: capture.source !== 'clip', ...(beside?.rigs?.length && { rigs: beside.rigs }), ...(starts && { starts }) };
  capture.source = null; capture.progress = 1;
  return take;
}
// a camera's samples and pictures moved `by` s later, `by` returned
const shifted = (read, by) => { for (const x of [...read.samples, ...read.greys]) x.time += by; return by; };
// the cameras beside the main one read again from their recorded videos ([{ file, start }]) at once, with fresh tracking,
// until `until` s
export function readSides(list, until) {
  sides.wants = '';
  return Promise.all(list.map(({ file, start }) => readSide(file, start, until)));
}
// a camera beside the main one read again from its recorded video, as it is read live: its samples by time on the main
// camera's video's clock (`start`: s its recording began after the main one's), and its pictures every LOOK s
async function readSide(file, start, until) {
  capture.source = 'clip';
  // (its worker loaded before the first frame, so none is lost to a load)
  let samples = [], answer = null, isReady;
  const greys = [], pictures = new OffscreenCanvas(W, H);
  const ready = new Promise((r) => { isReady = r; });
  const w = sideWorker(({ data }) => { if (data.kind === 'ready' || (data.kind === 'error' && !answer)) isReady(); if (data.kind === 'found' || data.kind === 'error') answer?.(data); });
  try {
    await ready;
    // (a frame unanswered for ANSWER s, as one lost when the worker falls back to the CPU, is sent once more)
    const asked = (time, frame) => new Promise((resolve) => {
      const silent = setTimeout(() => { answer = null; resolve(false); }, ANSWER * 1000);
      answer = (data) => { answer = null; clearTimeout(silent); if (data.kind === 'found') samples.push({ time: time + start, body: data.found.body, hands: data.found.hands ?? [], size: data.found.size }); resolve(true); };
      const copy = new VideoFrame(frame, { timestamp: Math.round(time * 1e6) });
      w.postMessage({ kind: 'frame', frame: copy, time }, [copy]);
    });
    await warmedThenRead(null, file, async (time, frame) => {
      if (time + start >= (greys.at(-1)?.time ?? -Infinity) + LOOK) greys.push({ time: time + start, grey: greyOf(frame, pictures) });
      if (!(await asked(time, frame)) && !(await asked(time, frame))) throw new Error("The side cameras' reader stopped answering");
    }, () => { samples = []; greys.length = 0; }, until);
  } finally { w.terminate(); }
  return { samples, greys };
}
