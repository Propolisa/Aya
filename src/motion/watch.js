// Watching the Gym's scenarios in the 3D Viewport, as game QA tools and replay systems play a test: a scenario's tape
// drives the runtime playing there (a Character, or the rig) from its start in its level, the Timeline keeps it and the
// Graph Editor shows its checks, its verdict is judged as it plays and in full when it ends, each problem marked on the
// Timeline. The player's input takes over at any moment. A suite plays scenarios one after another, with pause, next,
// previous and speed; when one needs another level the page reloads into it and the suite goes on.
import { reactive, watch } from 'vue';
import { state, run } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { tapeOf, verdict } from './gym.js';
import { sceneLevel } from '../scenes/level.js';
import { playing, playTape, handBack, characterFrame } from '@/playground/character.js';
import { stageState, sceneWorld, startView, loadLevel } from '../viewport/view.js';
import { frameCharacter } from '@/playground/camera.js';
import { setPlaying } from '@/playground/clock.js';
import { clearHistory, markHistory, onPlayerInput, resume, scrubTo, timeline } from '@/timeline/live.js';
import { chosen, setCheck } from '@/timeline/checks.js';
import { realism, judgedToo } from '@/checks/index.js';
import { viewport } from '../viewport/stage.js';

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2];
// (JUDGED: s between live verdicts at the least, or that many times what one takes; HOLD: s a verdict shows before the
// next scenario; FIRST: frames before a live verdict means anything)
const JUDGED = 1, COST = 8, HOLD = 2, FIRST = 15, PENDING = 'aya:gym:watch';

// items: what the suite plays, each { gym, scenario, runtime }, and `at` the one playing; phase: loading, playing, taken
// (the player took over at `taken` s), done, or idle; t: s played of `length`; verdict: so far, final once done; server:
// gym.run's verdict on the same scenario and runtime; results: each item's verdict as played; before: the runtime the
// viewport played before the suite
export const watching = reactive({ items: [], at: -1, phase: 'idle', speed: 1, t: 0, length: 0, verdict: null, final: false, taken: null, server: null, results: [], error: '', before: null });
export const current = () => watching.items[watching.at] ?? null;
export const scenarioOf = (item) => state.value.gyms?.[item?.gym]?.scenarios.find((s) => s.id === item.scenario) ?? null;

// the runtime the 3D Viewport plays now, named as the Gym names runtimes, and whether one can play there
export const viewportRuntime = () => playing.character && `character:${playing.character}`;
export const watchable = (runtime) => /^character:/.test(runtime) && !!state.value.characters?.[runtime.slice(10)];

// each runtime as the watch drives it: chosen to play, ready once it does, a tape played from its start (its recorder:
// frames as they come, track(), done()), and the tape handed back to the player
const drivers = {
  character: {
    choose: (id) => run('character.play', { character: id }),
    ready: (id) => playing.character === id && !!characterFrame(),
    play: (tape) => { const recorder = playTape(tape); return { ...recorder, done: () => recorder.frames.length >= tape.frames.length }; },
    handBack,
  },
};
const driverOf = (runtime) => { const [kind, id] = runtime.split(':'); return [drivers[kind], id]; };

const until = (ok, seconds = 180) => new Promise((done, fail) => {
  const from = performance.now(), poll = () => (ok() ? done() : performance.now() - from > seconds * 1000 ? fail(new Error('the 3D Viewport did not get ready')) : setTimeout(poll, 100));
  poll();
});
async function ready(runtime) {
  await startView(); await until(() => timeline.ready);
  const [driver, id] = driverOf(runtime);
  if (!driver.ready(id)) await driver.choose(id);
  await until(() => driver.ready(id));
  return driver;
}

