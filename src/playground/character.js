// The 3D Viewport plays a Character: its pipeline's model at its level of detail, its layer
// stack, styles and rules (characterSetup), asked by the same keys, gamepad and touch stick as the rig, on the rig's
// scene and world. While one plays the stage's body follows it, so the camera
// and the world's streaming follow it too. Edits to the Character apply as it plays; a new pipeline, detail or model
// loads it again beside the one playing, which it replaces in one frame. Each other player plays a Character of their
// own beside it, as couch co-op games join a pad (input/players.js joinPads; motion/crowd.js keeps them apart).
import { reactive, watch } from 'vue';
import { stages } from '@/motion/stages.js';
import { controlModel, learns } from '@/motion/model.js';
import { state, run, PROJECT, saving } from '@/aya.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { characterSetup, modesOf, withModes } from '@/motion/characters.js';
import { createCharacter, gaitScale } from '@/motion/runtime.js';
import { loadModel } from '@/motion/model.js';
import { modelFile } from '@/motion/motion.commands.js';
import { worldPose, watchedAt, pipelineOf, trackRecorder } from '@/motion/runtimes/pipeline.js';
import { posedBetween } from '@/motion/skeleton-retarget.js';
import { bindSkeleton, applyPose, applyShapes, previewPose, textLabel, debugDraw, showThings, shadowsOf, loadAside, readyAside, disposeAside, offerMarker, planLines } from '@/engines/babylon/index.js';
import { between } from '@/motion/time.js';
import { routing } from '@/motion/traversal/routing.js';
import { marksAhead } from '@/motion/methods/warp.js';
import { stageState, scene, sceneWorld, startView, setChecked, checked } from '../viewport/view.js';
import { overlays, shown } from './overlays.js';
import { layoutOf, pack, unpack, field, CONTACTS } from '@/timeline/frame.js';
import { CONTACT_POINTS } from '@/motion/body.js';
import { kindLabel } from '@/motion/stack.js';
import { keep, keepAlong, publish, useSource, timeline, readoutFor } from '@/timeline/live.js';
import { chosen } from '@/timeline/checks.js';
import { cameraNow, setCameraTo } from '@/timeline/camera.js';
import { driverValue, drivenData, scopeOf } from '@/motion/drivers.js';
import { selection } from '@/nodes/state.js';
import { playIntent } from '@/input/play.js';
import { SPEEDS, speedsFor } from '@/input/intent.js';
import { aimsOf } from '@/motion/camera.js';
import { driverOf, paused, players } from '@/input/players.js';
import { deviceOf } from '@/input/devices.js';
import { cameraOf, frameCast } from './camera.js';
import { handMark, withoutHand } from './bodies.js';
import { crowd, partsOf } from '@/motion/crowd.js';
import { playClock, playSteps, restartSteps } from './time.js';
import { asOwn, asViewed } from './view-model.js';
import { pref, setPref } from '../store/device.js';
import { viewport } from '../viewport/stage.js';
import { resolver, savedResolver, sourceVersion } from '../clips/library.js';
import { viewFor, lookedAt } from '../nodes/view.js';
import { nodeOverlays } from '../viewport/node-overlays.js';
import { restartCloth, switchingStores, useSimulationWhen } from '@/geometry/cloth/solver.js';
import { forgetShown } from '@/geometry/sim-history.js';
import { placedCopy, slotSkins } from '@/geometry/collider.js';
import { restSkin } from '@/geometry/collider-rest.js';
import { clipEditor } from '../clips/editor.js';
import { faceStep, geometryStep } from './face-cage.js';
import { live } from '../mocap/live-face.js';
import { offered } from '@/input/actions.js';
import { disposeProps, drawProps } from './props.js';
import { takeOff } from '@/geometry/geometry.js';

// what plays: the Character's id (none: the rig), what it does now, and why it could not play; asked: an intent a
// script asks in place of the devices (character.ask), until its time runs out; goal: a place to go (character.go_to),
// asked once with the devices' own intent, so the keys held (freerun) still count; offers: what Use takes here, nearest
// first (the runtime's offers()); speed: the rate a tape plays at (the Gym's watch); cast: each player's Character and
// what it does ([{ player, name, move }]); follows: the player slot the Timeline and the checks follow
export const playing = reactive({ character: null, status: '', move: null, error: '', asked: null, goal: null, vars: {}, offers: [], speed: 1, cast: [], follows: 0, crowd: 0 });

// The runtime chosen for the project (the picker, character.play), kept on this device and named as the Gym names
// runtimes: character:<id>
const store = () => `aya:runtime:${PROJECT ?? ''}`, runtimeOf = (character) => (character ? `character:${character}` : null);
const keptRuntime = () => pref(store());
export const keepRuntime = (character) => setPref(store(), runtimeOf(character));
const characterIn = (runtime) => (runtime?.startsWith('character:') && state.value.characters?.[runtime.slice(10)] ? runtime.slice(10) : null);
// the Character that plays by default: the one kept, else the project's first (null when it has none)
export const defaultCharacter = () => characterIn(keptRuntime()) ?? Object.keys(state.value.characters ?? {})[0] ?? null;
// the Character that plays when the 3D Viewport opens: ?runtime=, else the runtime kept, else the default (null: the project has none)
export const characterOnLoad = () => characterIn(new URLSearchParams(location.search).get('runtime') ?? keptRuntime()) ?? defaultCharacter();
// what a Character plays with, for scripts that report what they ran: the project, its name, model and skeleton
const characterInfo = (id) => { const c = state.value.characters?.[id] && asViewed(state.value.characters[id]); return c && { project: PROJECT ?? 'project', name: c.name, body: c.drawn?.id, model: c.drawn?.model, skeleton: c.drawn?.skeleton || 'detected' }; };
globalThis.aya = { ...globalThis.aya, defaultCharacter, characterInfo };
// what a Character's frame reads out (the Node Editor's readouts), kept with the frame: what it was asked, the last event,
// its nodes' values and the events fired since the last readout ("<node name>.<output>"),
// what its model was built with, its drivers' values and what of its runtime's inspect() the readouts show
const readoutOf = (p, now) => ({ intent: p.intent, event: p.event, values: p.character.fed?.(), fired: [...(p.fired ?? [])], built: p.model.header.pipeline, drivers: p.driven, latentSpeed: now.latentSpeed, atoms: now.atoms.map((a) => [...a]),
  move: now.move, held: now.held, airborne: now.airborne, layers: now.layers, effects: now.effects, states: now.states, inside: now.inside, resets: now.resets, selection: now.selection, clips: now.clips, speed: now.speed, watched: now.watched, joints: now.joints, overlays: sightingsOf(p, now) });
