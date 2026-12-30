// The Timeline's live side. Every frame the scene plays is kept in the history tree, with the checks on evaluated on it.
// Scrubbed (the playhead dragged or stepped, on any branch), the scene pauses and shows the frame as it was; once the
// scrubbing rests, the runtime is restored to that frame. Played again (play, or any movement), it goes on from there:
// from a frame scrubbed back to, on a new branch, so what came after stays. A Recording opened shows in place of the
// live history until it is closed.
import { reactive, shallowRef, watch } from 'vue';
import { setPlaying } from '@/playground/clock.js';
import { stageState, sceneWorld, levelId } from '../viewport/view.js';
import { attending, heard, padListeners } from '@/input/devices.js';
import { layered, legend } from '@/input/prompts.js';
import { createTree } from './tree.js';
import { checker, enabled } from './checks.js';
import { field, unpack } from './frame.js';
import { frameAs } from './camera.js';
import { branchesFrom, historyFrom, recordingFrom } from './recording.js';
import { clearStrips, noteStrip, stripsOf } from './strips.js';
import { versionOf, settingsOf, settingsCopy } from './versions.js';
import { replay } from './replay.js';
import { prefJson, setPref } from '../store/device.js';

const STORE = 'aya:timeline:history', SETTLE = 150, MOVES = /^(Key[WASDE]|Arrow\w+|Space|Digit[1-4])$/;
// how long the history is (s) and how often it keeps a snapshot to restore from (s), per device
export const settings = reactive({ seconds: 180, every: 0.25, ...prefJson(STORE) });
// what a change of settings while paused on a frame does, per device: mode 'fork' keeps the future played as a reference
// branch and replays its inputs under the new settings on a branch beside it, to compare; 'recompute' replays the future
// in place. Either replays at most `fore` frames, nearest first, in the background `budget` ms a frame.
const FORKS = 'aya:timeline:forks';
export const forks = reactive({ mode: 'fork', fore: 600, budget: 4, ...prefJson(FORKS) });
watch(forks, () => setPref(FORKS, forks), { deep: true });

// time: the playhead (s); branch: the branch shown; scrubbing: paused on a frame of the history; range: { from, to,
// branch } chosen (s, along that branch's chain); taking: { from } while recording by hand; recording: the open
// Recording's id; drift: how far (m) the frames a restore simulated were from the kept ones; marks: [{ t, label }]
// moments marked on the live history (a watched scenario's problems); compare: the branches whose Characters show at the
// playhead together ('all', or their ids; null when not comparing); rework: a replay under new settings going on in the
// background ({ branch, done, total, ms per frame }); version: counts changes, for canvases to redraw on (never a
// per-frame dependency of a component)
// (tool: what a press on the ruler or the branches does: scrub, or select a range; Ctrl gives the other)
export const timeline = reactive({ tool: 'scrub', ready: false, time: 0, branch: 0, scrubbing: false, range: null, taking: null, recording: null, replaying: false, drift: null, frames: 0, marks: [], compare: null, rework: null, version: 0 });

// The frame shown, which play, scrubbing and an open Recording all write and the Node Editor's readouts read: its
// branch, serial and time, the runtime it is of, its skeleton's joint names, and what the runtime read out there (the
// one kept at or shortly before it while scrubbing, the restored runtime's own once scrubbing rests; null when none).
export const shownFrame = shallowRef(null);

let source = null, tree = null, check = null, shownTree = null, shown = null, shownCheck = null, layout = null, frame = -1, settled = -1, settleTimer = 0, hidden = null, openBlock = null, openLabels = null;
const memos = new Map();
const changed = () => { timeline.version++; };

const skeletonOf = ({ names, parents }) => ({ names, parents });

// the history tree shown (live, or an open Recording's), the chain of the branch shown in it, how its frames are packed,
// and the runtime that draws them
export const shownHistory = () => shown;
export const shownTreeNow = () => shownTree;
export const shownLayout = () => layout;
export const liveSource = () => source;

