// The run the Training editor shows: its events as they arrive (the live stream, a saved run, or one acted out in a
// worker), a playhead that follows them or is scrubbed back through them, and the run folded up to the playhead.
import { computed, reactive, shallowRef, triggerRef } from 'vue';
import { createRun, apply, runAt, countAt, STATUS } from './run.js';
import { library } from '@/motions/library.js';
import { parseLines, toLine } from './events.js';
import { trainer } from './trainer.js';

export const RUNS = '/api/runs';
// the models a run can train: the statistical export, a pipeline's model file, the learned decompressor
export const MODELS = { export: 'Statistical Export', build: 'Model Build', learned: 'Learned Decompressor' };
const BUILT = [
  { id: 'live', trains: 'export', label: 'Live Run', describe: 'The training run as it goes, on the dev server or in this browser' },
  { id: 'model:default', trains: 'export', label: 'Replay: Default Model', describe: "The steps run again on the default model's cycles: clips as the model keeps them, no quality pass" },
  { id: 'synthetic:10000', trains: 'export', label: 'Synthetic: 10,000 Clips', describe: 'A made-up corpus at full scale, with a quality pass; for the view, never for judging the pipeline' },
];
// the runs saved beside the exports (server/runs.js): model builds, learned networks and export trainings
const ABOUT = { export: 'An export training as it ran', build: "A pipeline's model build as it ran (model.build, or src/motion/build.mjs --events)", learned: 'A learned network: its losses as train.py recorded them, then judged as the model runs it (src/training/learned-events.mjs)' };
export const savedRuns = shallowRef([]);
export const SOURCES = computed(() => [...BUILT, ...savedRuns.value.map((r) => ({ id: `run:${r.file}`, trains: r.trains, label: r.id, describe: `${ABOUT[r.trains] ?? ''}: ${r.file}` }))]);
export const listRuns = () => fetch(RUNS).then((r) => (r.ok ? r.json() : [])).then((list) => { savedRuns.value = list; }).catch(() => {});

// clock: the playhead, ms of run time, held at the newest event while a run is still arriving; speed: run ms per ms
export const player = reactive({ source: null, label: '', status: '', playing: true, speed: 1, clock: 0, end: 0, count: 0 });
export const run = shallowRef(createRun());
let events = [], folded = 0, stop = () => {};
// (for the checks that drive the editor from outside)
globalThis.aya = { ...globalThis.aya, training: { player, run, seek: (t) => seek(t) } };

function receive(list) {
  for (const e of list) events.push(e);
  player.end = events.at(-1)?.t ?? 0; player.count = events.length;
}
function reset(source, label) {
  stop(); stop = () => {}; events = []; folded = 0;
  Object.assign(player, { source, label, status: '', clock: 0, end: 0, count: 0, playing: true });
  run.value = createRun();
}

export function open(source) {
  const [kind, arg] = source.split(':');
  reset(source, SOURCES.value.find((s) => s.id === source)?.label ?? source);
  if (kind === 'run') {
    player.status = 'loading the run';
    const file = source.slice(4);
    fetch(`${RUNS}/${encodeURIComponent(file)}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`no run ${file}`))))
      .then((text) => { if (player.source === source) { player.status = ''; receive(parseLines(text)); } })
      .catch((e) => { player.status = e.message; });
    return;
  }
  if (kind === 'live') {
    let following = true;
    player.status = 'waiting for a run';
    trainer().follow((e) => { if (following) { player.status = ''; receive([e]); } })
      .then((done) => { if (following && !done.ok && !events.length) player.status = 'no run is going'; });
    stop = () => { following = false; };
    return;
  }
  const worker = new Worker(new URL('./replay.worker.js', import.meta.url), { type: 'module' });
  player.status = 'acting the run out';
  worker.onmessage = ({ data }) => {
    if (data.events) receive(data.events);
    if (data.end || data.error) { player.status = data.error ?? ''; worker.terminate(); }
  };
  worker.postMessage(kind === 'model' ? { model: arg } : { synthetic: +arg });
  stop = () => worker.terminate();
}
// a saved run (NDJSON), played from its start
export function openFile(text, name) { reset(`file:${name}`, name); receive(parseLines(text)); }
export const eventsText = () => events.map(toLine).join('');

// the playhead moved by dt ms of wall time; the run folded on to it, or again from the start when it went back
export function advance(dt) {
  if (player.playing) player.clock = Math.min(player.end, player.clock + dt * player.speed);
  const n = countAt(events, player.clock);
  if (n === folded) return false;
  if (n < folded) { run.value = runAt(events, n); folded = n; }
  else { for (; folded < n; folded++) apply(run.value, events[folded]); triggerRef(run); }
  return true;
}
export function seek(t) { player.clock = Math.max(0, Math.min(player.end, t)); advance(0); }
export const togglePlay = () => { if (!player.playing && player.clock >= player.end) player.clock = 0; player.playing = !player.playing; };

// a run's clip in the library, or null
const named = (list, name) => list?.find((c) => c.name === name);
// (in its set, else any: a model names some clips without their set, as ABM's legs-only takes)
export const itemOf = (r, i) => (i >= 0 ? named(library.value[r.sets[r.clips.set[i]]], r.clips.name[i]) ?? named(Object.values(library.value).flat(), r.clips.name[i]) ?? null : null);
// the clip, once the run has read it (training has it retargeted then) and not left it out
export const retargetedItem = (r, i) => (i >= 0 && r.clips.status[i] >= STATUS.read && r.clips.status[i] !== STATUS.left ? itemOf(r, i) : null);