// the events the layers fired in a step ("<layer name>.<event>"), kept for the next readout
function firedIn(p, frame) {
  const fired = (p.fired ??= new Set());
  for (const e of frame.events) if (e.kind === 'output') fired.add(`${e.layer ?? e.part}.${e.name}`);
}
// (FIRST: s of the step that poses a character swapped in while the stage is paused; a step of 0 s is not one)
const LIVE_EVERY = 0.1, FIRST = 1 / 60;
// Play's Characters: the one playing first (its driver's), then one for each other player with a device connected
const cast = [];
// (the Characters playing together, each meeting the others in its World as they stood after its last step: motion/crowd.js)
const together = crowd(), partsBy = new WeakMap();
const placeInCrowd = (p, now) => {
  const parts = partsBy.get(p.model) ?? partsBy.set(p.model, partsOf(p.model.skeleton)).get(p.model);
  together.keep(p.hand.name, { at: [...now.position], velocity: [now.speed * Math.sin(now.heading), now.speed * Math.cos(now.heading)], capsules: parts(now.joints) });
};
// a Character's setup, its Clips with their unsaved edits or as last saved (Preferences > Save & Load, Play Unsaved
// Edits), the Clip being edited always with its edits; each played again as that choice or what is saved changes
const editedClip = () => clipEditor.path?.match(/^clips\["(.+)"\]$/)?.[1];
const setupOf = (block, data, model) => characterSetup(block, data, model, { resolve: prefs.saving.live ? resolver(data) : savedResolver(data, editedClip()) });
watch(() => [prefs.saving.live, !prefs.saving.live && saving.state.paths, !prefs.saving.live && clipEditor.path], () => {
  for (const p of cast) { const block = state.value.characters?.[p.block.id]; if (block) p.character.configure(setupOf(block, state.value, p.model)); }
});
const first = () => cast[0] ?? null;
// (the scene's props, laid in the world with no bone or thing to follow, as a range's targets, are laid once, by the first
// Character; the others show only what they carry)
const ownProps = (p, props) => (p === first() ? props : props.filter((q) => q.bone != null || q.on != null));
// the Character the Timeline and the checks follow: player playing.follows's, else the first
export const followed = () => cast.find((p) => p.slot === playing.follows) ?? first();

// the intent a Character's player asks now (input/play.js), in the runtime's terms (contracts.js Intent), with the view
// the editors ask of it (nodes/view.js); a script's ask goes to the first
function intentNow(p, dt) {
  const asked = askedOf(p, dt), view = viewFor(p.block.id, shown('nodes'));
  return view ? { ...asked, view } : asked;
}
function askedOf(p, dt) {
  const lead = p === first();
  if (lead && playing.asked && (playing.asked.left -= dt) > 0) return playing.asked.intent;
  if (lead) playing.asked = null;
  const camera = cameraOf(p.slot), intent = playIntent(p.slot, camera, dt, speedsFor(scaleOf(p.model), +(document.getElementById('speed')?.value ?? SPEEDS.walk)), p.offers, { own: camera !== viewport.camera, lead });
  // (a goal or a seek asked once, in the next frame's input)
  if (!lead || (!playing.goal && !playing.seek)) return intent;
  const { goal, seek } = playing; playing.goal = playing.seek = null;
  return { ...intent, ...(goal && { goal }), ...(seek && { seek }) };
}

// (made: counts the Characters loaded, naming each one's hand)
let made = 0;
// a model's move data made in the page's idle time once it loads, IDLE ms at a time, so no frame pays for a first look
const IDLE = 4, warming = new WeakSet();
function warm(model) {
  if (!model.learned || warming.has(model)) return; warming.add(model);
  const more = marksAhead(model), slice = () => { const end = performance.now() + IDLE; if (more(() => performance.now() > end)) later(); };
  const later = () => (globalThis.requestIdleCallback ? requestIdleCallback(slice, { timeout: 200 }) : setTimeout(slice, 16));
  later();
}
// a step's profile as the Profile checks read it: the frame's time and the step's, each stage's own time, and the layers',
// rules', World queries' and the rest of the runtime's (ms)
// (on while a Profiling check is drawn: the runtimes time their steps only then)
const profiling = () => Object.entries(chosen).some(([id, c]) => id.startsWith('profile-') && c.on);
function profileOf(p) {
  const { ms, parts } = p.character.profile(), by = { frame: viewport.timing?.frames.at(-1)?.[1] ?? null, step: ms };
  for (const { name, group, ms: t } of parts) { const key = group === 'stage' ? name : group; by[key] = (by[key] ?? 0) + t; }
  return by;
}
const placeOf = (body) => ({ at: [body.position[0], body.position[2]], heading: body.heading, y: body.position[1] });
// the runtime's model a Character plays with: its pipeline's, at its level of detail; for a synthesis that learns
// nothing, the control model of its own Skeleton, whatever model the view draws it as
async function oneModel(block) {
  const pipeline = pipelineOf(state.value, block.pipeline);
  if (!pipeline) throw new Error(`its pipeline "${block.pipeline}" is not in the project`);
  if (!learns(pipeline)) return controlModel(await ownSkeleton(block));
  return loadModel(await modelFile(pipeline), { tier: block.detail });
}
// (and with it those of the Characters it goes on as)
export async function modelFor(block) {
  const modes = modesOf(state.value.characters?.[block.id], state.value);
  return withModes(await oneModel(block), Object.fromEntries(await Promise.all(modes.map(async (m) => [m.block.id, await oneModel(m.block)]))));
}
// the Skeleton a Character's own motion is on: its own Body's, else the one read from that Body's model
async function ownSkeleton(block) {
  const own = await withSkeleton(asOwn(state.value.characters?.[block.id] ?? block)), skeleton = state.value.skeletons?.[own.drawn?.skeleton];
  if (!skeleton) throw new Error(`its skeleton "${own.drawn?.skeleton ?? ''}" is not in the project`);
  return skeleton;
}
// A Character on scene `s`: its runtime (made by `make` from its setup) standing in `world` at `where`, its model bound
// to its Skeleton (none when it plays as a skeleton, drawn as lines), as every 3D Viewport instance plays one
export async function castOn(s, world, block, model, setup, where, make = (c) => c) {
  const [x, z] = where.at, character = make(createCharacter(model, { ...setup, position: [x, z], heading: where.heading }));
  const bound = block.drawn?.model ? await meshOf(s, block, model.skeleton) : null;
  if (bound) character.dress(bound.pieces.list);
  return { block, model, character, bound, world, scene: s, lines: debugDraw(s), contact: {}, at: [x, world.ground(x, z) ?? where.y ?? 0, z], heading: where.heading };
}
// a Character on its scene let go, with all it drew there
export function release(p) {
  if (p.bound) { takeOff(p.bound); disposeAside(p.bound.loaded, shadowsOf(p.scene)); }
  disposeProps(p); p.lines.dispose(); nodeOverlays.forget(p);
}
async function load(viewed, where = placeOf(viewport.body)) {
  const s = scene(), pipeline = pipelineOf(state.value, viewed.pipeline);
  if (pipeline) playing.status = `loading the ${pipeline.name} model`;
  const model = await modelFor(viewed), block = await withSkeleton(viewed); warm(model);
  const hand = handMark(s, `hand of ${block.name} ${++made}`), world = together.among(withoutHand(sceneWorld(), hand.name), hand.name);
  const p = await castOn(s, world, block, model, setupOf(block, state.value, model), where, (c) => routing(c, model, world)).catch((e) => { hand.dispose(); throw e; });
  return Object.assign(p, { pipeline, hand, offers: [], marker: offerMarker(s, cssColour('--select')), plan: planLines(s, PLAN_COLOURS()) });
}
// the Character's drawn Body's model bound by its Skeleton, in scene `s` hidden until it plays; one is detected from the
// model first when there is none
export async function meshOf(s, block, canonical) {
  const { fileOf } = await import('@/models/index.js');
  const loaded = await loadAside(s, fileOf(block.drawn.model));
  try {
    const bound = bindSkeleton(loaded, canonical, 1, null, state.value.skeletons[(await withSkeleton(block)).drawn.skeleton]);
    await readyAside(loaded, shadowsOf(s));
    return { ...bound, loaded };
  } catch (e) { disposeAside(loaded, shadowsOf(s)); throw e; }
}
// the Character with a Skeleton for its drawn Body's model: one detected from the model when it has none, so its setup
// reads the model's proportions from the start
async function withSkeleton(block) {
  const { drawn } = block;
  if (!drawn?.model || drawn.skeleton) return block;
  await saving.setup(() => run('skeleton.detect', { model: drawn.model }));
  return { ...block, drawn: { ...drawn, skeleton: drawn.model } };
}
// a character let go, with all it drew
function dispose(p) {
  scene().onBeforeRenderObservable.remove(p.observer); release(p); together.drop(p.hand.name);
  if (p === first()) { offered.clear(); hud.clear(); } p.marker.dispose(); p.plan.dispose(); p.hand.dispose(); p.ghost?.dispose(); p.ghostLabels?.forEach((l) => l.dispose());
}