// the branch of the tree shown whose chain the Timeline shows
function showBranch(id) {
  shown = shownTree.path(id); shownTree.show(id); timeline.branch = id;
  stripsOf(shown); changed();
}

function fresh() {
  stopRework(); alongside.clear();
  tree = createTree({ stride: source.layout.stride, seconds: settings.seconds, every: settings.every });
  check = checker(tree, source.layout, skeletonOf(source), sceneWorld());
  settled = -1; timeline.taking = null;
  // (an open Recording stays shown as it was; closing it shows the fresh history)
  if (timeline.recording) { hidden = null; changed(); return; }
  shownTree = tree; layout = source.layout; showBranch(tree.tip);
  frame = -1; timeline.compare = null; timeline.time = 0; timeline.range = null; timeline.marks = []; shownFrame.value = null; clearStrips(); changed();
}
watch(() => [settings.seconds, settings.every], () => { setPref(STORE, settings); if (source) fresh(); });

// The other players' Characters, each kept in a tree of its own beside the live one, at the live one's times from when
// it joined and forking with it, so a Recording keeps each one's track: by source
const alongside = new Map();
export function keepAlong(from, { capture, dt, input }) {
  if (!source || timeline.scrubbing) return;
  const kept = alongside.get(from) ?? alongside.set(from, createTree({ stride: from.layout.stride, seconds: settings.seconds, every: Infinity, start: tree.path(tree.tip).head(), root: tree.tip })).get(from);
  kept.push({ dt, input, pose: capture() });
}
// each other Character's track over a span of a branch (s), as a Recording keeps it
function tracksOf(t0, t1, branch) {
  return [...alongside].flatMap(([s, kept]) => {
    const h = kept.path(branch); if (!h?.count || h.time(h.first) > t1) return [];
    const c0 = h.frameAt(t0), c1 = h.frameAt(t1);
    if (c1 <= c0) return [];
    const u = unpack(s.layout, h.pose(c0)), { layout: l, names, parents, inputs, frames } = recordingFrom(h, c0, c1, { layout: s.layout, names: s.names, parents: s.parents, runtime: s.id, start: null, checks: [] });
    return [{ player: s.player, runtime: s.id, layout: l, names, parents, from: h.time(c0) - h.step(c0), start: { position: u.at, heading: u.heading }, inputs, frames }];
  });
}
// the other players' trees forked as the live one forks at time t (one that has no frame there lets go of its track)
function forkAlong(t, id) {
  for (const [s, kept] of alongside) {
    const h = kept.path(timeline.branch), at = h?.frameAt(t) ?? -1;
    if (at >= 0 && h.time(at) <= t + 1e-6) kept.fork(h, at, id); else alongside.delete(s);
  }
}

// A runtime starts playing (the rig, or a Character): its history starts afresh.
export function useSource(next) {
  if (next === source) return;
  source = next; memos.clear(); fresh(); watchSettings(); timeline.ready = true;
}

// frame: { dt, input, note, capture() (its pose packed), profile (its step's, profile.js; read by the checks as it is kept) }
// from the runtime playing
// (a frame that cannot be captured is left out and said once: Play's loop goes on)
let failed = false;
export function keep(from, { capture, profile, ...frame }) {
  if (from !== source || timeline.scrubbing) return;
  let pose;
  try { pose = capture(); } catch (e) { if (!failed) console.error('the Timeline could not keep a frame:', e); failed = true; return; }
  const s = tree.push({ ...frame, pose, snapshot: source.snapshot, settings: playingVersion() });
  check.each(s, undefined, profile && { profile });
  timeline.frames = tree.count;
  if (!timeline.recording) { noteStrip(shown.time(s), frame.note); timeline.time = shown.head(); }
  changed();
}