// the level a gym plays in, as the 3D Viewport's page lays it as it loads (?world=, and the gym whose level it is)
const levelOf = (gym) => (gym.level.world === 'town' ? { world: 'town' } : { world: 'level', gym: gym.id });
const inLevel = (gym) => {
  const q = new URLSearchParams(location.search), want = levelOf(gym);
  return q.get('world') === want.world && (!want.gym || (q.get('gym') === want.gym && JSON.stringify(viewport.level) === JSON.stringify(sceneLevel(gym.level))));
};
// the page's address in a gym's level, playing a runtime; the project, quality and workspace kept
export function levelUrl(gym, runtime) {
  const q = new URLSearchParams(location.search);
  q.delete('gym'); q.set('workspace', q.get('workspace') ?? 'gym');
  for (const [k, v] of Object.entries({ ...levelOf(gym), ...(runtime && { runtime }) })) q.set(k, v);
  return `?${q}`;
}
function reloadInto(gym, runtime) {
  try { sessionStorage.setItem(PENDING, JSON.stringify({ items: watching.items, at: watching.at, speed: watching.speed, before: watching.before })); } catch {}
  watching.phase = 'loading';
  location.search = levelUrl(gym, runtime);
}

// the checks a scenario is judged by on in the Graph Editor, as its gym sets them; the choice before put back at the end
let checksBefore = null;
function showChecks(gym, scenario) {
  checksBefore ??= JSON.parse(JSON.stringify(chosen));
  for (const { id, settings } of [...realism(gym.limits), ...judgedToo(), ...(scenario.checks ?? [])]) setCheck(id, { on: true, settings: settings ?? {} });
}
function restoreChecks() {
  if (!checksBefore) return;
  for (const id of Object.keys(chosen)) delete chosen[id];
  Object.assign(chosen, checksBefore); checksBefore = null;
}

// what is playing: its recorder, the gym and scenario, and the frame loop that judges it
let recorder = null, playingNow = null, loop = 0, judgedAt = 0, holding = 0, plays = 0, ticked = 0;
const seconds = (frames) => frames.reduce((a, f) => a + f.dt, 0);
const judgeTrack = (track) => verdict(track, playingNow.scenario, playingNow.gym.limits, sceneWorld());
// the Timeline's marks: each problem at the time of its frame
const marksOf = (v, track) => { let t = 0; const at = track.frames.map((f) => (t += f.dt)); return v.marks.map((m) => ({ t: at[m.frame] ?? t, label: m.problem })); };
function settle(v, track, phase) {
  Object.assign(watching, { verdict: v, final: phase === 'done' });
  watching.results[watching.at] = { passed: v.passed, problems: v.problems, taken: phase === 'taken' };
  markHistory(marksOf(v, track));
}

function tick(now) {
  loop = requestAnimationFrame(tick);
  const dt = (now - (ticked || now)) / 1000; ticked = now;
  if (watching.phase === 'done') {
    if (stageState.playing && watching.at < watching.items.length - 1 && (holding -= dt * watching.speed) <= 0) step(1);
    return;
  }
  if (watching.phase !== 'playing' || !recorder) return;
  watching.t = seconds(recorder.frames);
  if (recorder.done()) return finish('done');
  if (recorder.frames.length < FIRST || now < judgedAt) return;
  const from = performance.now(), v = judgeTrack(recorder.track());
  judgedAt = now + Math.max(JUDGED * 1000, COST * (performance.now() - from));
  Object.assign(watching, { verdict: v, final: false });
}

function finish(phase) {
  if (watching.phase !== 'playing') return;
  listen(false);
  const track = recorder.track();
  watching.phase = phase;
  driverOf(current().runtime)[0].handBack();
  if (phase === 'taken') watching.taken = watching.t;
  holding = HOLD;
  if (track.frames.length) settle(judgeTrack(track), track, phase);
}
// the player's input, or a scrub on the Timeline, takes over from the tape
const takeOver = () => finish('taken');
function listen(on) {
  if (on) onPlayerInput.add(takeOver); else onPlayerInput.delete(takeOver);
}
watch(() => timeline.scrubbing, (scrubbing) => { if (scrubbing && watching.phase === 'playing') takeOver(); });
// (another runtime chosen while a tape plays ends it there)
watch(viewportRuntime, (now) => { if (watching.phase === 'playing' && now !== current().runtime) takeOver(); });
watch(() => watching.speed, (speed) => { playing.speed = speed; }, { immediate: true });