// drivers (motion/drivers.js): each value eased toward its expression of what the character does now; the character
// set up again from the project with the driven values whenever one moves on
function drive(p, now, intent, dt) {
  const drivers = state.value.characters?.[p.block.id]?.drivers ?? [];
  if (!drivers.length) return;
  p.time = (p.time ?? 0) + dt;
  const live = { ...now, intent, time: p.time };
  p.driven = drivers.map((d, i) => driverValue(d, scopeOf(d, live, state.value, playing.vars), p.driven?.[i], dt));
  if (p.applied?.length === p.driven.length && p.driven.every((v, i) => Math.abs((v ?? 0) - (p.applied[i] ?? 0)) < 1e-3)) return;
  p.applied = [...p.driven];
  const data = drivenData(state.value, drivers, p.driven);
  p.character.configure(setupOf(data.characters[p.block.id], data, p.model));
}

// a theme colour, as hex
const cssColour = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
// the plan's colours: its path ahead, a goal's route, the traversal it takes and their labels
const PLAN_COLOURS = () => ({ path: cssColour('--select'), route: cssColour('--weak'), traversal: cssColour('--good'), text: cssColour('--text-hi'), back: cssColour('--window'), font: getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() });
// the playing character's plan, as the Trajectory and Traversals overlays show it
function drawPlan(p) {
  const trajectory = shown('trajectory'), traversals = shown('traversals'), plan = (trajectory || traversals) && p.character.plan();
  p.plan.draw({ path: trajectory && plan?.path, route: traversals && p.character.route(), traversal: traversals && plan?.traversal });
}
// pose watch, as Unreal's: each watched node's pose a ghost skeleton in the pose sockets' colour, labelled with its node,
// drawn at the time and root the character is drawn at and posed onto its model as the character is
const GHOST_LABEL = { size: 0.5, above: 0.15, row: 0.13 };
function drawWatches(p, interpolated, ground) {
  const keys = Object.values(selection.watches).filter(Boolean), want = keys.join('|');
  if (p.watching !== want) { p.watching = want; p.character.watch(keys); }
  const shown = p.watched?.of === p.pose ? keys.filter((k) => p.watched.poses[k]) : [], B = BABYLON;
  const ghosts = shown.map((k) => ghostOf(p, k, interpolated, ground)), parents = p.bound?.binding.parents ?? p.model.skeleton.parents;
  const lines = ghosts.flatMap((joints) => parents.flatMap((q, b) => (q < 0 ? [] : [[joints[q], joints[b]].map((v) => B.Vector3.FromArray(v))])));
  if (p.ghost && p.ghost.lineCount !== lines.length) { p.ghost.dispose(); p.ghost = null; }
  p.ghostLabels ??= [];
  while (p.ghostLabels.length < ghosts.length) p.ghostLabels.push(textLabel(scene(), `pose watch label ${p.ghostLabels.length}`, { text: cssColour('--socket-pose'), back: cssColour('--window'), font: PLAN_COLOURS().font }, GHOST_LABEL));
  p.ghostLabels.forEach((l, i) => l.show(shown[i] && kindLabel(shown[i].split('/').at(-1)), ghosts[i] && headOf(ghosts[i], i)));
  if (!lines.length) return;
  const colour = B.Color4.FromHexString(`${cssColour('--socket-pose')}ff`);
  p.ghost = B.MeshBuilder.CreateLineSystem('pose watch', { lines, colors: lines.map(() => [colour, colour]), updatable: true, instance: p.ghost }, scene());
  Object.assign(p.ghost, { isPickable: false, layerMask: 1, renderingGroupId: 1, lineCount: lines.length });
}
// a watched pose's joints where the character is drawn: its hips lifted as the node has them, between the last two steps
// while the character is, posed onto its model as applyPose poses it
function ghostOf(p, key, interpolated, ground) {
  const now = watchedAt(p, p.watched.poses[key]), was = interpolated && p.before.watched?.poses[key], g = was ? between(watchedAt(p.before, was), now, p.alpha) : now;
  return p.bound ? previewPose(p.bound, g.pose, g.at, g.heading, ground, p.contacts).joints : worldPose(p.model.skeleton, g.pose, g.at, g.heading).joints;
}
// (the highest joint, each further label a row higher so they never overlap)
const headOf = (joints, row) => { const top = joints.reduce((a, j) => (j[1] > a[1] ? j : a)); return [top[0], top[1] + row * GHOST_LABEL.row, top[2]]; };