// what the runtime playing reads out at its newest frame, a few times a second: kept with the frame, and shown
export function publish(from, readout) {
  if (from !== source || timeline.scrubbing || !tree) return;
  const h = tree.path(tree.tip); if (!h.count) return;
  h.setReadout(h.end - 1, readout);
  if (!timeline.recording) showFrame(h.end - 1, readout);
}
// what Character `id` read out at the frame shown, with its joint names (null when the frame shown is not its, or none)
export function readoutFor(id) {
  const f = shownFrame.value;
  return f?.readout && f.runtime === `character:${id}` ? { ...f.readout, names: f.names } : null;
}
function showFrame(s, readout = shown.readout(s)) {
  const of = timeline.recording ? { id: openBlock.runtime, names: openBlock.names } : source;
  shownFrame.value = { branch: timeline.branch, frame: s, time: shown.time(s), runtime: of.id, names: of.names, readout };
}

const drawerFor = (l) => (source && l.kind === source.layout.kind && l.stride === source.layout.stride ? source : null);
// a frame of the shown history drawn: carrying on from the frame drawn before when it is a short step forward on the
// same history (played or stepped, as sim-history.js simulates it), else afresh (a jump, a scrub, another history)
const PLAYED = 0.25;
let drawnLast = null;
function drawFrame(s) {
  const last = drawnLast, ahead = last?.history === shown && last.branch === timeline.branch ? shown.time(s) - shown.time(last.s) : -1;
  const fresh = !(ahead >= 0 && ahead <= PLAYED), kept = Math.max(s, 1);
  drawerFor(layout)?.show(shown.pose(s), fresh, fresh ? shown.time(kept) - shown.time(kept - 1) : ahead);
  drawnLast = { s, history: shown, branch: timeline.branch };
}
const show = (s) => { drawFrame(s); showFrame(s); };
// the frame shown drawn again afresh, as a render starts from it: nothing carried over from the frames drawn before
export function showAfresh() {
  if (frame < 0) return;
  drawnLast = null; source?.afresh?.(); show(frame);
}

function pause() {
  if (timeline.scrubbing) return;
  setPlaying(false); timeline.scrubbing = true;
}

// the playhead to time t on a branch (the one shown when left out): the scene paused there, as it was
// (`rest`: settled where it stops, after a pause; a render stepping frames draws each as kept, never settled between)
export function scrubTo(t, branch = timeline.branch, rest = true) {
  if (!shown?.count) return;
  pause();
  if (branch !== timeline.branch && shownTree.has(branch)) showBranch(branch);
  frame = shown.frameAt(t); timeline.time = shown.time(frame); show(frame); changed();
  clearTimeout(settleTimer); if (rest) settleTimer = setTimeout(settle, SETTLE);
}
export const step = (frames, rest = true) => shown?.count && scrubTo(shown.time(Math.max(shown.first, Math.min(shown.end - 1, (frame < 0 ? shown.end - 1 : frame) + frames))), timeline.branch, rest);
export const jump = (end) => shown?.count && scrubTo(end ? shown.head() : shown.time(shown.first));

// The live runtime restored to the frame scrubbed to: the snapshot at or before it and the inputs since (the first
// snapshot kept when the history has let go of the one before it), then its own readout shown.
const jointsOf = (pose) => pose.subarray(...source.layout.offsets.joints);
const farthest = (a, b) => a.reduce((most, v, k) => Math.max(most, Math.abs(v - b[k])), 0);
function settle() {
  clearTimeout(settleTimer);
  if (timeline.recording || !timeline.scrubbing || frame < 0 || settled === frame) return;
  let s = frame, plan = shown.restorePlan(s);
  while (!plan && s < shown.end - 1) plan = shown.restorePlan(++s);
  if (!plan) return;
  configureAs(shown.settingsAt(plan.from));
  let drift = 0;
  source.restore(plan, (j, pose) => { drift = Math.max(drift, farthest(jointsOf(pose), jointsOf(shown.pose(plan.from + 1 + j)))); });
  timeline.drift = plan.inputs.length ? drift : timeline.drift;
  frame = settled = s; timeline.time = shown.time(s); drawFrame(s); showFrame(s, source.readout?.() ?? shown.readout(s)); changed();
}

