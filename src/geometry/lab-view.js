// The Cloth Lab played in a 3D Viewport that shows the Lab (playground/shows.js): the active Lab Scene (geometry/lab.js)
// run in that viewport's stage's pool, on the project's Simulation Device, drawn with its capsules, and measured against
// its targets as its points come back from where it steps. Its clock is the viewport instance's (viewport/instances.js), which the
// Timeline drives in a workspace showing the Lab: a scrub starts the cloth afresh from its skinned pose there.
import { reactive, shallowReactive } from 'vue';
import { state } from '@/aya.js';
import { builtIn } from '@/core/doc.js';
import { activeId } from '@/ui/props/active.js';
import { defineView } from '@/viewport/instances.js';
import { sceneNamed, startScene, readoutsOf, verdict, paramsOf } from './cloth/scenes.js';
import { clothNormals, poolOf, probedStore, capsulesOf, drawCloth, drawShare, drawPool, simulationError } from './cloth/solver.js';
import { drawnInStore, storedDraw } from './cloth/stack.js';
import { intoOf, wireToStore, unwire } from './cloth/babylon.js';
import { textOf } from '@/playground/props.js';

const B = () => globalThis.BABYLON;
const VIEW = [-Math.PI / 2 - 0.5, 1.3], FIT = 1.25, FOLLOW = 0.15, DT = 1 / 60, READ = 0.25, LABEL_M = 0.12, LABEL_PX = [8, 14], LABEL_GONE = 4, LAYERS = ['#c9b38a', '#7fa7c9', '#b98ab0', '#8ac99a'];
// (each figure's clothes a colour of its own)
const FIGURES = ['#c0504d', '#4f81bd', '#9bbb59', '#f79646', '#8064a2', '#4bacc6'], SKIN = '#d9b9a0', DARK = '#3b3b3b';
// (a cloth drawn as its fabric looks: vinyl glossy and see-through, silk with a broad sheen, the rest matte)
const LOOKS = {
  vinyl: { colour: '#d4ebee', alpha: 0.55, gloss: 0.9, power: 128 },
  silk: { colour: '#a3243b', alpha: 1, gloss: 0.55, power: 20 },
  cotton: { colour: '#e9e0cc', alpha: 1, gloss: 0.03, power: 8 },
  denim: { colour: '#40618c', alpha: 1, gloss: 0.04, power: 8 },
  wool: { colour: '#8a7d6b', alpha: 1, gloss: 0.02, power: 8 },
};

// the clock and what the Lab shows now: time and length (s), whether it plays, the scene's label and its readouts
// ([{ key, label, text, target, pass (true, false or null: no verdict yet) }])
// the device it steps on and how old the points read are (s)
export const lab = reactive({ time: 0, seconds: 0, playing: true, label: '', readouts: [], status: '', device: 'CPU', age: 0 });
// its activity a frame since it last started ([t, m]), for the Timeline to draw
export const labTrack = [];
// the Lab viewports open, for the Timeline to drive
export const labViews = shallowReactive(new Set());

// a scene's assets as they land (scenes.js load): {} for a scene without, null till they land, { error } if they fail
const landed = new WeakMap(), publicFile = async (path) => new Uint8Array(await (await fetch(path)).arrayBuffer());
function assetsOf(s, p) {
  if (!s.load) return {};
  const loading = s.load(p, publicFile);
  if (!landed.has(loading)) { landed.set(loading, null); loading.then((v) => landed.set(loading, { v }), (e) => landed.set(loading, { error: e.message })); }
  return landed.get(loading);
}
const blockNow = () => { const id = activeId('labs'); return id ? { id, ...state.value.labs[id] } : null; };
const fabricOf = (id) => (id ? state.value.fabrics?.[id] ?? builtIn('fabrics', id) : null);
const text = (v, r) => (v == null ? '-' : `${v.toFixed(r.digits)}${r.unit ? ` ${r.unit}` : ''}`);
const targetText = (t, r) => (!t ? '' : 'near' in t ? `${text(t.near, r)} ± ${Math.round(100 * t.within)}%` : 'below' in t ? `under ${text(t.below, r)}` : `over ${text(t.above, r)}`);
export function readoutsNow(run) {
  return readoutsOf(run.scene).map((r) => {
    const target = targetText(r.target?.(run.p, run), r), after = r.after?.(run.p) ?? 0;
    return { key: r.key, label: r.label, text: text(r.value(run), r), target: target && run.t < after ? `${target}, from ${after} s` : target, pass: verdict(r, run.p, run) };
  });
}