// what the nodes looked at see (viewport/node-overlays.js): the runtime's by its layers and the game's, live, or as the
// frame scrubbed to kept them
const sightingsOf = (p, now) => ({ ...now.overlays, ...nodeOverlays.emitted(), ...(nodeOverlays.seeing('body') && { body: collidersOf(p.bound?.geometry) }), ...bodyDrawn(p) });
function showSightings(p, now) {
  if (p === first()) { nodeOverlays.on = shown('nodes'); nodeOverlays.looked = lookedAt(p.block.id); }
  nodeOverlays.show(p, now ? sightingsOf(p, now) : readoutFor(p.block.id)?.overlays ?? null);
}
// what the Body node sees: the surface its cloth collides with now
// (the Body's collider this frame, placed by its Collider entry's skin (in the Colliders workspace's Rest Position, the
// unskinned model's) or else as its cloth has it, raymarched)
const placedOf = (g) => {
  const own = g?.applied.find((a) => a.state?.colliders && a.state.skin)?.state;
  if (own) return placedCopy(own.colliders, slotSkins(own.colliders, restSkin() ?? own.skin));
  const body = g?.applied.map((a) => a.state?.cloth?.body).find((b) => b?.colliders && b.last);
  return body && placedCopy(body.colliders, body.bodies);
};
// (the Body workspace's own drawing of it, registered by the creator)
let bodyDrawing = null;
export const defineBodyDrawing = (draw) => { bodyDrawing = draw; };
// (where its body alone is looked at, nothing of a Character's motion or its clothes is seen: it steps only now and then, to keep what it is made of up to date)
const SELDOM = 250; let unseen = () => false; export const unseenWhile = (is) => { unseen = is; };
// (nor do its cloths take the card to themselves meanwhile)
useSimulationWhen(() => unseen() && new Promise((done) => { const stop = watch(() => unseen(), (still) => { if (!still) { stop(); done(); } }); }));
const waits = (p) => { if (!p.pose || !unseen(p)) return false; const now = performance.now(); if (now - (p.stepped ?? 0) < SELDOM) return true; p.stepped = now; return false; };
const bodyDrawn = (p) => { const drawn = bodyDrawing?.(p, () => placedOf(p.bound?.geometry)); return drawn ? { creator: drawn } : {}; };
const collidersOf = (g) => {
  const scene = placedOf(g);
  return scene ? [{ kind: 'sdf', scene, role: 'surface', behind: overlays.collidersBehind }] : [];
};

// what the lead's nodes prompt now, each action as its prompt shows it
function promptsOf(p) {
  for (const [shown, now] of [[offered, p.prompts], [hud, p.hud]]) {
    for (const id of shown.keys()) if (!(id in now)) shown.delete(id);
    for (const [id, text] of Object.entries(now)) if (shown.get(id) !== text) shown.set(id, text);
  }
}
// what the lead Character's nodes show on screen, by label (HudReadouts.vue)
export const hud = reactive(new Map());

// what a step's nodes show: their props, prompts, HUD, what they ask of the view and the model's pieces they hide
function shownFrom(p, frame) {
  p.placed = ownProps(p, frame.props ?? []); p.prompts = frame.prompts ?? {}; p.hud = frame.hud ?? {}; p.asks = frame.camera ?? null; p.hidden = frame.hidden ?? []; p.worn = frame.worn ?? {};
  p.bound?.pieces.hide(p.hidden);
}
const samePose = (a, b) => a?.length === b.length && a.every((v, k) => v === b[k]);
// the character moved on by one step of what an intent asks
export function simulate(p, dt, intent) {
  p.character.profiling?.(profiling()); p.shownDt = undefined; const frame = p.character.update(dt, { intent, world: p.world });
  frame.root.delta.forEach((d, k) => (p.at[k] += d)); p.heading = frame.root.heading; p.floor = frame.root.floor ?? null; p.mode = frame.root.mode ?? ''; p.pose = frame.pose; p.contacts = frame.contacts; p.hands = frame.hands; p.shapes = frame.shapes; p.face = frame.face; p.timeScale = frame.timeScale ?? 1; p.dt = dt; p.intent = intent;
  p.speed = Math.hypot(frame.root.delta[0], frame.root.delta[2]) / dt;
  p.watched = { of: frame.pose, poses: p.character.watched() };
  for (const e of frame.events) if (e.kind === 'footfall' || e.kind === 'liftoff') p.contact[e.part] = e.kind === 'footfall' ? 1 : 0;
  shownFrom(p, frame);
  p.record?.(dt, intent, frame);
  return frame;
}
// a step's pose retargeted onto the model by the step's dt and its geometry stack stepped from it, as every engine
// steps them: drawing only goes between the last two (posedOf). was: the pose the step started from
function stepPosed(p, dt, ground, was) {
  if (!p.bound) return;
  const out = p.bound.model.step(worldPose(p.model.skeleton, p.pose, p.at, p.heading), ground, p.contacts, p.hands, dt);
  p.posedWas = was && p.posed?.pose === was && p.posed.bound === p.bound ? p.posed : null; p.posed = { out, pose: p.pose, bound: p.bound };
  geometryStep(p, dt, p.bound.model.skinFrom(out), { time: timeline.time, branch: timeline.branch });
}
// its retarget and cloth started afresh from the pose it next steps to, as a Recording replays from its start
function afresh(p) {
  p.bound?.binding.reset(); p.posed = p.posedWas = null; restartSteps(p);
  for (const a of p.bound?.geometry?.applied ?? []) if (a.state?.cloth) restartCloth(a.state.cloth);
}
// what drawBody draws of the steps' retargeted poses: between the last two by the alpha its pose is drawn at (interpolated),
// else the last; null where its pose is not a step's (one restored or shown)
function posedOf(p, interpolated) {
  if (p.posed?.pose !== p.pose || p.posed.bound !== p.bound) return null;
  const alpha = interpolated && p.posedWas ? p.alpha : 1;
  return { out: posedBetween(p.posedWas?.out, p.posed.out, alpha), alpha };
}
// the stage's body brought with the character, so the camera and the world's streaming follow it
const carry = (p, ground = p.world.ground(p.at[0], p.at[2])) => Object.assign(viewport.body, { position: [p.at[0], viewport.body.position[1], p.at[2]], base: ground, heading: p.heading });

