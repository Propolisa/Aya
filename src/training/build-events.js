// A model build (src/motion/build.mjs) told as training events (events.js): each build stage as it ends, with what it
// made. `emit` takes each event; the build calls the teller with each stage's name and output as its timer laps.
import { choiceFor } from '../motion/stages.js';
import { KIND } from '../motion/model.js';
import { libraryKey } from '../motions/clip-keys.js';
import { SAMPLES } from '../corpus/analysis.js';

const round = (v, d = 5) => +v.toFixed(d);
const setOf = (clip) => libraryKey(clip)?.split('/')[0] ?? clip.set ?? '';
const mean = (list) => list.reduce((a, v) => a + v, 0) / (list.length || 1);

export function buildTeller(emit, pipeline, { id = 'build' } = {}) {
  const t0 = performance.now(), seen = {}, choices = {};
  let mark = 0;
  // (a stage's events at its end, but the analysis's: the run and its clips said over the time it took)
  const say = (kind, fields, t = mark) => emit({ kind, t, ...fields });
  const xy = (p) => [round(p[0], 4), round(p[1] ?? 0, 4)];

  const DESCRIBE = {
    analysis(corpus) {
      const clips = [...new Map([...corpus.cycles, ...corpus.moves].map((x) => [x.clip.name, x.clip])).values()];
      say('run', { id, trains: 'build', sets: [...new Set(clips.map(setOf))], clips: clips.length, settings: { pipeline: choices }, skeleton: { names: corpus.skeleton.names, parents: corpus.skeleton.parents } }, 0);
      say('stage', { stage: 'analysis', state: 'start' }, 0);
      clips.forEach((clip, index) => say('clip', { stage: 'analyse', id: clip.name, set: setOf(clip), index, of: clips.length }, Math.round(mark * index / clips.length)));
      say('metric', { name: 'cycles', value: corpus.cycles.length }); say('metric', { name: 'moves', value: corpus.moves.length });
    },
    basis(basis) {
      const kept = basis.energy.slice(0, basis.significant).reduce((a, v) => a + v, 0);
      say('basis', { tau: choices.basis.settings.tau ?? 1, kept: basis.significant, of: basis.energy.length, energy: round(kept), shares: basis.energy.map((v) => round(v)) });
    },
    latent(latent) {
      const { cycles } = seen.analysis;
      say('points', { dims: 2, iteration: -1, ids: cycles.map((_, i) => i), clips: cycles.map((cy) => cy.clip.name), spans: cycles.flatMap((cy) => [round(cy.start, 3), round(cy.start + cy.period, 3)]), coords: latent.points.flatMap(xy) });
      if (latent.explained !== null && latent.explained !== undefined) say('metric', { name: 'latent explained', value: round(latent.explained, 4) });
    },
    covariance(covariance) {
      const { method, settings } = choiceFor(pipeline, 'covariance'), read = method.read?.(settings)(covariance.header, covariance.data, seen.latent.dims);
      const anchors = read?.anchors ?? read?.gaussians;
      if (anchors?.length) say('field', { dims: 2, width: round(read.width ?? covariance.header.width ?? 0, 4), centres: anchors.flatMap((a) => xy(a.centre)) });
    },
    moves(moves) {
      const list = seen.analysis.moves, C = list[0]?.curves[0].length ?? 0, analysed = 3 * SAMPLES + 1, kinds = [...new Set(list.map((m) => m.kind))];
      say('moves', {
        method: choices.moves.method, channels: C, samples: analysed,
        kinds: kinds.map((kind) => { const at = list.flatMap((m, i) => (m.kind === kind ? [i] : [])); return { kind, count: at.length, numbers: round(mean(at.map((i) => moves.records[i].values.length)), 1), samples: C * analysed }; }),
      });
    },
    assembled({ header, order }) {
      const cycles = seen.analysis.cycles, atomOf = new Int32Array(cycles.length);
      order.forEach(({ kind, i }, a) => { if (kind === KIND.cycle) atomOf[i] = a; });
      say('order', { method: choices.order.method, tiers: header.atoms.tiers, ranks: Array.from(atomOf) });
      // (the actions the build names: gaits by speed and the moves' kinds; a styled cycle is in none)
      const gaits = header.actions.filter((a) => a.atoms.some((x) => order[x].kind === KIND.cycle)), label = new Uint16Array(cycles.length).fill(gaits.length);
      gaits.forEach((a, j) => a.atoms.forEach((x) => { if (order[x].kind === KIND.cycle) label[order[x].i] = j; }));
      const points = seen.latent.points, centre = (members) => [0, 1].map((k) => round(mean(members.map((i) => points[i][k])), 4));
      const groups = [...gaits.map((a) => a.id), 'styled'].map((name, j) => ({ name, members: [...label.keys()].filter((i) => label[i] === j) })).filter((g) => g.members.length);
      say('clusters', { k: gaits.length + 1, labels: Array.from(label) });
      say('actions', { actions: groups.map((g, id) => ({ id, name: g.name, members: g.members.length, period: round(Math.exp(mean(g.members.map((i) => Math.log(cycles[i].period)))), 3), map: centre(g.members) })) });
      const neutral = cycles.flatMap((cy, i) => (!cy.clip.set && cy.clip.style === 'Neutral' ? [i] : []));
      if (header.styles?.length) say('styles', { origin: neutral.length ? centre(neutral) : [0, 0], styles: header.styles.map((s) => ({ id: s.id, direction: xy(s.direction) })) });
    },
  };

  const tell = (name, output) => {
    seen[name] = output;
    if (name === 'analysis') Object.assign(choices, Object.fromEntries(['analysis', 'basis', 'latent', 'covariance', 'moves', 'order'].map((s) => { const c = choiceFor(pipeline, s); return [s, { method: c.method.name, settings: c.settings }]; })));
    const start = mark; mark = Math.round(performance.now() - t0);
    if (name !== 'analysis') say('stage', { stage: name, state: 'start' }, start);
    DESCRIBE[name]?.(output);
    say('stage', { stage: name, state: 'end', ms: mark - start });
  };
  // the levels written, and the build's end
  tell.done = (sizes, source) => {
    const start = mark; mark = Math.round(performance.now() - t0);
    say('stage', { stage: 'tiers', state: 'start' }, start);
    say('tiers', { tiers: Object.entries(sizes).map(([tier, s]) => ({ tier, ...s })), source });
    say('stage', { stage: 'tiers', state: 'end', ms: mark - start });
    say('done', { ok: true, ms: mark });
  };
  return tell;
}
