// A training run as the Training editor draws it, folded from its events (events.js) one at a time: live as they arrive,
// or again from the first to any point of a saved run to scrub it. Plain data and typed arrays, no Vue.
export const STATUS = { waiting: 0, read: 1, kept: 2, mended: 3, flagged: 4, left: 5 };
const LATEST = 6;

export function createRun() {
  return {
    id: null, trains: 'export', t: 0, events: 0, sets: [], expected: 0, settings: {}, skeleton: null, done: null,
    stages: [], clips: { name: [], set: [], status: [], frames: [], keep: [], cycles: [], byKey: new Map(), byName: new Map() },
    poses: new Map(), latest: [], fit: null, phase: null, basis: null, points: null, clusters: null, sweep: [], actions: [],
    anchors: null, styles: null, field: null, marks: null, labels: null, moves: null, order: null, tiers: null, losses: null, networks: [], joints: null, held: [], metrics: new Map(),
  };
}

const setIndex = (run, set = '') => { let i = run.sets.indexOf(set); if (i < 0) i = run.sets.push(set) - 1; return i; };
function clipIndex(run, id, set) {
  const { clips } = run, key = `${set}|${id}`;
  let i = clips.byKey.get(key);
  if (i === undefined) {
    i = clips.name.push(id) - 1; clips.set.push(setIndex(run, set)); clips.status.push(STATUS.waiting); clips.frames.push(0); clips.keep.push(null); clips.cycles.push(0);
    clips.byKey.set(key, i); if (!clips.byName.has(id)) clips.byName.set(id, i);
  }
  return i;
}
const statusOf = (e) => (e.skipped ? STATUS.left : e.flags?.length ? STATUS.flagged : e.repair?.length || (e.keep && e.frames && (e.keep[0] > 0 || e.keep[1] < e.frames)) ? STATUS.mended : STATUS.kept);
const series = (run, name, unit) => run.metrics.get(name) ?? run.metrics.set(name, { unit, t: [], values: [] }).get(name);
const record = (run, name, t, value, unit) => { const s = series(run, name, unit); s.t.push(t); s.values.push(value); };

const ON = {
  run: (run, e) => Object.assign(run, { id: e.id, trains: e.trains ?? 'export', expected: e.clips ?? 0, settings: e.settings ?? {}, skeleton: e.skeleton ?? null, sets: [...(e.sets ?? [])] }),
  stage(run, e) {
    let s = run.stages.find((x) => x.stage === e.stage);
    if (!s) run.stages.push((s = { stage: e.stage, start: e.t, end: null }));
    if (e.state === 'end') Object.assign(s, { end: e.t, ms: e.ms ?? e.t - s.start, cached: e.cached, done: e.done });
  },
  clip(run, e) {
    const i = clipIndex(run, e.id, e.set), { clips } = run;
    if (e.frames) clips.frames[i] = e.frames;
    if (e.keep) clips.keep[i] = e.keep;
    const judged = e.stage === 'clean' || e.skipped || e.flags?.length;
    if (judged) clips.status[i] = Math.max(clips.status[i], statusOf({ ...e, frames: clips.frames[i] }));
    else if (clips.status[i] === STATUS.waiting) clips.status[i] = STATUS.read;
    if (e.pose) run.poses.set(i, e.pose);
    run.latest = [i, ...run.latest.filter((j) => j !== i)].slice(0, LATEST);
  },
  fit(run, e) {
    const i = run.clips.byName.get(e.id);
    if (i !== undefined) run.clips.cycles[i] = e.cycles?.length ?? 0;
    run.fit = e;
  },
  phase(run, e) {
    const was = run.phase;
    run.phase = { ...e, phases: e.phases ? Float32Array.from(e.phases) : was?.phases ?? null, clock: e.clock ? Float32Array.from(e.clock) : was?.clock ?? null };
    if (e.change !== undefined) record(run, 'phase change', e.t, e.change);
  },
  basis: (run, e) => { run.basis = e; },
  points(run, e) {
    const p = run.points, first = e.ids || !p;
    run.points = {
      dims: e.dims ?? p.dims, iteration: e.iteration ?? 0, of: e.of ?? 0, explained: e.explained ?? p?.explained ?? null, coords: Float32Array.from(e.coords),
      ids: first ? Int32Array.from(e.ids ?? []) : p.ids,
      clip: first ? Int32Array.from(e.clips ?? [], (name) => run.clips.byName.get(name) ?? -1) : p.clip,
      spans: first ? Float32Array.from(e.spans ?? []) : p.spans,
      speed: e.speed ? Float32Array.from(e.speed) : p?.speed ?? null,
    };
    if (e.explained) record(run, 'map explained', e.t, e.explained.slice(0, 2).reduce((a, v) => a + v, 0));
  },
  sweep(run, e) { run.sweep = [...run.sweep.filter((s) => s.k !== e.k), e].sort((a, b) => a.k - b.k); },
  clusters(run, e) {
    const labels = Uint16Array.from(e.labels), before = run.clusters?.labels;
    if (before?.length === labels.length && run.clusters.k === e.k) record(run, 'labels changed', e.t, labels.reduce((n, l, i) => n + (l !== before[i]), 0));
    run.clusters = { k: e.k, iteration: e.iteration ?? null, silhouette: e.silhouette ?? null, labels };
  },
  actions: (run, e) => { run.actions = e.actions; },
  marks: (run, e) => { run.marks = { dims: e.dims, coords: Float32Array.from(e.coords), kinds: e.kinds, clip: Int32Array.from(e.clips, (name) => run.clips.byName.get(name) ?? -1), spans: Float32Array.from(e.spans) }; },
  labels: (run, e) => { run.labels = { ...e, points: Int16Array.from(e.points), marks: Int16Array.from(e.marks ?? []) }; },
  anchors: (run, e) => { run.anchors = e; },
  styles: (run, e) => { run.styles = { origin: e.origin ?? null, styles: e.styles }; },
  field: (run, e) => { run.field = { dims: e.dims, width: e.width, centres: Float32Array.from(e.centres) }; },
  moves: (run, e) => { run.moves = e; },
  order(run, e) { run.order = { ...e, ranks: Int32Array.from(e.ranks ?? []) }; },
  tiers: (run, e) => { run.tiers = e; },
  // each loss a series over the steps, in the order it first came
  learn(run, e) {
    const l = (run.losses ??= { of: e.of, steps: [], series: new Map() }), at = l.steps.push(e.step) - 1;
    for (const [name, v] of Object.entries(e)) if (!['kind', 't', 'step', 'of'].includes(name)) (l.series.get(name) ?? l.series.set(name, []).get(name))[at] = v;
  },
  network: (run, e) => { run.networks = [...run.networks.filter((n) => n.name !== e.name), e]; },
  joints: (run, e) => { run.joints = e; },
  held: (run, e) => { run.held = [...run.held, e]; },
  metric: (run, e) => record(run, e.name, e.t, e.value, e.unit),
  done: (run, e) => { run.done = e; },
};

// one event folded into the run (unknown kinds are skipped: a newer pipeline may say more than this view draws)
export function apply(run, e) {
  run.t = Math.max(run.t, e.t ?? 0); run.events++;
  ON[e.kind]?.(run, e);
  return run;
}
// the run after its first n events
export function runAt(events, n = events.length) {
  const run = createRun();
  for (let i = 0; i < n; i++) apply(run, events[i]);
  return run;
}
// how many events have happened by time t (ms), events in time order
export function countAt(events, t) {
  let lo = 0, hi = events.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid].t <= t) lo = mid + 1; else hi = mid; }
  return lo;
}