// the motion's time drawn this frame: the clock's, at the playing speed and the time scale its nodes ask; none paused
const drawnTime = (played, elapsed, p) => (played ? elapsed * playing.speed * (p.timeScale ?? 1) : 0);
// one frame: the character asked what the devices ask (or a tape played again) in the steps the project's Time gives
// (playground/time.js), drawn between its last two, and the stage's body brought with it; the Timeline keeps each step
function step(p, world) {
  const lead = p === first();
  if (lead) p.slot = driverOf(playing.character);
  // (a tape waits while a cloth store builds, so it replays its cloth the same however long that takes)
  const elapsed = playClock().elapsed(), held = p.tape?.length && switchingStores();
  const played = stageState.playing && elapsed > 0 && !held && !waits(p) ? playSteps(p, elapsed, p.tape?.length ? null : intentNow(p, elapsed), playing.speed, lead) : null;
  if (played) p.alpha = played.alpha;
  if (played?.steps.length) {
    let frame, intent, taped = 0;
    for (const [dt, wanted] of played.steps) {
      const was = p.pose && { at: [...p.at], heading: p.heading, pose: p.pose, watched: p.watched };
      frame = simulate(p, dt, wanted); stepPosed(p, dt, world.ground, was?.pose); p.kept?.(dt, wanted); intent = wanted; taped += dt;
      firedIn(p, frame);
      p.before = was && { ...was, after: p.pose };
    }
    const now = p.character.inspect(); showSightings(p, now); drawPlan(p); drive(p, now, intent, taped);
    if ((now.move?.kind ?? null) !== (p.move ?? null)) { p.move = now.move?.kind ?? null; listCast(); }
    if (lead) { playing.move = p.move; showThings(scene(), now.things); promptsOf(p); }
    p.event = frame.events.at(-1) ?? p.event; p.sinceLive = (p.sinceLive ?? LIVE_EVERY) + taped;
    if (p.sinceLive >= LIVE_EVERY) {
      p.sinceLive = 0; p.offers = p.character.offers().filter((o) => o.button === 'use');
      if (lead) playing.offers = p.offers;
      p.readout?.(readoutOf(p, now)); p.fired = null;
    }
    // (the marker over what Use takes, unless the body uses it already)
    const target = p.offers[0]?.target;
    p.marker(shown('offers') && target && !target.using ? target.at : null);
    placeInCrowd(p, now);
  }
  if (!played && timeline.scrubbing) showSightings(p, null);
  if (!p.pose) return;
  // (drawn between its last two steps while they are its last: a pose restored or shown is drawn as it is)
  const interpolated = p.before?.after === p.pose, drawn = interpolated ? between(p.before, p, p.alpha) : p, ground = standsOn(p, world.ground, drawn.at);
  drawWatches(p, interpolated, world.ground);
  drawBody(p, drawn, world.ground, p === followed() ? live : null, drawnTime(played, elapsed, p), posedOf(p, interpolated));
  p.base = ground; p.hand.update({ joints: p.joints, skeleton: p.model.skeleton, ground, speed: played?.steps.length ? p.speed : 0 });
  if (!lead) return;
  carry(drawn, ground);
  frameCast(cast.map((q) => ({ slot: q.slot, heading: q.heading, at: [q.at[0], q.base ?? q.at[1], q.at[2]], aims: aimsOf(q.model?.skeleton, q.joints, q.base ?? q.at[1]), asks: q.asks ?? null, character: q.block, mode: q.mode })), elapsed);
  syncCast();
}

// A Character drawn as it stands in `drawn` (its place, heading and pose) over `ground`: its model posed, its shapes and
// face (with a live face's over them), or its skeleton's lines, and what it holds. Its joints are kept as the runtime
// has them (joints, which the checks read) and as its model draws them (drawn, which what is drawn over the body follows).
// (dt: the motion's time drawn since the last frame, for what its geometry stack simulates; posed: its steps' retargeted
// pose drawn (posedOf), its geometry stack stepped with them, else it is retargeted and stepped here)
export function drawBody(p, drawn, ground, face = null, dt = 0, posed = null) {
  const bones = worldPose(p.model.skeleton, drawn.pose, drawn.at, drawn.heading);
  p.joints = bones.joints;
  if (p.bound) {
    // (a kept frame drawn again keeps the pose it was given, so a pause draws the same frame however often it draws)
    const again = p.shownDt === 0 && p.shownOut;
    const out = posed ? p.bound.model.place(posed.out) : again ? p.bound.model.place(p.shownOut) : applyPose(p.bound, drawn.pose, drawn.at, drawn.heading, ground, p.contacts, p.hands, p.shownDt);
    if (p.shownDt !== undefined) { p.shownDt = 0; p.shownOut = out; }
    p.touches = out.touches; bones.joints = p.bound.jointsOf(out, bones.joints);
    applyShapes(p.bound, face?.shapes ? { ...face.shapes, ...p.shapes } : p.shapes ?? {});
    if (!unseen(p) || !p.dressed || performance.now() - p.dressed > SELDOM) { p.dressed = performance.now(); faceStep(p, face, dt, { time: timeline.time, branch: timeline.branch }, posed && { alpha: posed.alpha, skinOf: p.bound.model.skinFrom(p.posed.out) }); }
  } else p.lines.skeleton(p.model.skeleton, p.joints);
  p.drawn = bones.joints;
  drawProps(p, p.scene, p.placed, { names: p.model.skeleton.names, ...bones, part: p.bound?.partOf, pieces: p.bound?.pieces });
}

