// The 3D Viewport's stage: the engine, scene and world, the camera and its views, fullscreen and the paced frame loop.
// The camera follows the stage's body, which the playing Character carries. makeStage is the stage alone, on a canvas of
// its own: Play's stage is one, wired to the view's controls (startStage), and a Clip's 3D Viewport another.
import { makeWorld, KIND } from './world.js';
import { LOW_LATENCY } from '@/ui/canvas.js';
import { padListeners } from '@/input/devices.js';
import { FOV } from '@/motion/camera.js';
import { pref } from '@/store/device.js';
import { toast } from '@/ui/toast.js';
import { buildsAhead } from './programs.js';

const $ = (id) => document.getElementById(id), HEAD = 1.6; // (m: the head over the feet)

// What the stage holds, for the modules that drive it (and scripts in the page, as window.ayaViewport): the scene, its
// camera, world, body and timing once it runs, loadLevel to change scene; what they set on it: the gym level to lay,
// the frame pacing, a follow camera of their own, the shadow quality, whether the Free view is on, and what holds the
// next frame (holds: each a function true while it does, as a frame being filmed or a script running in Every Frame sync).
export const viewport = { scene: null, camera: null, world: null, body: null, timing: null, loadLevel: null, level: null, pacing: null, follow: null, shadows: 'medium', free: false, holds: new Set() };
globalThis.ayaViewport = viewport;

// The engine on `canvas`: WebGPU's when Preferences > System picked it as the page loaded and the browser has it, else
// WebGL 2's, saying so once
const BACKEND = pref('aya:backend', 'webgl2');
let toldFallback = false;
async function webGpuOn(canvas) {
  try {
    if (!(await BABYLON.WebGPUEngine.IsSupportedAsync)) return null;
    // (where the adapter has them: subgroups, for the cloth's collider walks run one together, and float textures that can be filtered, for an SDF editor project's sky)
    const engine = new BABYLON.WebGPUEngine(canvas, { antialias: true, setMaximumLimits: true, deviceDescriptor: { requiredFeatures: ['subgroups', 'float32-filterable'] } });
    await engine.initAsync();
    return buildsAhead(engine);
  } catch { return null; }
}
async function engineOn(canvas) {
  const gpu = BACKEND === 'webgpu' && (await webGpuOn(canvas));
  if (gpu) return gpu;
  if (BACKEND === 'webgpu' && !toldFallback) { toldFallback = true; toast('WebGPU is not available here: drawing with WebGL 2'); }
  return new BABYLON.Engine(canvas, true, LOW_LATENCY);
}

