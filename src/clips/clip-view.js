// A Clip played in a 3D Viewport that shows a Clip (playground/shows.js): the followed Character again (else the
// project's default), cast on that viewport's stage with a runtime of its own (playground/character.js castOn), playing
// the Clip preview (preview.js) on its flat ground at the Clip editor's playhead, on a clock of its own, so the play
// scene and its Timeline go on untouched. Each is a 3D Viewport instance (viewport/instances.js) with all its
// capabilities: its history is the Clip played through once from its start, so the onion skins, the sprite sheet and the
// motion curves show the Clip about the playhead. Its camera keeps the place it frames as the root moves the body.
import { reactive, shallowRef } from 'vue';
import { state, run, saving } from '@/aya.js';
import { characterSetup } from '@/motion/characters.js';
import { babylonWorld } from '@/engines/babylon/index.js';
import { createTree } from '@/timeline/tree.js';
import { unpack } from '@/timeline/frame.js';
import { retrace } from '@/timeline/live.js';
import { defineView } from '@/viewport/instances.js';
import { followed, defaultCharacter, modelFor, castOn, release, simulate, drawBody, framesOf } from '@/playground/character.js';
import { overlays, shown } from '@/playground/overlays.js';
import { asViewed } from '@/playground/view-model.js';
import { nodeOverlays } from '@/viewport/node-overlays.js';
import { viewFor } from '@/nodes/view.js';
import { draft, sourceVersion } from './library.js';
import { preview } from './preview.js';
import { clipEditor, playedLength, shownClip, shownKey, chooseEditor } from './editor.js';
import { contentTime } from './time-warp.js';
import { isOrtho, setOrtho } from '@/playground/navigation.js';
import { liveSetup, liveNow } from '@/mocap/live-view.js';

// the clock the Clip viewports share: time, s into the Clip; playing, whether it runs; seek, a time asked once; status,
// what loading the Character says
export const clipPlayer = reactive({ time: 0, playing: true, seek: null, status: '' });
// the skeleton of the Character a Clip viewport plays (null till one loads), for drawings with no Character playing
export const clipSkeleton = shallowRef(null);
// (s: a step of the history; the longest step played; how often the Character played is looked for; how long what the
// Clip plays rests before its history is played again; ms between keeping where a moving camera looks)
const STEP = 1 / 60, LONGEST = 0.1, CHECK = 0.5, SETTLE = 0.15, MOVED = 400;
// (s the history holds the Clip's first frame before it records, so the body has settled as the live one has)
const REST = 0.5;
let seeks = 0;

// asked of the Clip editor's clock: play or pause, or a time to show
export const setClipPlaying = (on) => { clipPlayer.playing = on; chooseEditor(); };
export const seekClipPlayer = (t) => { clipPlayer.seek = { at: t, id: ++seeks }; clipPlayer.time = t; chooseEditor(); };
// the frame shown run again, on the Character when the Clip plays there, else in the Clip viewports
export const retraceClip = () => (preview.character ? retrace() : (seekClipPlayer(clipPlayer.time), true));
// the time in the Clip shown
const timeShown = () => { const length = playedLength.value; return preview.loop && length > 0 ? clipPlayer.time % length : clipPlayer.time; };

// (`live`, in a Mocap viewport: the capture laid over it, standing or over the Clip)
const setupOf = (c, live) => { const block = state.value.characters?.[c.block.id] ?? c.block; return live ? liveSetup(block, c.model, live) : characterSetup(block, state.value, c.model, { preview: true }); };
// the Character it plays: the one followed in Play (its runtime's model), else the project's default, as `key` names it
function characterNow() {
  const p = followed(); if (p?.bound) return { block: p.block, model: p.model, key: keyOf(p.block) };
  const id = defaultCharacter(), kept = id && state.value.characters?.[id], block = kept && { ...asViewed(kept), id };
  return block ? { block, key: keyOf(block) } : null;
}
const keyOf = (block) => [block.id, block.drawn?.model, block.drawn?.skeleton, block.pipeline, block.detail].join('|');
// (its runtime's model, loaded here when no Character plays it)
async function withModel(c) {
  if (c.model) return c;
  const { drawn } = c.block;
  if (drawn?.model && !drawn.skeleton) await saving.setup(() => run('skeleton.detect', { model: drawn.model }));
  return { ...c, model: await modelFor(c.block) };
}
const playedNow = () => [preview.clip, preview.base, preview.facing, preview.root, preview.speed, preview.loop, preview.inputs, preview.shown(), state.value, sourceVersion.value];
// (the history is played only while something shows it)
const historyShown = (view) => (shown('onion') && (overlays.onionGhosts || overlays.onionCurves)) || view.sheet?.on;