// Each other player with a device connected plays beside the first, joining as their pad joins and leaving as they
// leave; one whose pads disconnect stands paused until they come back. (joining: the slots loading; a slot whose
// Character could not load stays in it, so it is not tried each frame)
const SIDE = 1.2, joining = new Set();
const connected = (slot) => players[slot].devices.some((id) => deviceOf(id).connected());
const pausedAt = (slot) => !!players[slot] && paused(players[slot]);
function syncCast() {
  const lead = first(), wanted = players.flatMap((_, i) => (i !== lead.slot && (connected(i) || (pausedAt(i) && cast.some((p) => p.slot === i))) ? [i] : []));
  // (a player drawn as another Body now plays again as it)
  const redrawn = (p) => players[p.slot]?.model && players[p.slot].model !== p.block.drawn?.id;
  for (const p of cast.slice(1)) if (!wanted.includes(p.slot) || redrawn(p)) leave(p);
  for (const slot of wanted) if (!joining.has(slot) && !cast.some((p) => p.slot === slot)) join(slot);
  if (cast.some((p, k) => playing.cast[k]?.paused !== pausedAt(p.slot))) listCast();
}
async function join(slot) {
  const id = state.value.characters?.[players[slot].character] ? players[slot].character : playing.character, block = viewed(id, players[slot].model || undefined), ticket = loads;
  joining.add(slot);
  const lead = first(), h = lead.heading, side = SIDE * cast.length;
  const p = await load(block, { at: [lead.at[0] + Math.cos(h) * side, lead.at[2] - Math.sin(h) * side], heading: h, y: lead.at[1] })
    .catch((e) => { playing.error = `player ${slot + 1}'s ${block.name} cannot play: ${e.message}`; if (first()) describe(first().block); });
  if (!p) return;
  joining.delete(slot);
  if (ticket !== loads || !first() || cast.some((q) => q.slot === slot)) return dispose(p);
  p.slot = slot; cast.push(p); start(p); bindTimeline(); listCast(); describe(first().block);
}
// The crowd: copies of the playing Character no player drives, as a game's extras, each sent to its own place when the
// Character is sent somewhere (character.go_to). They play in the same crowd as the cast (motion/crowd.js).
// (ROW: copies a row; SPACE: m between them where they stand, PLACES: and between the places they are sent to)
const extras = [], ROW = 5, SPACE = 1.1, PLACES = 1.4;
// (the k-th place of a block ROW wide, `space` m apart, centred `ahead` m on along heading h from [x, z], row by row back)
const placeIn = ([x, z], h, k, space, ahead = 0) => {
  const across = (k % ROW - (ROW - 1) / 2) * space, back = ahead - Math.floor(k / ROW) * space;
  return [x + Math.sin(h) * back + Math.cos(h) * across, z + Math.cos(h) * back - Math.sin(h) * across];
};
export async function addCrowd(count) {
  const lead = first(); if (!lead) return;
  const block = viewed(playing.character), ticket = loads, h = lead.heading;
  for (let k = 0; k < count; k++) {
    const [x, z] = placeIn([lead.at[0], lead.at[2]], h, extras.length + ROW, SPACE, -SPACE);
    const p = await load(block, { at: [x, z], heading: h, y: lead.at[1] });
    if (ticket !== loads) return dispose(p);
    extras.push(p); p.bound?.model.show(true);
    if (!stageState.playing) simulate(p, FIRST, {});
    p.observer = scene().onBeforeRenderObservable.add(() => stepExtra(p));
    playing.crowd = extras.length;
  }
}
export function clearCrowd() { extras.forEach(dispose); extras.length = 0; playing.crowd = 0; }
// each copy sent to a place of its own in a block about `at`, facing the way the crowd goes: the places farthest along
// that way to those nearest them now, so arriving together they fill the block from its far side
export function sendCrowd(at) {
  if (!extras.length) return;
  const mid = extras.reduce((m, p) => [m[0] + p.at[0] / extras.length, m[1] + p.at[2] / extras.length], [0, 0]), h = Math.atan2(at[0] - mid[0], at[1] - mid[1]);
  const places = extras.map((_, k) => placeIn(at, h, k + 1, PLACES, PLACES * Math.ceil((extras.length + 1) / ROW) / 2)), along = ([x, z]) => (x - mid[0]) * Math.sin(h) + (z - mid[1]) * Math.cos(h);
  places.sort((a, b) => along(b) - along(a));
  extras.slice().sort((a, b) => along([b.at[0], b.at[2]]) - along([a.at[0], a.at[2]])).forEach((p, k) => { p.goal = places[k]; });
}
function stepExtra(p) {
  const elapsed = playClock().elapsed(), played = stageState.playing && elapsed > 0 ? playSteps(p, elapsed, p.goal ? { goal: p.goal } : {}, playing.speed, false) : null;
  if (played) p.alpha = played.alpha;
  if (played?.steps.length) {
    for (const [dt, wanted] of played.steps) { const was = p.pose && { at: [...p.at], heading: p.heading, pose: p.pose }; simulate(p, dt, p.goal ? wanted : {}); stepPosed(p, dt, p.world.ground, was?.pose); p.goal = null; p.before = was && { ...was, after: p.pose }; }
    placeInCrowd(p, p.character.inspect());
  }
  if (!p.pose) return;
  const interpolated = p.before?.after === p.pose, drawn = interpolated ? between(p.before, p, p.alpha) : p;
  drawBody(p, drawn, p.world.ground, null, drawnTime(played, elapsed, p), posedOf(p, interpolated)); p.base = standsOn(p, p.world.ground, drawn.at);
}
// what a body stands on: the ground under it, or the floor water carries it on
const standsOn = (p, ground, [x, , z]) => Math.max(ground(x, z), p.floor ?? -Infinity);

function leave(p) {
  dispose(p); cast.splice(cast.indexOf(p), 1);
  bindTimeline(); listCast();
}
function start(p) {
  p.bound?.model.show(true);
  if (!stageState.playing) simulate(p, FIRST, {});
  p.observer = scene().onBeforeRenderObservable.add(() => step(p, p.world));
}
const listCast = () => { playing.cast = cast.map((p) => ({ player: p.slot + 1, name: p.block.name, model: p.block.drawn?.id, move: p.move ?? null, paused: pausedAt(p.slot) })); };
// each model's speed against a human's, worked out once
const scales = new WeakMap(), scaleOf = (model) => scales.get(model) ?? scales.set(model, gaitScale(model)).get(model);