// Play goes on from the frame scrubbed to: on a new branch forked there when it is not its branch's newest frame.
export function resume() {
  playBack(false);
  if (timeline.recording) closeRecording();
  if (!timeline.scrubbing) return setPlaying(true);
  stopRework(); settle(); configureAs(playingVersion());
  if (settled >= 0) {
    const t = shown.time(settled), id = tree.fork(shown, settled);
    forkAlong(t, id); showBranch(id);
    timeline.marks = timeline.marks.filter((m) => m.t <= t);
  } else if (timeline.branch !== tree.tip) showBranch(tree.tip);
  timeline.scrubbing = false; frame = settled = -1; timeline.time = shown.head(); changed();
  setPlaying(true);
}
// the play button plays what the Timeline keeps; live play goes on when the player moves again (moved)
export const playOrPause = () => (timeline.replaying ? playBack(false) : !timeline.recording && stageState.playing && !timeline.scrubbing ? pause() : playBack(true));

// what else the player's input interrupts (a tape the Gym plays hands back to the player)
export const onPlayerInput = new Set();
// what holds play paused whatever the player presses (a report being written)
export const holdPlay = reactive(new Set());
// A menu holds play while it is open: live play pauses on its newest frame and goes on when the last menu holding it
// closes (one opened from another goes on as the first would)
const holders = new Map();
export function holdFor(owner) {
  const live = [...holders.values()].some(Boolean) || (!timeline.recording && stageState.playing && !timeline.scrubbing);
  if (live && !holders.size) scrubTo(shown.head());
  holders.set(owner, live); holdPlay.add(owner);
}
export function releaseFrom(owner) {
  const live = holders.get(owner); holders.delete(owner); holdPlay.delete(owner);
  if (live && !holders.size) resume();
}
// any movement asked while paused on the history plays on from there
function moved() {
  if (holdPlay.size || layered()) return;
  onPlayerInput.forEach((f) => f());
  if (timeline.recording) takeOver();
  else if (timeline.scrubbing) resume();
}
// (View, Start, Home and the right stick open menus or look around: no move)
const NOT_MOVES = new Set(['select', 'start', 'home', 'rightStick', 'rightStickPress']);
legend.push({ id: 'take-over', pad: 'leftStick', label: 'Move: Take Over', when: () => !!timeline.recording && canTakeOver() },
  { id: 'play-on', pad: 'leftStick', label: 'Move: Play On', when: () => !timeline.recording && timeline.scrubbing });
function listenForMoves() {
  // (heard before play takes its keys, and only those play hears)
  addEventListener('keydown', (e) => { if (MOVES.test(e.code) && !e.repeat && heard(e) && attending()) moved(); }, true);
  addEventListener('pointerdown', (e) => { if (e.target.closest?.('#stick, #play .tbutton')) moved(); }, true);
  padListeners.add((control, down) => { if (down && !NOT_MOVES.has(control) && (timeline.scrubbing || timeline.recording || onPlayerInput.size)) moved(); });
}

// The range chosen on the Timeline, in time along a branch's chain (the one shown when left out) and within it.
export function setRange(from, to, branch = timeline.branch) {
  const h = shownTree?.path(branch) ?? shown, lo = h?.count ? h.time(h.first) - h.step(h.first) : 0, hi = h?.head() ?? 0, within = (t) => Math.min(hi, Math.max(lo, t));
  const [a, b] = [within(from), within(to)].sort((x, y) => x - y);
  timeline.range = b - a > 0 ? { from: a, to: b, branch: h?.id ?? branch } : null; changed();
}
export const clearRange = () => setRange(0, 0);
// the branches as the Timeline's lanes, top to bottom: each under its parent and older siblings (a depth-first walk)
export function laneOrder() {
  const list = shownTree?.branches() ?? [], order = [];
  const walk = (parent) => list.filter((b) => b.parent === parent).sort((a, b) => a.id - b.id).forEach((b) => { order.push(b.id); walk(b.id); });
  walk(null);
  return order;
}
// the playhead to the nearest lane `by` lanes down (above 0) or up whose chain reaches the time shown
export function scrubLane(by) {
  const order = laneOrder(), t = timeline.time;
  for (let k = order.indexOf(timeline.branch) + by; k >= 0 && k < order.length; k += by) {
    const h = shownTree.path(order[k]);
    if (h.count && t >= h.time(h.first) - h.step(h.first) && t <= h.head()) return scrubTo(t, order[k]);
  }
}
// a range chosen from (branch a, time ta) to (branch b, time tb): along the chain that joins them
export const rangeAcross = (a, ta, b, tb) => setRange(ta, tb, shownTree?.joining(a, ta, b, tb) ?? b);
// one end of a range ('from' or 'to') moved to time t on a branch, the other kept
export function moveRangeEdge(range, edge, t, branch) {
  const r = shownTree.withEdge(range, edge, t, branch);
  setRange(r.from, r.to, r.branch);
}

