// GNM on the capture backend: GLR vit_large on the native wgpu runner (gnm-native, built here on first use), which
// reaches tensor cores, and GNM's fit in Node. Models come from the mocap cache (server/mocap.js).
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { model, fetchingOf } from '../server/mocap.js';
import { gnmFile } from '../src/mocap/engines.js';
import { unpackFrame } from '../src/mocap/backend.js';
import { EXPRESSIONS, LandmarkModel, loadGnm } from '../src/mocap/gnm/gnm.js';
import { SIZE, intrinsics, landmarkWeights } from '../src/mocap/gnm/solver.js';
import { bindPose } from '../src/mocap/gnm/identity.js';
import { around, square } from '../src/mocap/gnm/glr.js';
import { Solver } from './gnm/solver.js';
import { cpuGlr } from './gnm/glr.mjs';

const EXE_NAME = process.platform === 'win32' ? 'vit-native.exe' : 'vit-native', CARGO_NAME = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
const NATIVE = fileURLToPath(new URL('./gnm-native/', import.meta.url)), EXE = join(NATIVE, 'target', 'release', EXE_NAME);
const PLANS = fileURLToPath(new URL('../data/cache/mocap/gnm-native/vit_large/', import.meta.url)), PLAN = 'plan-coop';
const CARGO = [process.env.CARGO, join(homedir(), '.cargo', 'bin', CARGO_NAME)].find((c) => c && existsSync(c)) ?? 'cargo';
// (fit iterations a live frame takes, and a first frame or a read; the head's depth, m, a fit starts from)
const LIVE = 4, START = 15, DEPTH = 0.6;

// each step's progress said to every connection waiting on it
const waiting = new Set(), tell = (message) => waiting.forEach((say) => say(message));
async function fetched(name) {
  const file = model(name);
  if (typeof file === 'string') return file;
  const poll = setInterval(() => { const p = fetchingOf(name); if (p) tell({ kind: 'progress', model: name, got: p.got, total: p.total }); }, 500);
  try { return await file; } finally { clearInterval(poll); tell({ kind: 'progress', model: name, got: 1, total: 1 }); }
}
const exited = (child, what) => new Promise((done, fail) => { child.on('error', fail); child.on('exit', (code) => (code ? fail(new Error(`${what} failed (exit ${code})`)) : done())); });

// the runner, built once with cargo, its progress the crates compiled
async function built() {
  if (existsSync(EXE)) return;
  const total = readFileSync(join(NATIVE, 'Cargo.lock'), 'utf8').split('[[package]]').length - 1, cargo = spawn(CARGO, ['build', '--release'], { cwd: NATIVE });
  let got = 0;
  createInterface({ input: cargo.stderr }).on('line', (line) => { if (/^\s*Compiling /.test(line)) tell({ kind: 'progress', model: 'gnm-native', got: ++got, total }); });
  try { await exited(cargo, 'Building the native GNM runner'); } finally { tell({ kind: 'progress', model: 'gnm-native', got: total, total }); }
}
// GLR's plan for the runner, exported once from its graph beside its weights (linked from the cache)
async function planned() {
  if (existsSync(join(PLANS, `${PLAN}.json`))) return;
  mkdirSync(PLANS, { recursive: true });
  for (const f of ['graph.json', 'weights.bin']) {
    const from = await fetched(gnmFile(`glr/vit_large/${f}`)), to = join(PLANS, f);
    if (!existsSync(to)) try { linkSync(from, to); } catch { copyFileSync(from, to); }
  }
  await exited(spawn(process.execPath, [join(NATIVE, 'plan', 'export_plan.mjs'), PLANS, '--coop'], { stdio: 'inherit' }), "Exporting GLR's plan");
}
// the runner: a crop in on stdin, its landmarks out as a JSON line, answered in order
function runner() {
  const child = spawn(EXE, [PLANS, PLAN], { stdio: ['pipe', 'pipe', 'inherit'] }), queue = [];
  const next = () => new Promise((resolve, reject) => queue.push({ resolve, reject }));
  const ready = next();
  createInterface({ input: child.stdout }).on('line', (line) => queue.shift()?.resolve(JSON.parse(line)));
  const stop = (why) => { native = null; queue.splice(0).forEach((q) => q.reject(new Error(`The native GNM runner stopped (${why})`))); };
  child.on('exit', stop); child.on('error', (e) => stop(e.message));
  return ready.then((said) => ({ size: said.size, renderer: (renderer = said.renderer), run(rgb) {
    const length = Buffer.alloc(4); length.writeUInt32LE(rgb.length);
    child.stdin.write(length); child.stdin.write(rgb);
    return next();
  } }));
}
const readHead = () => loadGnm((path) => fetched(gnmFile(path)).then((file) => new Response(readFileSync(file))));
let native = null, head = null, renderer = '';
const loaded = () => Promise.all([native ??= built().then(planned).then(runner).catch((e) => { native = null; throw e; }), head ??= readHead().catch((e) => { head = null; throw e; })]);