// A stage on `canvas`: its engine and scene, a world of `kind` (a level's `level`), a camera orbiting the world's start,
// and a frame loop paced as Play's, each frame calling stage.step(dt) before it draws and stage.drawn(now) after:
// { engine, scene, camera, world, body, timing, mark, step, drawn, dispose() }
export async function makeStage(canvas, { kind = KIND, level = viewport.level } = {}) {
  const V = BABYLON.Vector3;
  const engine = await engineOn(canvas), scene = new BABYLON.Scene(engine);
  canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false }); // (the wheel zooms the view, never scrolls the page)
  const world = makeWorld(scene, 1, kind, level), camera = new BABYLON.ArcRotateCamera('cam', -Math.PI / 2, 1.35, 5, new V(world.start[0], 0.9, world.start[2]), scene);
  camera.layerMask = 1; camera.attachControl(canvas, true); camera.lowerRadiusLimit = 0.5; camera.minZ = 0.1; // (the spring arm, below, may bring it this close)
  const timing = { frames: [], parts: {} }, mark = (name, from) => { const now = performance.now(); timing.parts[name] = (timing.parts[name] ?? 0) * 0.95 + (now - from) * 0.05; return now; };
  const stage = { engine, scene, camera, world, body: { position: [...world.start], heading: 0, base: null, groundAt: world.groundAt }, timing, mark, step: () => {}, drawn: () => {} };
  const resizing = new ResizeObserver(() => engine.resize()); resizing.observe(canvas.parentElement ?? canvas);
  // frame pacing: the display's refresh measured, then a frame drawn on every k-th refresh, as the page asks
  // (viewport.pacing, Aya's Time; PACE when it asks none): uncapped, k 1; a cap, the k nearest it; adaptive, k 1, 2
  // or 4 (240, 120, 60 on a 240 Hz display, never under the least rate), so frames come evenly: k doubles when over late of a
  // window's frames come late (1.3 times their time) and halves after calm clean windows whose work fits room of the
  // faster rate's time (windows of `window` ms, so recovering takes as long at any rate)
  const PACE = { mode: 'adaptive', window: 1000, late: 0.1, calm: 2, room: 0.75, least: 120 }, RATES = [60, 75, 90, 120, 144, 165, 240];
  const pace = { hz: null, ticks: [], tick: 0, k: 1, seen: 0, lates: 0, work: 0, clean: 0, last: null, from: 0 };
  timing.pace = pace;
  const pacing = () => viewport.pacing ?? PACE;
  const paced = (t) => {
    if (!pace.hz) { pace.ticks.push(t); if (pace.ticks.length < 61) return true; const d = pace.ticks.slice(1).map((x, i) => x - pace.ticks[i]).sort((a, b) => a - b)[30]; pace.hz = RATES.reduce((a, r) => (Math.abs(1000 / r - d) < Math.abs(1000 / a - d) ? r : a)); }
    const { mode, cap } = pacing(); if (mode !== 'adaptive') pace.k = mode === 'cap' ? Math.max(1, Math.round(pace.hz / cap)) : 1;
    return ++pace.tick % pace.k === 0;
  };
  const judge = (now, work) => {
    const P = pacing(), target = 1000 * pace.k / pace.hz; if (pace.last !== null && now - pace.last > 1.3 * target) pace.lates++; pace.last = now; pace.work = Math.max(pace.work, work);
    pace.seen++; if (now - pace.from < P.window) return;
    if (P.mode !== 'adaptive') pace.clean = 0;
    else if (pace.lates > P.late * pace.seen && pace.k * 2 <= Math.min(4, pace.hz / P.least)) { pace.k *= 2; pace.clean = 0; }
    else if (pace.lates === 0 && pace.k > 1 && pace.work < P.room * 1000 * (pace.k / 2) / pace.hz) { if (++pace.clean >= P.calm) { pace.k = Math.max(1, Math.floor(pace.k / 2)); pace.clean = 0; } }
    else pace.clean = 0;
    pace.seen = pace.lates = pace.work = 0; pace.from = now;
  };
  let last = performance.now();
  const held = () => { for (const holds of viewport.holds) if (holds()) return true; return false; };
  engine.runRenderLoop(() => {
    if (held() || !paced(performance.now())) return;
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); timing.frames.push([now, now - last]); last = now;
    stage.world.follow(stage.body.position);
    stage.step(dt, now); scene.render(); mark('render', now); judge(now, performance.now() - now);
    while (timing.frames.length && now - timing.frames[0][0] > 2000) timing.frames.shift();
    stage.drawn(now);
  });
  stage.dispose = () => { resizing.disconnect(); stage.world.dispose(); engine.dispose(); };
  return stage;
}