// Recording by hand: from now until stopped, the frame shown when it began left out (it played before); stopping gives
// the range taken
export function take() {
  if (!timeline.taking) { timeline.taking = { from: tree.path(tree.tip).head() }; return null; }
  const h = tree.path(tree.tip), next = h.frameAt(timeline.taking.from) + 1, to = h.head();
  timeline.taking = null;
  return next <= h.frameAt(to) ? { from: h.time(next), to, branch: tree.tip } : null;
}

// A Recording's fields from a range of the live history (its chain, and the branches forking off it inside the range),
// with the state to replay it exactly kept for this session.
export function recordingOf({ from, to, branch = tree.tip }, note = '') {
  const h = tree.path(branch) ?? tree.path(tree.tip), s0 = Math.max(h.first, h.frameAt(from)), s1 = h.frameAt(to);
  if (s1 <= s0) return null;
  const before = Math.max(h.first, s0 - 1), u = unpack(source.layout, h.pose(before)), plan = h.restorePlan(before), checks = enabled();
  const start = { position: u.at, heading: u.heading, ...(source.portable && plan && { state: { state: plan.state, inputs: plan.inputs } }) };
  const fields = { ...recordingFrom(h, s0, s1, { layout: source.layout, names: source.names, parents: source.parents, runtime: source.id, level: levelId(), start, checks, note }),
    branches: branchesFrom(tree, h, s0, s1, checks.map((c) => c.id)), players: tracksOf(h.time(s0), h.time(s1), h.id),
    settings: settingsCopy(h.settingsAt(s1 - 1) ?? playingVersion()) };
  return { fields, memo: plan };
}
export const remember = (id, memo) => memo && memos.set(id, memo);

// An open Recording shows in the Timeline and the 3D Viewport (when the runtime playing drew it) until closed.
export function openRecording(block) {
  pause();
  const opened = historyFrom(block);
  if (!timeline.recording) hidden = { range: timeline.range, frame, branch: timeline.branch };
  openBlock = block; timeline.recording = block.id; timeline.range = null; timeline.replaying = false;
  shownTree = opened.tree; layout = opened.layout; openLabels = opened.labels; showBranch(opened.tree.shown);
  shownCheck = checker(shownTree, layout, { names: block.names, parents: block.parents }, sceneWorld());
  shownCheck.fill(enabled().map((c) => c.id).filter((id) => !block.series[id]));
  frame = shown.first; timeline.time = shown.time(frame); show(frame); changed();
  const kept = drawerFor(layout) && unpack(layout, shown.pose(frame)).camera;
  if (kept) frameAs(kept);
  return drawerFor(layout) ? null : `it was played by ${block.runtime}; play that to see it in the 3D Viewport`;
}
// The player takes over an open Recording at the frame shown: the runtime restored there (from its kept start through
// the chain's inputs), the Recording's tree kept as the live history, and play goes on on a new branch forked there.
// False when it cannot be (another runtime played it, or it kept no start state).
export const canTakeOver = () => !!openBlock && timeline.recording === openBlock.id && openBlock.runtime === source?.id && !!(memos.get(openBlock.id) ?? openBlock.start.state);
export function takeOver() {
  if (!canTakeOver()) return false;
  playBack(false); stopRework(); alongside.clear();
  const kept = memos.get(openBlock.id) ?? openBlock.start.state, s = Math.max(frame, shown.first);
  source.restore({ state: kept.state, inputs: [...kept.inputs, ...inputsTo(s)] });
  const id = shownTree.fork(shown, s);
  tree = shownTree; check = shownCheck; layout = source.layout;
  timeline.recording = null; openBlock = null; hidden = null; timeline.range = null;
  showBranch(id);
  timeline.scrubbing = false; frame = settled = -1; timeline.time = shown.head(); changed();
  setPlaying(true);
  return true;
}
export function closeRecording() {
  if (!timeline.recording) return;
  playBack(false);
  timeline.recording = null; shownTree = tree; layout = source.layout; openLabels = null;
  showBranch(tree.has(hidden?.branch) ? hidden.branch : tree.tip);
  timeline.range = hidden?.range ?? null;
  frame = shown.live(hidden?.frame) ? hidden.frame : shown.end - 1; hidden = null;
  if (shown.count) { timeline.time = shown.time(frame); show(frame); settled = -1; clearTimeout(settleTimer); settleTimer = setTimeout(settle, SETTLE); }
  changed();
}