// where each player's Character stands now, for scripts and checks
globalThis.aya = { ...globalThis.aya, cast: () => cast.map((p) => ({ player: p.slot + 1, at: [...p.at], heading: p.heading, layers: p.character.inspect().layers, states: p.character.save().memory?.map((m) => m?.state ?? null), joints: () => Object.fromEntries(p.model.skeleton.names.map((n, b) => [n, [...(p.joints?.[b] ?? [])]])), props: p.placed ?? [], prompts: p.prompts ?? {} })), crowd: () => extras.map((p) => ({ at: [...p.at], heading: p.heading, move: p.move ?? null })) };

// every playing Character back at its world's start, standing as loaded: a new runtime, its retarget and cloth afresh
export function resetCast() {
  for (const p of cast) {
    const [x, , z] = p.world.start ?? [0, 0, 0], setup = setupOf(state.value.characters[p.block.id], state.value, p.model);
    Object.assign(p, { character: routing(createCharacter(p.model, { ...setup, position: [x, z], heading: 0 }), p.model, p.world), at: [x, p.world.ground(x, z) ?? 0, z], heading: 0, contact: {}, tape: null, before: null, goal: null });
    if (p.bound) p.character.dress(p.bound.pieces.list);
    afresh(p);
  }
  if (first()) carry(first());
}
// A tape played from its start, as the Gym watches a scenario: the Character made afresh where it starts (finding its
// way to a goal the tape asks for), its steps paced in real time at playing.speed. Returns its track recorder.
export function playTape({ start, frames }) {
  const p = first(); if (!p) throw new Error('no Character plays');
  const [x, , z] = start.position, setup = setupOf(state.value.characters[p.block.id], state.value, p.model), recorder = trackRecorder(p.model.skeleton, p.world);
  Object.assign(p, { character: routing(createCharacter(p.model, { ...setup, position: [x, z], heading: start.heading }), p.model, p.world), at: [x, p.world.ground(x, z) ?? 0, z], heading: start.heading, contact: {}, tape: [...frames], before: null, watching: null, applied: null,
    record: (dt, intent, frame) => recorder.add(dt, intent, frame, p.at, p.heading, p.character.inspect()) });
  if (p.bound) p.character.dress(p.bound.pieces.list);
  afresh(p); carry(p);
  return recorder;
}
// The player's input takes over from a tape: the Character plays on from where it is.
export function handBack() {
  if (first()) Object.assign(first(), { tape: null, record: null });
}

// The next character in place of the one playing (or the rig) in one frame, the one before let go as it shows; posed
// at once when the stage is paused. (It plays in the World the engine adapter answers from the scene.)
function swapTo(next) {
  const was = first();
  if (was) dispose(was);
  clearCrowd();
  cast[0] = next; next.slot = driverOf(playing.character);
  next.drove = was ? was.drove : checked('drive'); setChecked('drive', false);
  start(next);
  describe(next.block);
  bindTimeline(); listCast();
}

// A new level (the stage's loadLevel): the playing Character stands afresh where the stage placed its body.
addEventListener('aya-scene', () => {
  const { position: [x, y, z], heading } = viewport.body;
  cast.forEach((p, i) => {
    const at = [x + Math.cos(heading) * SIDE * i, z - Math.sin(heading) * SIDE * i];
    p.character.place(at, heading); Object.assign(p, { at: [at[0], p.world.ground(...at) ?? y, at[1]], heading, tape: null, before: null });
  });
});


// The Character as a runtime the Timeline keeps: its frames (the skeleton in the world and its local pose), its state
// as the runtime saves it (so a Recording of it replays exactly after a reload too), restored by simulating its inputs,
// what it reads out, and the project data it is set up from (a settings version replays under its own).
function timelineSource(p) {
  const { names, parents, layout, capture } = framesOf(p);
  let last = null;
  // (the Clips its layers play this frame, each at its time; null when none)
  const played = () => { const c = p.character.played?.(); return c?.length ? c : null; };
  const note = () => { const kind = p.move ?? null; return kind === last?.kind ? last : (last = { name: kind ?? 'gait', kind, move: kind && { kind, clip: p.block.name }, row: kind ? null : 'gait', set: 'character' }); };
  const source = {
    id: `character:${p.block.id}`, layout, names, parents, portable: true,
    // (with what its nodes showed then, so a frame restored from it with nothing to play again shows it as it was)
    snapshot: () => ({ state: p.character.save(), at: [...p.at], heading: p.heading, pose: Array.from(p.pose), shown: { props: p.placed, prompts: p.prompts, hud: p.hud, camera: p.asks, hidden: p.hidden, worn: p.worn } }),
    restore({ state, inputs }, check = () => {}) {
      p.character.load(state.state); p.at = [...state.at]; p.heading = state.heading; p.pose = Float32Array.from(state.pose); p.tape = null;
      if (state.shown) shownFrom(p, state.shown);
      inputs.forEach(([dt, intent], j) => { simulate(p, dt, intent); check(j, capture()); });
      return inputs.length;
    },
    readout: () => readoutOf(p, p.character.inspect()),
    settings: () => state.value,
    configure(data) { const block = data.characters?.[p.block.id]; if (block) p.character.configure(setupOf(block, data, p.model)); },
    // one step of an input, as play takes it, and the frame it makes
    play(dt, intent) { simulate(p, dt, intent); return { pose: capture(), note: note(), played: played(), snapshot: source.snapshot }; },
    // a kept frame drawn as it was kept, its feet's contacts with it, its retarget stepped by `dt` s of the history from
    // the frame drawn before (afresh: carrying nothing over), not by the time frames take to draw; 0: the same frame again
    show(pose, fresh = true, dt = 0) {
      const u = unpack(layout, pose), again = !fresh && dt === 0 && p.shownOut && samePose(p.shownPose, pose);
      if (fresh) p.shownStep = dt;
      if (!again && (fresh || dt === 0)) { p.bound?.binding.reset(); dt ||= p.shownStep; }
      p.shownDt = again ? 0 : dt; p.shownPose = Float32Array.from(pose);
      p.pose = Float32Array.from(field(layout, pose, 'rot')); p.at = u.at; p.heading = u.heading; setCameraTo(u.camera);
      p.contacts = Object.fromEntries(CONTACTS.map((c, k) => [c, u.contact[k]])); p.hands = null;
    },
    // the next frame shown drawn afresh: its retarget carrying nothing over, its cloth settled from the skin
    afresh() { p.bound?.binding.reset(); p.shownOut = null; if (p.bound?.geometry) forgetShown(p.bound.geometry); },
    // a Recording's inputs played again, one a frame: from the state it started in when kept, else from its place
    replay({ start, inputs }, exact) {
      afresh(p);
      if (exact) { source.restore({ state: exact.state, inputs: [] }); p.tape = [...exact.inputs]; return; }
      p.at = [...start.position]; p.heading = start.heading; p.tape = [...inputs];
    },
  };
  p.kept = (dt, input) => keep(source, { dt, input, note: note(), played: played(), capture, profile: profiling() ? profileOf(p) : null });
  p.readout = (r) => publish(source, r);
  return source;
}
// a Character's frames packed as the Timeline packs them, with the camera it is seen by (Play's by default)
export function framesOf(p, camera) {
  const { names, parents } = p.model.skeleton, layout = layoutOf({ kind: `character ${p.block.id}`, joints: names.length, plausible: true, scale: true }), scratch = new Float32Array(layout.stride);
  const capture = () => {
    const ground = p.world.ground(p.at[0], p.at[2]), now = p.character.inspect(), { channels } = now, C = channels.length;
    return pack(layout, scratch, { joints: worldPose(p.model.skeleton, p.pose, p.at, p.heading).joints, rot: p.pose, at: p.at, heading: p.heading, base: ground,
      contact: CONTACTS.map((c) => channels[C - CONTACT_POINTS.length + CONTACT_POINTS.indexOf(c)] ?? 0), camera: cameraNow(camera), scale: p.timeScale ?? 1, plausible: now.plausibility });
  };
  return { names, parents, layout, capture };
}
// The followed Character's frames are the Timeline's; each other's are kept beside them, so a Recording keeps its track.
let following = null;
function bindTimeline() {
  const f = followed();
  if (f !== following) { following = f; if (f) { f.along = false; useSource(timelineSource(f)); } }
  for (const p of cast) if (p !== f && !p.along) {
    const { capture, ...frames } = framesOf(p), source = { id: `character:${p.block.id}`, player: p.slot + 1, ...frames };
    p.along = true; p.readout = null; p.kept = (dt, input) => keepAlong(source, { dt, input, capture });
  }
}
watch(() => playing.follows, bindTimeline);
const describe = (block) => {
  const others = cast.length > 1 ? `; ${cast.length} players` : '';
  playing.status = `pipeline ${block.pipeline} at ${block.detail} detail, ${block.layers.filter((l) => l.enabled).length} of ${block.layers.length} layers on, ${block.rules.length} rules${others}`;
};