// The suite's item `at` played from its start: in its gym's level (the page reloads into it when it shows another),
// on its runtime, the Timeline afresh, the camera framing it.
async function playAt(at) {
  const ticket = ++plays;
  listen(false); cancelAnimationFrame(loop);
  if (watching.phase === 'playing') driverOf(current().runtime)[0].handBack();
  Object.assign(watching, { at, phase: 'loading', t: 0, verdict: null, final: false, taken: null, error: '' });
  const item = current(), gym = state.value.gyms?.[item.gym], scenario = scenarioOf(item);
  if (!scenario) return Object.assign(watching, { phase: 'idle', error: `no scenario ${item.scenario} in gyms["${item.gym}"]` });
  ui.active = { ...ui.active, gyms: item.gym };
  if (!watchable(item.runtime)) return Object.assign(watching, { phase: 'idle', error: `${item.runtime} plays only on the dev server (gym.run)` });
  if (!inLevel(gym)) {
    if (!viewport.loadLevel) return reloadInto(gym, item.runtime);
    loadLevel(null, { level: gym.level, gym: gym.id });
  }
  try {
    const driver = await ready(item.runtime);
    if (ticket !== plays) return;
    const tape = tapeOf(scenario);
    if (timeline.scrubbing || timeline.recording) resume();
    clearHistory(); showChecks(gym, scenario);
    playingNow = { gym, scenario };
    recorder = driver.play(tape);
    frameCharacter();
    Object.assign(watching, { phase: 'playing', length: tape.frames.reduce((a, [dt]) => a + dt, 0), server: gym.results?.[item.runtime]?.scenarios[scenario.id] ?? null });
    judgedAt = performance.now() + JUDGED * 1000;
    listen(true); loop = requestAnimationFrame(tick);
  } catch (e) { if (ticket === plays) Object.assign(watching, { phase: 'idle', error: e.message }); throw e; }
}

// A suite: the items played one after another from `at`, at a speed
export function playSuite(items, { at = 0, speed = watching.speed, before = viewportRuntime() } = {}) {
  if (!items.length) throw new Error('nothing to play');
  Object.assign(watching, { items, speed, results: [], before });
  setPlaying(true);
  return playAt(at);
}
// the next or previous item (by `by`), or this one again from its start
export const step = (by) => playAt(Math.max(0, Math.min(watching.items.length - 1, watching.at + by)));
export const reset = () => step(0);
// the scene paused, or played on (from a moment scrubbed to, live)
export function pause(on = stageState.playing) {
  if (on) setPlaying(false); else if (timeline.scrubbing) resume(); else setPlaying(true);
}
export function stop() {
  plays++; listen(false); cancelAnimationFrame(loop);
  if (watching.phase === 'playing') driverOf(current().runtime)[0].handBack();
  const before = watching.before;
  Object.assign(watching, { items: [], at: -1, phase: 'idle', verdict: null, results: [], before: null });
  restoreChecks(); markHistory([]);
  if (before && before !== viewportRuntime() && watchable(before)) driverOf(before)[0].choose(driverOf(before)[1]).catch(() => {});
}
// the playhead to a problem's moment
export const showProblem = (mark) => scrubTo(mark.t);

// (for scripts: what the watch plays and its verdict)
globalThis.aya = { ...globalThis.aya, watching };
// (a suite the page reloaded for goes on once the 3D Viewport plays again)
const pending = (() => { try { const p = JSON.parse(sessionStorage.getItem(PENDING)); sessionStorage.removeItem(PENDING); return p; } catch { return null; } })();
if (pending?.items?.length) startView().then(() => playSuite(pending.items, pending)).catch(() => {});