// What the Timeline shows (the open Recording, or the history kept) played back in real time, slowed where its motion
// asked, from the playhead (from
// the range's start, else the first frame, once at the end), stopping at its end; live play does not go on.
let replayFrame = 0;
// (the share of real time frame s's motion asked to pass, as it was kept)
const LONGEST_STEP = 0.25;
const scaleOf = (s) => (layout?.scale ? field(layout, shown.pose(s), 'scale')[0] : 1);
export function playBack(on) {
  const was = timeline.replaying;
  cancelAnimationFrame(replayFrame); timeline.replaying = false;
  if (!on) { if (was && !timeline.recording) { clearTimeout(settleTimer); settleTimer = setTimeout(settle, SETTLE); } return; }
  if (!shown?.count) return;
  if (!timeline.recording) pause();
  if (frame < shown.first || frame >= shown.end - 1) frame = timeline.range ? shown.frameAt(timeline.range.from) : shown.first;
  timeline.replaying = true;
  let last = performance.now(), t = shown.time(frame);
  // (the clock read here: a frame's timestamp can be stale; a stall plays on from where it was, as a game loop does)
  const tick = () => {
    const now = performance.now();
    t += Math.min((now - last) / 1000, LONGEST_STEP) * scaleOf(frame); last = now;
    frame = shown.frameAt(t); timeline.time = t; show(frame); changed();
    if (frame >= shown.end - 1) return playBack(false);
    replayFrame = requestAnimationFrame(tick);
  };
  replayFrame = requestAnimationFrame(tick);
}

// A Recording's inputs played again through the runtime, from its start: exactly when its state was kept (this session,
// or a runtime whose state saves with it), else from its place. Play goes on live from here.
export function simulate(block) {
  closeRecording();
  if (block.runtime !== source.id) throw new Error(`it was played by ${block.runtime}, and ${source.id} plays now`);
  const kept = memos.get(block.id) ?? block.start.state;
  resume();
  return source.replay(block, kept && { state: kept.state, inputs: [...kept.inputs, ...block.inputs] });
}

// the inputs of the chain shown from its first frame to frame s
const inputsTo = (s) => Array.from({ length: s - shown.first + 1 }, (_, j) => [shown.step(shown.first + j), shown.input(shown.first + j)]);
// The frame shown run again through the runtime, so its last update is that frame (a joint trace reads it): the live
// history's from the snapshot before it, an open Recording's from its kept start. False when it cannot be.
export function retrace() {
  if (!source?.portable || !shown?.count) return false;
  if (timeline.recording) {
    const kept = memos.get(openBlock.id) ?? openBlock.start.state;
    if (!kept || openBlock.runtime !== source.id) return false;
    source.restore({ state: kept.state, inputs: [...kept.inputs, ...inputsTo(frame)] });
    return true;
  }
  // (paused off the history, it pauses on its newest frame, so the frames run again are not kept twice)
  if (!timeline.scrubbing) { pause(); frame = shown.end - 1; }
  const plan = shown.restorePlan(frame - 1);
  if (!plan) return false;
  source.restore({ state: plan.state, inputs: [...plan.inputs, [shown.step(frame), shown.input(frame)]] });
  settled = frame;
  return true;
}