// what of the project the running character was made from: a change to any of it reconfigures it (a frame stage's pick
// swapped in place, so the Timeline goes on), a change of its pipeline, its build stages' picks, detail, model or
// Skeleton reloads it
const builds = (pipeline) => JSON.stringify([...stages.values()].filter((s) => s.when === 'build').map((s) => pipeline?.stages?.[s.name] ?? null));
// (what of the Characters it goes on as (Mode) its models are made from)
const goesOn = (id) => JSON.stringify(modesOf(state.value.characters?.[id], state.value).map(({ mode, block }) => [mode.name, block.id, block.pipeline, block.detail, builds(state.value.pipelines?.[block.pipeline])]));
const viewed = (id, model) => state.value.characters?.[id] && asViewed(state.value.characters[id], model);
const sources = (id) => [() => state.value.characters?.[id], () => state.value.pipelines?.[state.value.characters?.[id]?.pipeline], () => state.value.skeletons?.[viewed(id)?.drawn?.skeleton], () => viewed(id)?.drawn?.model, () => goesOn(id), () => modesOf(state.value.characters?.[id], state.value).map((m) => m.block),
  ...['styles', 'rules', 'actions', 'groups', 'clips'].map((c) => () => state.value[c]), () => sourceVersion.value, () => clipEditor.character && clipEditor.shown && clipEditor.influence && [clipEditor.path, clipEditor.base, clipEditor.over, clipEditor.facing, clipEditor.root, clipEditor.pace, !clipEditor.recording, clipEditor.inputs[clipEditor.path]]];
// (loads: the latest load asked, so one superseded or stopped is let go when it arrives)
let unwatch = null, loads = 0;

// a block (or a collection of them) changed only in how the Node Editor lays it out
const onlyLayoutMoved = (now, was) => !!now && !!was && typeof now === 'object' && Object.keys({ ...now, ...was }).every((k) => k === 'ui' || now[k] === was[k] || onlyLayoutMoved(now[k], was[k]));
export async function playCharacter(id) {
  await startView();
  const block = state.value.characters?.[id]; if (!block) throw new Error(`no characters["${id}"]`);
  const ticket = ++loads;
  playing.character = id; playing.error = '';
  let next;
  try { next = await load(asViewed(block)); } catch (e) {
    if (ticket !== loads) throw e;
    Object.assign(playing, { character: first()?.block.id ?? null, error: e.message });
    if (first()) describe(first().block); else playing.status = '';
    throw e;
  }
  if (ticket !== loads) return dispose(next);
  swapTo(next);
  unwatch?.();
  unwatch = watch(sources(id), (values, olds) => {
    const [now, pipeline, skeleton, model, modes] = values, [was, pipelineWas, skeletonWas, modelWas, modesWas] = olds;
    if (!now) return defaultCharacter() ? void playCharacter(defaultCharacter()).catch(() => {}) : stopCharacter();
    if (values.every((v, i) => v === olds[i] || onlyLayoutMoved(v, olds[i]))) return;
    if (['pipeline', 'detail'].some((k) => now[k] !== was[k]) || builds(pipeline) !== builds(pipelineWas) || skeleton !== skeletonWas || model !== modelWas || modes !== modesWas) return void playCharacter(id).catch(() => {});
    for (const p of cast.filter((q) => q.block.id === id)) { p.character.configure(setupOf(now, state.value, p.model)); p.applied = null; }
    describe(now);
  });
}

// a Character's last frame as the quality checks read one (checks/registry.js), or null when it has none
export const frameOf = (p) => p?.joints && { skeleton: p.model.skeleton, dt: p.dt, at: [...p.at], joints: p.joints, contact: { ...p.contact }, move: p.move ? { kind: p.move, clip: '' } : null };
// the followed Character's
export const characterFrame = () => frameOf(followed());

export function stopCharacter() {
  loads++; unwatch?.(); unwatch = null; joining.clear();
  clearCrowd();
  if (first()) { const { drove } = first(); cast.forEach(dispose); cast.length = 0; following = null; frameCast([], 0); setChecked('drive', drove); }
  Object.assign(playing, { character: null, status: '', move: null, offers: [], cast: [] });
}