// The Clip played on a stage (viewport/stage.js makeStage) in `area`, under `host`: a 3D Viewport instance with
// step(dt) to call each frame, frameBones(names) and dispose(); the first one made keeps the shared clock. `live()`, in a
// Mocap viewport, says how the capture plays (live-view.js).
const players = new Set();
export function playClipOn(stage, { area, host, live = () => null }) {
  const world = babylonWorld(stage.scene);
  let copy = null, frames = null, tree = null, building = null, since = CHECK, played = [], settle = 0, handled = 0, framing = [], again = null;
  const intentOf = (seek) => { const view = viewFor(copy.block.id, shown('nodes'), false); return { ...(seek && { seek }), ...(view && { view }) }; };

  // (the copy for the Character played, cast again when it changes, looked for every CHECK s)
  function ensure(dt) {
    if (building || (since += dt) < CHECK) return;
    since = 0;
    const now = characterNow(); if (!now || now.key === copy?.key) return;
    clipPlayer.status = 'Loading the Character';
    building = withModel(now).then(async (c) => {
      const p = await castOn(stage.scene, world, c.block, c.model, setupOf(c, live()), { at: [0, 0], heading: 0 });
      p.bound?.model.show(true);
      if (copy) release(copy);
      copy = Object.assign(p, { key: c.key }); frames = framesOf(copy, stage.camera); played = [];
      clipSkeleton.value = c.model.skeleton; clipPlayer.status = ''; seekClipPlayer(clipPlayer.time);
    }).catch((e) => { clipPlayer.status = e.message; }).finally(() => { building = null; });
  }
  // the Clip played through once from its start, a step at a time, as the history the capabilities show; the frame shown
  // is put back as it was, so showing the history never moves it
  function playThrough() {
    const length = Math.max(playedLength.value, STEP), rate = preview.speed > 0 ? preview.speed : 1;
    const shown = { state: copy.character.save(), copy: { ...copy, at: [...copy.at], contact: { ...copy.contact } } };
    tree = createTree({ stride: frames.layout.stride, seconds: length + 1, start: -STEP * rate });
    copy.character.place([0, 0], 0); Object.assign(copy, { at: [0, world.ground(0, 0) ?? 0, 0], heading: 0 });
    for (let t = 0; t < REST; t += STEP) simulate(copy, STEP, intentOf({ at: 0, id: ++seeks }));
    for (let k = 0; k * STEP * rate <= length + 1e-9; k++) {
      const intent = intentOf(k ? null : { at: 0, id: ++seeks });
      simulate(copy, STEP, intent);
      tree.push({ dt: STEP * rate, input: intent, played: copy.character.played?.() ?? null, pose: frames.capture() });
    }
    copy.character.load(shown.state); Object.assign(copy, shown.copy);
  }
  // the body moved to where the history has it at time t, the camera keeping its place by it
  function placeAt(t) {
    const h = tree?.path(tree.tip); if (!h?.count) return;
    const { at, heading } = unpack(frames.layout, h.pose(h.frameAt(t)));
    stage.camera.target.addInPlaceFromFloats(at[0] - copy.at[0], 0, at[2] - copy.at[2]);
    Object.assign(copy, { at, heading });
  }
  // (what it plays changing: its setup again, and its history played again once the change rests, or at once while a
  // gesture drafts it, so the ghosts follow the drag)
  function configured(dt) {
    const now = [...playedNow(), ...liveNow(live())];
    if (!now.every((v, k) => v === played[k])) { if (played.length) copy.character.configure(setupOf(copy, live())); played = now; settle = draft.value ? 0 : SETTLE; tree = null; if (!clipPlayer.playing) again = { at: clipPlayer.time }; }
    if (!historyShown(view)) return void (tree = null);
    if (!tree && (settle -= dt) <= 0) playThrough();
  }
  // one frame: the runtime stepped by the time passed while the clock runs, or to a seek, and drawn
  function step(dt) {
    ensure(dt); if (!copy) return;
    configured(dt);
    // (paused, the frame shown runs again when what it plays changed)
    // (the clock's seek once per player, as each Clip viewport takes it; else the frame shown, run again where it is)
    const lead = players.values().next().value === player, asked = clipPlayer.seek?.id !== handled ? clipPlayer.seek : null, seek = asked ?? again, by = Math.min(LONGEST, dt);
    again = null;
    if (clipPlayer.playing || seek) {
      const at = [...copy.at], was = timeShown();
      if (asked) handled = asked.id;
      simulate(copy, by, intentOf(seek));
      stage.camera.target.addInPlaceFromFloats(copy.at[0] - at[0], 0, copy.at[2] - at[2]);
      if (lead) clipPlayer.time = seek ? seek.at : clipPlayer.time + by * preview.speed;
      if (seek || timeShown() < was) placeAt(timeShown());
      if (lead && !preview.character && clipEditor.shown) clipEditor.time = contentTime(shownClip.value, timeShown());
      nodeOverlays.show(copy, copy.character.inspect().overlays ?? null);
    }
    if (!copy.pose) return;
    drawBody(copy, copy, world.ground);
    if (framing) { player.frameBones(framing); framing = null; }
  }

  const view = defineView({
    area: () => area, scene: stage.scene, canvas: stage.scene.getEngine().getRenderingCanvas(), host,
    world: () => world, followed: () => copy, history: () => tree?.path(tree.tip) ?? null, tree: () => tree, layout: () => frames?.layout ?? null, source: () => frames,
    playing: () => clipPlayer.playing, scrubbing: () => !clipPlayer.playing, time: timeShown, shownAt: (h) => h.frameAt(timeShown()),
    pause: () => setClipPlaying(false), scrubTo: seekClipPlayer, retrace: () => (seekClipPlayer(clipPlayer.time), true),
  });
  // (m the bones' extent is held at least, so one bone still frames its limb; the radius per metre of it; the tilt; the
  // whole body when none are given)
  const LEAST = 0.3, FIT = 3.2, BETA = 1.4, BODY = ['Head', 'LeftAnkle', 'RightAnkle', 'LeftWrist', 'RightWrist'];
  const jointAt = (name) => copy.drawn[copy.model.skeleton.names.indexOf(name)];
  const leave = view.dispose, player = Object.assign(view, {
    step,
    // the camera framing the bones a Clip keys from the body's front, close enough to fill the view (once drawn)
    frameBones(names) {
      const at = copy?.drawn ? (names.length ? names : BODY).map(jointAt).filter(Boolean) : [];
      if (!at.length) return void (framing = names);
      const lo = [0, 1, 2].map((k) => Math.min(...at.map((j) => j[k]))), hi = [0, 1, 2].map((k) => Math.max(...at.map((j) => j[k])));
      const size = Math.max(LEAST, Math.hypot(...hi.map((v, k) => v - lo[k])));
      stage.camera.target.set(...lo.map((v, k) => (v + hi[k]) / 2));
      Object.assign(stage.camera, { radius: size * FIT, alpha: Math.PI / 2 - copy.heading, beta: BETA });
    },
    // the camera about the body: turned, tilted, how far, aimed where from the body's root, orthographic or not
    cameraOf() {
      const c = stage.camera, at = copy?.at ?? [0, 0, 0], round = (v) => Math.round(v * 1000) / 1000;
      return { alpha: round(c.alpha), beta: round(c.beta), radius: round(c.radius), aim: [c.target.x - at[0], c.target.y - at[1], c.target.z - at[2]].map(round), ortho: isOrtho(c) };
    },
    placeCamera({ alpha, beta, radius, aim, ortho }) {
      const at = copy?.at ?? [0, 0, 0];
      stage.camera.target.set(at[0] + aim[0], at[1] + aim[1], at[2] + aim[2]);
      Object.assign(stage.camera, { alpha, beta, radius });
      setOrtho(stage.camera, ortho);
    },
    // (where its Character stands and its joints by name, for checks)
    shows: () => copy && { at: [...copy.at], joints: Object.fromEntries(copy.model.skeleton.names.map((n, b) => [n, [...(copy.joints?.[b] ?? [])]])) },
    dispose() { players.delete(player); stage.camera.onViewMatrixChangedObservable.remove(moved); leave(); if (copy) release(copy); copy = null; },
  });
  // (where it looks, at most every MOVED ms while the camera moves, which it does each frame as it follows the root; for
  // the Clip shown when it moved, skipped when the Clip changed meanwhile)
  let waiting = false;
  const moved = stage.camera.onViewMatrixChangedObservable.add(() => {
    if (waiting) return;
    const key = shownKey(); waiting = true;
    setTimeout(() => { waiting = false; if (copy && key === shownKey()) cameraMoved.forEach((f) => f(player.cameraOf(), key)); }, MOVED);
  });
  players.add(player);
  return player;
}
// every Clip viewport framing the bones `names`
globalThis.aya = { ...globalThis.aya, clipViews: () => [...players].map((p) => p.shows()) };
export const frameBones = (names) => players.forEach((p) => p.frameBones(names));
// every Clip viewport's camera put where one was kept (cameraOf)
export const placeCamera = (camera) => players.forEach((p) => p.placeCamera(camera));
// told, a moment after a Clip viewport's camera moves, where it looks for the Clip shown then: (camera, key)
export const cameraMoved = new Set();