// The settings the runtime plays with now, as a version, and the runtime set up with a version's (when it has settings)
const playingVersion = () => (source?.settings ? versionOf(source.settings()) : undefined);
const configureAs = (version) => { const data = version && settingsOf(version); if (data) source.configure?.(data); };

// A change of settings while paused on frame s, once it rests: a fork (the future played kept as the reference, the
// change on a branch beside it replaying its inputs, both compared at the playhead), or the future recomputed in place.
// Either replays from the frame before, so the frame shown takes the change too. A change on a settings fork just made
// replays that fork again.
let settingsTimer = 0, unwatchSettings = null;
function watchSettings() {
  unwatchSettings?.();
  unwatchSettings = source.settings && watch(source.settings, () => {
    if (!timeline.scrubbing || timeline.recording || !shown?.live(frame)) return;
    clearTimeout(settingsTimer); settingsTimer = setTimeout(changeSettings, SETTLE);
  });
}
function changeSettings() {
  const s = frame > 0 && shown?.live(frame - 1) ? frame - 1 : frame, version = playingVersion();
  if (!shown?.live(s) || timeline.recording || version === undefined) return;
  const again = tree.forkOf(shown.id), redo = again?.replays != null && again.at === s;
  if (!redo && (shown.settingsAt(s + 1) ?? shown.settingsAt(s)) === version) return;
  stopRework();
  if (forks.mode === 'recompute' && !redo) return recompute(s, version);
  const reference = redo ? tree.path(again.replays) : shown;
  if (!reference || s >= reference.end - 1) return;
  if (redo) tree.cut(shown.id, s + 1);
  const id = redo ? shown.id : tree.branchOff(reference, s, version);
  if (!redo) { showBranch(id); compareWith(reference.id, id); }
  rework(reference, s, Math.min(reference.end - 1, s + forks.fore), version, id, (k, f) => tree.append(id, f));
}
function recompute(s, version) {
  if (s >= shown.end - 1) return;
  // (the frames past the fore frames let go on the branch shown; paused on its parent's, they are all replayed)
  tree.restyle(shown, s, version);
  if (shown.owner(s).id === shown.id) tree.cut(shown.id, s + forks.fore + 1);
  const view = shown;
  rework(view, s, view.end - 1, version, view.id, (k, f) => view.write(k, f));
}

// The replay running: frames written a few ms each animation frame, the runtime's own state kept between, the frame
// shown drawn again after each slice. (The runtime is restored to the frame shown once it rests.)
let job = null;
function rework(view, s, last, version, branch, write) {
  const target = () => tree.path(branch), camera = source.layout.offsets.camera;
  const keepFrame = (k, f) => {
    const pose = Float32Array.from(f.pose); if (camera) pose.set(view.pose(k).subarray(...camera), camera[0]);
    write(k, { ...f, pose }); check.each(k, target());
  };
  const runtime = { configure: configureAs, load: (state) => source.restore({ state, inputs: [] }), step: (dt, input) => source.play(dt, input) };
  job = { steps: replay(view, s, last, version, runtime, keepFrame), state: null, version, branch, busy: 0, frame: 0 };
  timeline.rework = { branch, done: 0, total: last - s, ms: 0 };
  job.frame = requestAnimationFrame(slice);
}
function slice() {
  if (!job || !tree.has(job.branch)) return stopRework();
  const begun = performance.now(), until = begun + forks.budget;
  if (job.state) { source.restore({ state: job.state, inputs: [] }); configureAs(job.version); }
  let done = false;
  while (!done && performance.now() < until) { done = job.steps.next().done; if (!done) timeline.rework.done++; }
  job.state = source.snapshot();
  job.busy += performance.now() - begun; timeline.rework.ms = job.busy / Math.max(1, timeline.rework.done);
  settled = -1;
  if (frame >= 0) drawFrame(frame);
  changed();
  if (done) { job = null; timeline.rework = { ...timeline.rework, finished: true }; clearTimeout(settleTimer); settleTimer = setTimeout(settle, SETTLE); return; }
  job.frame = requestAnimationFrame(slice);
}
function stopRework() {
  if (job) cancelAnimationFrame(job.frame);
  job = null; timeline.rework = null;
}