// The cloth's points brought back from the GPU its pool steps on, for drawing and measuring: asynchronously, a read
// every READ_GPU s at most, as WebGL 2's store has them (a pixel-pack buffer and a fence) or WebGPU's (the store's own
// copy); `at` the time of the points read, so the readouts show their age
const READ_GPU = 0.25;
export const deviceName = (device) => (!device ? 'CPU' : typeof WebGL2RenderingContext !== 'undefined' && device instanceof WebGL2RenderingContext ? 'WebGL 2' : 'WebGPU');
// (where it steps, and on a GPU how late its readouts are)
export const stepsOn = () => (lab.device !== 'CPU' ? `Steps on ${lab.device}, its points read ${lab.age.toFixed(2)} s late` : simulationError() ? `${simulationError()}: on the CPU until reload` : 'Steps on the CPU');
// (work given the idle time left in a frame, or a short piece when a busy page has none for LATE ms)
const LATE = 100;
const later = (work) => requestIdleCallback((idle) => work(idle.didTimeout ? 2 : idle.timeRemaining() - 1), { timeout: LATE });
function gpuReader(run) {
  const reader = { at: 0, asked: null, took: new Map(), fence: null, buffer: null, frame: null, data: null, capsules: null };
  const glRead = (cloth) => {
    const store = cloth.body.pool.points.gpu, gl = store.gl;
    // (a new store: its own buffer, framebuffer and fence)
    if (reader.store !== store) Object.assign(reader, { store, fence: null, buffer: null, frame: null, data: null, landed: false });
    if (reader.fence && gl.clientWaitSync(reader.fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
      gl.deleteSync(reader.fence); reader.fence = null;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, reader.data); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (reader.stale) reader.stale = false; else Object.assign(reader, { at: reader.asked, landed: true, capsules: reader.asking });
    }
    if (!reader.fence && run.t - (reader.asked ?? -Infinity) >= READ_GPU) {
      const { page, texture, width } = store.positions(), height = store.pages[page].height;
      if (reader.data?.length !== 4 * width * height) { gl.deleteBuffer(reader.buffer); reader.buffer = gl.createBuffer(); reader.data = new Float32Array(4 * width * height); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, reader.data.byteLength, gl.STREAM_READ); }
      reader.frame ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, reader.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer); gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); cloth.body.pool.engine.wipeCaches(true);
      reader.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); reader.asked = run.t; reader.asking = capsulesNow();
    }
    if (!reader.landed) return;
    const { lane } = store.positions(), w = cloth.body.pool.points;
    took(cloth, w.pointsOf(cloth.id), (p, e) => reader.data[4 * p + lane + e], w.originOf(cloth.body.owner), w.setOf(cloth.id).shift);
  };
  // (the points last read as the cloth's, their velocities by how far they moved since the read before, taken from the
  // read only when asked: the solver keeps its own in the cloth's arrays on a GPU)
  const took = (cloth, at, value, origin, shift) => {
    const last = reader.took.get(cloth);
    if (last?.at === reader.at) { if (last.x) { cloth.x.set(last.x); cloth.v.set(last.v); } return; }
    const read = { at: reader.at, x: null, v: null };
    read.points = () => {
      if (read.x || read.unplaced) return read;
      const before = last?.x && last, dt = before ? read.at - before.at : 0;
      read.x = new Float64Array(3 * at.length); read.v = new Float64Array(3 * at.length);
      for (let i = 0; i < at.length; i++) for (let e = 0; e < 3; e++) {
        const k = 3 * i + e; read.x[k] = value(at[i], e) + origin[e] + shift[e];
        read.v[k] = dt > 0 ? (read.x[k] - before.x[k]) / dt : 0;
      }
      // (a read with points not yet placed, as at the start, is not measured: as the GPU reduce leaves them out)
      if (!read.x.every(Number.isFinite)) { read.x = read.v = null; read.unplaced = true; return read; }
      cloth.x.set(read.x); cloth.v.set(read.v);
      return read;
    };
    reader.took.set(cloth, read);
    run.pointsAt = reader.at;
  };
  const capsulesNow = () => new Map(run.cloths.map(({ cloth }) => [cloth, capsulesOf(cloth.body)]));
  const gpuRead = (cloth) => {
    // (a read begun: the one before, if any, has landed)
    const pool = cloth.body.pool, was = pool.copy?.reading, store = probedStore(cloth, run.t - (reader.asked ?? -Infinity) >= READ_GPU);
    if (pool.copy?.reading && pool.copy.reading !== was) Object.assign(reader, was === null ? { at: reader.asked, capsules: reader.asking } : {}, { asked: run.t, asking: capsulesNow() });
    if (store && reader.at != null) took(cloth, store.at, (p, e) => store.W.x[3 * p + e], pool.points.originOf(cloth.body.owner), pool.points.setOf(cloth.id).shift);
  };
  return Object.assign(reader, {
    // (what was asked before a restart is let go: its points are taken from the next read begun after it)
    restart() { Object.assign(reader, { landed: false, stale: !!reader.fence, asked: null, at: null, took: new Map(), capsules: null }); },
    read(cloth) {
      const device = cloth.body.pool.device;
      if (!device) { reader.at = run.t; return capsulesOf(cloth.body); }
      if (deviceName(device) === 'WebGL 2') glRead(cloth); else gpuRead(cloth);
      return reader.capsules?.get(cloth) ?? capsulesOf(cloth.body);
    },
    dispose() { const gl = run.pool.points.gpu?.gl; if (!gl) return; gl.deleteBuffer(reader.buffer); gl.deleteFramebuffer(reader.frame); if (reader.fence) gl.deleteSync(reader.fence); },
  });
}