// (offered where the runner is built or cargo can build it)
let buildable = null;
export const describe = () => ({ engine: 'gnm', models: (buildable ??= existsSync(EXE) || spawnSync(CARGO, ['--version']).status === 0) ? ['vit_large'] : [], delegate: 'GPU', renderer });

let decode = null;
// a picture's RGBA pixels, sized as a VideoFrame is
async function pictureOf({ size: [width, height], format }, picture) {
  if (format === 'rgba') return { rgba: picture, displayWidth: width, displayHeight: height };
  decode ??= (await import('sharp')).default;
  const { data, info } = await decode(picture).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: data, displayWidth: info.width, displayHeight: info.height };
}
// what a fit gives, the landmarks as shares of the frame (a read's mapped through its box)
function faceOf({ points }, x, { displayWidth: width, displayHeight: height }, [bx, by, bw, bh] = [0, 0, 1, 1]) {
  const joint = (j) => Array.from(x.subarray(EXPRESSIONS + 3 * j, EXPRESSIONS + 3 * j + 3));
  return {
    image: Array.from({ length: points.length / 2 }, (_, i) => [bx + (points[2 * i] / width) * bw, by + (points[2 * i + 1] / height) * bh]),
    gnm: { expression: Array.from(x.subarray(0, EXPRESSIONS)), rotations: [0, 1, 2, 3].map(joint), translation: Array.from(x.subarray(EXPRESSIONS + 12)) },
  };
}
// (a body's face box, shares of the frame, as a crop in px)
const boxed = (box, [w, h]) => box && square({ x: box[0] * w, y: box[1] * h, w: box[2] * w, h: box[3] * h });
const unfitted = () => Float64Array.from({ length: SIZE }, (_, i) => (i === SIZE - 1 ? -DEPTH : 0));

// One connection: its load, then frames read in turn, a camera's frame waiting dropped (skipped) for its newer one
export function connect(conn) {
  const say = (message) => conn.send(JSON.stringify(message)), queue = new Map(), cams = new Map();
  let landmarks = null, glr = null, busy = false, reads = 0;
  conn.onclose = () => waiting.delete(say);
  async function load({ identity }) {
    waiting.add(say);
    try {
      const [vit, gnm] = await loaded();
      glr = cpuGlr(vit); landmarks = new LandmarkModel(gnm);
      if (identity) { const { rest: vertices, joints } = bindPose(landmarks.gnm, identity); landmarks.setIdentity(vertices, joints); }
      cams.clear();
      say({ kind: 'ready', delegate: 'GPU', renderer: glr.model.renderer });
    } catch (e) { say({ kind: 'error', message: e.message }); } finally { waiting.delete(say); }
  }
  // a camera's crop and fit, made again when its picture's size changes
  const camOf = (cam, { displayWidth: width, displayHeight: height }) => {
    const known = cams.get(cam);
    if (known?.width === width && known.height === height) return known;
    return cams.set(cam, { width, height, solver: new Solver(landmarks, intrinsics(width, height)), roi: null, x: null }).get(cam);
  };
  const fitted = (solver, seen, x, iterations, temporal) => solver.fit(x, seen.points, landmarkWeights(seen.points, seen.sigmas, seen.inside), iterations, temporal);
  async function answer({ header, picture: bytes }) {
    const started = performance.now(), picture = await pictureOf(header, bytes), size = [picture.displayWidth, picture.displayHeight];
    if (header.kind === 'read') {
      const seen = await glr.find(picture), { size: _size, format: _format, ...echo } = header;
      return say({ ...echo, found: { face: seen && faceOf(seen, fitted(new Solver(landmarks, intrinsics(...size)), seen, unfitted(), START, 0), picture, header.box) } });
    }
    const at = camOf(header.cam, picture), seen = await glr.find(picture, at.roi ?? boxed(header.boxes?.face, size));
    at.roi = seen && around(seen);
    if (seen) at.x = fitted(at.solver, seen, at.x ?? unfitted(), at.x ? LIVE : START, at.x ? 1 : 0);
    say({ kind: 'found', cam: header.cam, time: header.time, found: { face: seen && faceOf(seen, at.x, picture), size }, inference: performance.now() - started });
  }
  async function pump() {
    if (busy || !queue.size) return;
    const [key, message] = queue.entries().next().value;
    queue.delete(key); busy = true;
    try { await answer(message); } catch (e) { say({ kind: 'error', cam: message.header.cam, message: e.message }); } finally { busy = false; pump(); }
  }
  conn.onmessage = (data, binary) => {
    if (!binary) {
      const message = JSON.parse(data);
      if (message.kind === 'load') return load(message);
      return say({ kind: 'error', message: message.kind === 'calibrate' ? 'Calibrate GNM in the browser, then load the identity it gives' : `GNM takes no ${message.kind} message` });
    }
    const message = unpackFrame(data), { kind, cam } = message.header;
    if (!landmarks) return say({ kind: 'error', cam, message: 'GNM is not loaded yet' });
    const key = kind === 'read' ? `read ${reads++}` : `cam ${cam}`;
    if (queue.has(key)) say({ kind: 'skipped', cam });
    queue.set(key, message); pump();
  };
}