// Comparing branches: each one at the playhead shows its Character together, in its tone. A branch is Main or
// Branch <id>; its tone is one of the series tokens, by id.
const TONES = 8;
export const toneOf = (id) => `--series-${(id % TONES) + 1}`;
export const branchLabel = (id) => openLabels?.get(id) ?? (shownTreeNow()?.forkOf(id) ? `Branch ${id}` : 'Main');
export function compareWith(...ids) {
  const now = timeline.compare === 'all' ? [] : timeline.compare ?? [];
  timeline.compare = [...new Set([...now, ...ids])]; changed();
}
export const compareAll = () => { timeline.compare = 'all'; changed(); };
export const stopComparing = () => { timeline.compare = null; changed(); };
// a branch dropped from the comparison: let go first when memory runs short, unless shown or played into
export function dropCompared(id) {
  const ids = comparedIds().filter((k) => k !== id);
  timeline.compare = ids.length > 1 ? ids : null;
  if (id !== timeline.branch) tree?.forget(id);
  changed();
}
export const comparedIds = () => (timeline.compare === 'all' ? shownTreeNow()?.branches().map((b) => b.id) ?? [] : (timeline.compare ?? []).filter((id) => shownTreeNow()?.has(id)));
// The tracks to compare at time t, the one list every display draws them from: [{ id, label, tone, shown (the branch
// shown: the Character itself), history (its chain), frame, pose }], a frame shared by chains (before they fork) once.
export function compareTracks(t = timeline.time) {
  if (!timeline.compare || !shownTree) return [];
  const seen = new Set();
  return [timeline.branch, ...comparedIds().filter((id) => id !== timeline.branch)].flatMap((id) => {
    const h = shownTree.path(id); if (!h?.count || t > h.head() + 1e-6) return [];
    const s = h.frameAt(t), key = `${h.owner(s).id}:${s}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id, label: branchLabel(id), tone: toneOf(id), shown: id === timeline.branch, history: () => h, frame: s, pose: h.pose(s) }];
  });
}

export function clearHistory() { if (source) fresh(); }
// moments marked on the live history
export const markHistory = (marks) => { timeline.marks = marks; changed(); };

// a check turned on, or set otherwise, is evaluated over the whole history (and the Recording open) at once
const choices = () => JSON.stringify(enabled().map(({ id, settings: s }) => [id, s]));
watch(choices, (now, was) => {
  const before = new Map(JSON.parse(was ?? '[]').map(([id, s]) => [id, JSON.stringify(s)]));
  const ids = JSON.parse(now).filter(([id, s]) => before.get(id) !== JSON.stringify(s)).map(([id]) => id);
  if (!ids.length || !tree) return;
  check.fill(ids);
  if (timeline.recording) shownCheck.fill(ids);
  changed();
});


export function startTimeline() {
  listenForMoves();
  // (a new level ends the history of the one before)
  addEventListener('aya-scene', clearHistory);
  // (for scripts: the history, and commands run as the interface runs them)
  window.ayaTimeline = { timeline, shownFrame, live: () => tree?.path(tree.tip), tree: () => shownTree, shown: () => shown, layout: () => layout, scrubTo, settle, run: (name, input) => import('@/aya.js').then((m) => m.run(name, input)) };
}