// Play's stage, on the view's canvas and wired to its controls: the views, fullscreen, the world chosen, the frame's
// statistics, and the camera following the body
export async function startStage() {
  const V = BABYLON.Vector3, stage = Object.assign(await makeStage($('view')), { view: 'follow', looked: -Infinity }), { engine, scene, camera, timing } = stage;
  Object.assign(viewport, { scene, camera, body: stage.body, world: stage.world, timing });
  // (the mouse captured by a press on the view (input/devices.js) turns the camera; a Character's framing keeps its pitch)
  const LOOK = 0.003, cam = camera;
  addEventListener('mousemove', (e) => { if (document.pointerLockElement !== $('view')) return; const beta = cam.beta - e.movementY * LOOK; cam.alpha -= e.movementX * LOOK; cam.beta = $('play')?.dataset.character ? beta : Math.max(stage.view === 'first' ? 0.15 : 0.3, Math.min(stage.view === 'first' ? 2.9 : 1.55, beta)); stage.looked = performance.now(); });
  $('view').addEventListener('pointerdown', () => (stage.looked = performance.now()));
  addEventListener('resize', () => engine.resize());

  // Another world in place of this one (?world= kept in step): the old one let go with all it drew, and the body at its
  // start, or where it stands with Keep place on and ground there
  const loadLevel = (kind, level = viewport.level) => {
    const p = stage.body.position, keep = $('keepPlace')?.checked;
    stage.world.dispose(); const w = (stage.world = viewport.world = makeWorld(scene, 1, kind, level));
    const at = keep && Math.max(Math.abs(p[0]), Math.abs(p[2])) < w.extent ? [p[0], w.groundAt(p[0], p[2]), p[2]] : [...w.start];
    Object.assign(stage.body, { position: at, base: null, groundAt: w.groundAt }); cam.target.set(at[0], at[1] + 0.9, at[2]);
    $('world').value = kind; const u = new URL(location.href); u.searchParams.set('world', kind); history.replaceState(history.state, '', u);
    dispatchEvent(new CustomEvent('aya-scene', { detail: { kind } }));
  };
  $('world').value = KIND; $('world').onchange = () => loadLevel($('world').value);
  viewport.loadLevel = loadLevel;

  // the camera follows the body's travel at a steady height over the ground it stands on (no bob with each step), eased
  // on a FOLLOW s half-life of time, so its smoothness does not hang on the frame rate
  // camera views, cycled by V, the right stick's click (R3) or the View button, as games toggle the camera: follow (the
  // wheel sets its distance), first person at the eyes (mouse look; the wheel sets the field of view), and top, from
  // above turned with the body's heading (the wheel sets its height)
  const FOLLOW = 0.15, VIEWS = ['follow', 'first', 'top'], EYE = { up: 0.08, ahead: 0.12 };
  const keep = { follow: { radius: 5, beta: 1.35 }, top: { radius: 9 } };
  const limits = (lo, hi) => { cam.lowerRadiusLimit = lo; cam.upperRadiusLimit = hi; };
  const setView = (next) => {
    if (stage.view === 'follow') keep.follow = { radius: cam.radius, beta: cam.beta }; else if (stage.view === 'top') keep.top = { radius: cam.radius };
    stage.view = next; cam.fov = FOV.normal; cam.minZ = next === 'first' ? 0.05 : next === 'follow' ? 0.1 : 1; // (follow: the arm may bring it close)
    if (next === 'first') { limits(1, 1); cam.radius = 1; cam.beta = 1.5; }
    else if (next === 'top') { limits(3, 40); cam.radius = keep.top.radius; }
    else { limits(ARM.least, null); cam.radius = keep.follow.radius; cam.beta = keep.follow.beta; }
    $('viewName').textContent = next;
  };
  const cycleView = () => setView(VIEWS[(VIEWS.indexOf(stage.view) + 1) % VIEWS.length]);
  addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !e.repeat && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) cycleView(); });
  // fullscreen (the button, F): the 3D Viewport's area fills the screen, its header and text info with it, as Blender's
  // fullscreen area, through the browser's fullscreen where it allows one (not on an iPhone's Safari: there it fills the
  // page). The page goes fullscreen, not the area, so its menus and popovers, drawn over the page, still show. The 3D view
  // follows its size whenever it changes
  const play = $('play'), area = () => play.closest('[data-area]') ?? play, page = document.documentElement, toggleFull = () => {
    const on = !area().classList.contains('max'); area().classList.toggle('max', on);
    if (on) (page.requestFullscreen ?? page.webkitRequestFullscreen)?.call(page)?.catch?.(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  $('full').addEventListener('click', (e) => { e.stopPropagation(); toggleFull(); });
  addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) toggleFull(); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) area().classList.remove('max'); });
  $('tView').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleView(); });
  $('view').addEventListener('wheel', (e) => { if (stage.view === 'first') cam.fov = Math.max(FOV.least, Math.min(FOV.most, cam.fov * Math.exp(e.deltaY * 0.001))); }, { passive: true });
  padListeners.add((control, down) => { if (down && control === 'rightStickPress') cycleView(); });
  const ease = (dt, half) => 1 - Math.exp(-dt * Math.LN2 / half), turnTo = (a, goal, k) => a + Math.atan2(Math.sin(goal - a), Math.cos(goal - a)) * k;
  const follow = (dt, head) => {
    const b = stage.body, t = cam.target;
    if (stage.view === 'first') { // (the camera sits at the eyes: the target is put where an arc of radius 1 about it lands the camera there)
      const h = b.heading, eye = [head[0] + Math.sin(h) * EYE.ahead, head[1] + EYE.up, head[2] + Math.cos(h) * EYE.ahead], a = cam.alpha, be = cam.beta;
      t.set(eye[0] - Math.cos(a) * Math.sin(be), eye[1] - Math.cos(be), eye[2] - Math.sin(a) * Math.sin(be)); return;
    }
    if (stage.view === 'top') { cam.beta += (0.06 - cam.beta) * ease(dt, 0.2); cam.alpha = turnTo(cam.alpha, -Math.PI / 2 - b.heading, ease(dt, 0.35)); }
    // (a host's follow camera in place of the spring arm below: Aya's, playground/camera.js)
    if (stage.view === 'follow' && viewport.follow) return viewport.follow(dt, cam, b);
    const goal = [b.position[0], (b.base ?? 0) + 0.9, b.position[2]], k = ease(dt, FOLLOW);
    t.set(...['x', 'y', 'z'].map((a, i) => t[a] + (goal[i] - t[a]) * k));
    if (stage.view === 'follow') arm(dt);
  };
  // the camera's spring arm, as third-person games keep a wall out of the view: a ray from the body back to where the
  // camera would be finds the first wall or ground in the way; the camera comes in to ARM.gap m in front of it at once
  // and goes back out on an ARM.out s half-life once the way clears (the distance asked, by the wheel, is kept)
  const ARM = { step: 0.2, least: 0.5, gap: 0.25, out: 0.3, wheel: 1.5 },
    reach = { wanted: null, set: null };
  const arm = (dt) => {
    if (reach.set === null || Math.abs(cam.radius - reach.set) > 1e-3) reach.wanted = Math.max(ARM.wheel, cam.radius); // (the wheel, or a change of view, set it)
    const a = cam.alpha, be = cam.beta, way = new V(Math.cos(a) * Math.sin(be), Math.cos(be), Math.sin(a) * Math.sin(be));
    const box = scene.pickWithRay(new BABYLON.Ray(cam.target.clone(), way, reach.wanted), (m) => m.metadata?.obstacle), t = cam.target; // (the terrain is a height function: walked along the ray, not traced through its triangles)
    let hit = box?.hit ? box.distance : Infinity; for (let s = ARM.step; s < Math.min(hit, reach.wanted); s += ARM.step) if (t.y + way.y * s < stage.world.terrain(t.x + way.x * s, t.z + way.z * s) + ARM.gap) { hit = s; break; }
    const room = hit < Infinity ? Math.max(ARM.least, hit - ARM.gap) : reach.wanted;
    cam.radius = reach.set = room < cam.radius ? room : cam.radius + (room - cam.radius) * ease(dt, ARM.out);
  };
  // (the body as it stands, its head over its feet)
  const stand = (dt, now) => { const b = stage.body; return { dt, head: [b.position[0], (b.base ?? b.position[1]) + HEAD, b.position[2]], at: now }; };
  stage.step = (dt, now) => { const played = stand(dt, now); follow(played.dt, played.head); };
  stage.drawn = (now) => { const text = statsOf(timing, now), perf = $('perf'); if (text && perf) perf.textContent = text; };
  return stage;
}

// A stage's statistics, as its text info shows them, at most twice a second (null between)
export function statsOf(timing, now) {
  if (now - (timing.shown ?? 0) <= 500) return null;
  const pace = timing.pace; timing.shown = now; const f = timing.frames.map((x) => x[1]), mean = f.reduce((a, b) => a + b, 0) / (f.length || 1);
  return `${Math.round(1000 / mean)} fps${pace.hz ? ` (cap ${Math.round(pace.hz / pace.k)} of ${pace.hz} Hz)` : ''} · frame ${mean.toFixed(1)} ms, worst ${Math.max(...f).toFixed(0)} · ${Object.entries(timing.parts).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · ')}`;
}