// The Lab on a stage (viewport/stage.js makeStage) in `area`, under `host`: a 3D Viewport instance with step(dt) to call
// each frame and dispose()
export function playLabOn(stage, { area, host }) {
  const scene = stage.scene, root = new (B().TransformNode)('lab', scene);
  let framed = false, following = false, run = null, reader = null, made = null, parts = [], capsules = [], figures = [], labels = [], since = READ, lift = 0;

  function drop() {
    reader?.dispose(); run?.drop(); run = null;
    for (const m of [...parts.map((p) => p.mesh), ...capsules, ...figures.flatMap((f) => f.meshes), ...labels]) m.dispose(false, true);
    for (const f of figures) f.skeleton.dispose();
    parts = []; capsules = []; figures = []; labels = [];
  }
  // (built again as the Lab Scene, its Fabric or the device change, from its skinned pose at the time shown)
  function build() {
    const block = blockNow(), fabric = block && fabricOf(block.fabric), key = block && [block.id, block.scene, JSON.stringify(block.params), fabric];
    if (made && key && key.every((v, k) => v === made[k])) return;
    if (block?.id !== made?.[0]) Object.assign(lab, { time: 0, playing: true });
    drop(); made = key;
    const s = block && sceneNamed(block.scene);
    if (!s) { Object.assign(lab, { label: '', readouts: [], status: 'No Lab Scene: choose one in Properties > Lab' }); return; }
    const p = paramsOf(s, block.params), assets = assetsOf(s, p);
    if (!assets || assets.error) { made = null; Object.assign(lab, { label: s.label, readouts: [], status: assets?.error ?? `Loading ${s.label}` }); return; }
    run = startScene(s, p, { fabric: fabric ?? {}, pool: poolOf(scene), read: (cloth) => reader.read(cloth), pointsOf: (cloth) => reader.took.get(cloth)?.points(),
      reduce: { ok: () => deviceName(run.pool.device) === 'WebGPU' && !run.pool.switching && run.cloths.every((c) => c.cloth.id >= 0), ask: () => run.pool.points.reduce(run.cloths.map((c) => c.cloth.id), ['stretch', 'depth', 'speed', 'nan', 'deviation']) }, later, assets: assets.v });
    reader = gpuReader(run);
    const minY = Math.min(...run.cloths.flatMap((c) => Array.from(c.asset.rest.filter((_, k) => k % 3 === 1))));
    lift = minY < 0.3 && !run.setup.figures ? 1 - minY : 0; root.position.y = lift;
    parts = run.cloths.map((c, k) => partFor(c, k));
    figures = (run.setup.figures ?? []).map((f, k) => figureFor(f, k));
    capsules = Array.from({ length: run.bodies.reduce((n, b) => n + capsulesOf(b).length / 8, 0) }, () => null);
    Object.assign(lab, { label: s.label, seconds: run.setup.seconds, status: '' });
    lab.time = Math.min(lab.time, lab.seconds);
    run.restart(lab.time); labTrack.length = 0;
    framed = false;
  }
  function partFor(c, k) {
    const mesh = new (B().Mesh)(`lab cloth ${k}`, scene), n = c.asset.count;
    const material = new (B().StandardMaterial)(`lab cloth ${k}`, scene), entry = run.setup.cloths[k], look = LOOKS[entry.look] ?? { colour: LAYERS[k % LAYERS.length], alpha: 1, gloss: 0.05, power: 64 }, colour = B().Color3.FromHexString(look.colour);
    Object.assign(material, { backFaceCulling: false, twoSidedLighting: true, diffuseColor: colour, emissiveColor: colour.scale(0.35), specularColor: new (B().Color3)(look.gloss, look.gloss, look.gloss), specularPower: look.power, alpha: look.alpha });
    if (entry.label) { const l = textOf(scene, { text: entry.label.text }); labels.push(Object.assign(l, { parent: root, isPickable: false, position: B().Vector3.FromArray(entry.label.at), metadata: { tall: l.getBoundingInfo().boundingBox.extendSize.y * 2, wide: l.getBoundingInfo().boundingBox.extendSize.x * 2 } })); }
    Object.assign(new (B().VertexData)(), { positions: new Float32Array(3 * n), normals: new Float32Array(3 * n), indices: Array.from(c.asset.triangles) }).applyToMesh(mesh, true);
    Object.assign(mesh, { material, parent: root, isPickable: false, alwaysSelectAsActiveMesh: true });
    // (drawn where its pool steps when that can: the store's draw buffer read in place, as a Body's cloth is)
    drawCloth(c.cloth, { vertices: Array.from({ length: n }, (_, i) => i), pins: Array.from(c.asset.pin), triangles: Array.from(c.asset.triangles), sign: 1 });
    return { mesh, part: mesh, vertices: n, positions: new Float32Array(3 * n), normals: new Float64Array(3 * n), normalsDrawn: new Float32Array(3 * n), cloth: c.cloth, entry: c };
  }
  // a figure: its meshes skinned on a skeleton of its own, each bone's matrix its joint's skin when the cloth's points
  // drawn were read
  function figureFor(f, k) {
    const skeleton = new (B().Skeleton)(`lab figure ${k}`, `lab figure ${k}`, scene);
    const bones = Array.from({ length: f.joints }, (_, j) => new (B().Bone)(`${j}`, skeleton, null, B().Matrix.Identity()));
    const meshes = f.meshes.map((m) => {
      const mesh = new (B().Mesh)(`lab figure ${k} ${m.name}`, scene), tint = /cloth/i.test(m.name) ? FIGURES[k % FIGURES.length] : /body/i.test(m.name) ? SKIN : DARK;
      Object.assign(new (B().VertexData)(), { positions: m.positions, normals: m.normals, indices: m.indices, matricesIndices: m.joints, matricesWeights: m.weights }).applyToMesh(mesh);
      mesh.material = Object.assign(new (B().StandardMaterial)(`lab figure ${k} ${m.name}`, scene), { backFaceCulling: false, diffuseColor: B().Color3.FromHexString(tint), specularColor: new (B().Color3)(0.05, 0.05, 0.05) });
      Object.assign(mesh, { skeleton, parent: root, isPickable: false, alwaysSelectAsActiveMesh: true });
      return mesh;
    });
    return { skeleton, bones, meshes, from: f.from };
  }
  // (the camera fitted to the cloth where it starts, its bounds' sphere filling the view)
  function frame(points) {
    const lo = [0, 1, 2].map((e) => Math.min(...points.filter((_, k) => k % 3 === e))), hi = [0, 1, 2].map((e) => Math.max(...points.filter((_, k) => k % 3 === e)));
    stage.camera.target.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 + lift, (lo[2] + hi[2]) / 2);
    const reach = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    Object.assign(stage.camera, { radius: Math.max(0.3, (FIT * reach) / Math.sin(stage.camera.fov / 2)), alpha: run.setup.view ?? VIEW[0], beta: VIEW[1] });
  }
  // (and following the cloth or its framing, eased, once its middle leaves the middle of the view; paused where it falls
  // through the ground, as the incline's patch does off its plane)
  function follow(dt) {
    const framing = run.setup.framing?.(run.t), c = [0, 0, 0]; let n = 0;
    for (const x of framing ? [framing] : run.cloths.map(({ cloth }) => (cloth.started ? cloth.x : cloth.anchors))) for (let o = 0; o < x.length; o += 3, n++) for (let e = 0; e < 3; e++) c[e] += x[o + e];
    if (c[1] / n + lift < 0) lab.playing = false;
    const at = new (B().Vector3)(c[0] / n, Math.max(c[1] / n + lift, 0.1), c[2] / n), cam = stage.camera;
    if (at.subtract(cam.target).length() > FOLLOW * cam.radius) following = true;
    if (!following) return;
    cam.target.copyFrom(B().Vector3.Lerp(cam.target, at, Math.min(1, 3 * dt)));
    if (at.subtract(cam.target).length() < 0.02 * cam.radius) following = false;
  }
  function draw() {
    if (!framed && run.cloths.every((c) => c.cloth.started)) { framed = true; frame(run.setup.framing?.(run.t) ?? run.cloths.flatMap((c) => Array.from(c.cloth.x))); }
    let inStore = false;
    for (const p of parts) {
      if (drawnInStore(p)) {
        const pool = run.pool, into = intoOf(pool, scene.getEngine());
        drawShare(p.cloth, 1); drawPool(pool, scene.getFrameId(), into.raw); wireToStore(p, into, storedDraw(p, run.settings.distance ?? 0));
        inStore = true;
        continue;
      }
      const { cloth, asset } = p.entry, x = cloth.started ? cloth.x : cloth.anchors;
      unwire(p); clothNormals(asset, x, p.normals);
      p.positions.set(x); p.normalsDrawn.set(p.normals); p.mesh.updateVerticesData(B().VertexBuffer.PositionKind, p.positions); p.mesh.updateVerticesData(B().VertexBuffer.NormalKind, p.normalsDrawn);
    }
    // (the figures at the time of the cloth drawn: now where the store draws it, else when its points were read)
    placeLabels();
    const skin = figures.length && run.setup.skinAt(inStore ? run.t : reader.at ?? run.t, 0);
    for (const f of figures) f.bones.forEach((bone, j) => { B().Matrix.FromArrayToRef(skin, 16 * (f.from + j), bone.getLocalMatrix()); bone.markAsDirty(); });
    let k = 0;
    for (const b of run.bodies) { const placed = capsulesOf(b); for (let o = 0; o < placed.length; o += 8, k++) capsules[k] = capsuleAt(capsules[k], placed, o, k); }
  }
  // (each label's text LABEL_M tall, within LABEL_PX on screen, a 1.4th of its backing; hidden where it meets a nearer
  // one, fading as it shrinks from the least size to LABEL_GONE)
  function placeLabels() {
    const V = B().Vector3, cam = stage.camera, engine = scene.getEngine(), w = engine.getRenderWidth(), h = engine.getRenderHeight();
    const perPx = (2 * Math.tan(cam.fov / 2)) / h, port = cam.viewport.toGlobal(w, h), shown = [];
    const near = labels.map((l) => ({ l, d: V.Distance(cam.globalPosition, l.getAbsolutePosition()) })).sort((a, b) => a.d - b.d);
    for (const { l, d } of near) {
      const wanted = LABEL_M / (perPx * d), px = Math.min(Math.max(wanted, LABEL_PX[0]), LABEL_PX[1]);
      l.scaling.setAll((1.4 * px * perPx * d) / l.metadata.tall);
      const at = V.Project(l.getAbsolutePosition(), B().Matrix.IdentityReadOnly, scene.getTransformMatrix(), port);
      const box = { x: at.x, y: at.y, h: 0.7 * px, w: (0.7 * px * l.metadata.wide) / l.metadata.tall };
      const hidden = at.z < 0 || at.z > 1 || shown.some((o) => Math.abs(o.x - box.x) < o.w + box.w && Math.abs(o.y - box.y) < o.h + box.h);
      l.visibility = hidden ? 0 : Math.min(1, Math.max(0, (wanted - LABEL_GONE) / (LABEL_PX[0] - LABEL_GONE)));
      l.isVisible = l.visibility > 0;
      if (l.isVisible) shown.push(box);
    }
  }
  // a capsule mesh from its ends and radii (8 numbers at o), made again when its radii change
  function capsuleAt(mesh, c, o, k) {
    const V = B().Vector3, a = new V(c[o], c[o + 1], c[o + 2]), b = new V(c[o + 3], c[o + 4], c[o + 5]), axis = b.subtract(a), length = axis.length();
    const radii = `${c[o + 6]},${c[o + 7]},${length.toFixed(4)}`;
    if (mesh?.metadata !== radii) {
      mesh?.dispose(false, true);
      mesh = B().MeshBuilder.CreateCapsule(`lab capsule ${k}`, { radiusTop: c[o + 7], radiusBottom: c[o + 6], height: length + c[o + 6] + c[o + 7], tessellation: 24 }, scene);
      mesh.material = Object.assign(new (B().StandardMaterial)(`lab capsule ${k}`, scene), { diffuseColor: new (B().Color3)(0.45, 0.47, 0.5), alpha: 0.85 });
      Object.assign(mesh, { metadata: radii, parent: root, isPickable: false });
    }
    mesh.position.copyFrom(a.add(b).scale(0.5));
    const up = length > 1e-9 ? axis.scale(1 / length) : V.Up();
    mesh.rotationQuaternion = B().Quaternion.FromUnitVectorsToRef(V.Up(), up, mesh.rotationQuaternion ?? new (B().Quaternion)());
    return mesh;
  }

  // one frame: built again if what it shows changed, stepped by the time passed while it plays (a step of 1/60 s at most), drawn
  let owed = 0, last = null;
  function step() {
    const now = performance.now(), dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000); last = now;
    build(); if (!run) return;
    // (held while its pool moves to another device, as the solver holds it)
    lab.status = run.pool.switching ? `Moving to ${deviceName(run.pool.wanted)}` : '';
    if (lab.status) return;
    if (seekTo != null) { lab.time = Math.max(0, Math.min(lab.seconds, seekTo)); run.restart(lab.time); reader.restart(); seekTo = null; labTrack.length = 0; }
    if (lab.playing) {
      // (a step a frame at most, a step's time owed at most beyond it: a slow frame drops time rather than piling up steps)
      owed = Math.min(owed + dt, 2 * DT);
      if (owed >= DT && lab.time < lab.seconds) { owed -= DT; run.step(DT); lab.time = run.t; labTrack.push([run.t, run.now.activity]); }
      if (lab.time >= lab.seconds) lab.playing = false;
    }
    draw(); if (lab.playing) follow(dt);
    if ((since += dt) >= READ) { since = 0; Object.assign(lab, { readouts: readoutsNow(run), device: deviceName(run.pool.device), age: Math.max(0, run.t - (run.pointsAt ?? reader.at)) }); }
  }
  let seekTo = null;
  const view = defineView({
    area: () => area, scene, canvas: scene.getEngine().getRenderingCanvas(), host, lab: true,
    world: () => stage.world, followed: () => null, history: () => null, tree: () => null, layout: () => null, source: () => null,
    playing: () => lab.playing, scrubbing: () => !lab.playing, time: () => lab.time, shownAt: () => 0,
    pause: () => { lab.playing = false; }, scrubTo: (t) => { lab.playing = false; seekTo = t; }, retrace: () => ((seekTo = lab.time), true),
  });
  const leave = view.dispose, player = Object.assign(view, {
    step,
    play(on = !lab.playing) { if (on && lab.time >= lab.seconds) seekTo = 0; lab.playing = on; },
    dispose() { labViews.delete(player); leave(); drop(); root.dispose(); },
    // (what it runs, its reader and its camera, for checks)
    run: () => run,
    reader: () => reader,
    camera: () => stage.camera,
  });
  labViews.add(player);
  return player;
}
