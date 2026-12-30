// What each node shows while its Character plays: a few words and, where one fits, a level from 0 to 1 (a layer's weight
// now, the latent point's speed); `on` marks a rule whose move plays (`rule`: which, of a behaviour's), `warn` what will not
// apply until acted on.
import { stages, choiceFor, layerKinds } from '../motion/stages.js';
import { learns } from '../motion/model.js';
import { simulationRun } from '../geometry/cloth/solver.js';
import { ownBody, skeletonOf } from '../models/body.js';
import { weightsAt } from '../motion/layers/state-machine.js';

const GAIT_MOVES = ['start', 'stop', 'turn'], FASTEST = 6, LATENT_FAST = 3;
const level = (v) => Math.max(0, Math.min(1, v));
const fixed = (v, n = 2) => (v ?? 0).toFixed(n);
const moveText = (move) => (move.playing ? `${move.kind} at ${fixed(move.t)} s` : `${move.kind}: running up`);

// the build stages whose method or settings differ in a pipeline now from those its model was built with
export function staleStages(pipeline, built) {
  if (!pipeline || !built) return [];
  return [...stages.values()].filter((s) => {
    if (s.when !== 'build') return false;
    const { method, settings } = choiceFor(pipeline, s.name);
    return JSON.stringify({ method: method.name, settings }) !== JSON.stringify(built[s.name]);
  }).map((s) => s.name);
}
export const stale = (pipeline, built) => staleStages(pipeline, built).length > 0;

// (the first Clip a node plays on another skeleton than its pipeline plays on: a learning one Aya's, another the
// Character's own; on: { data, character })
function offSkeleton(node, pipeline, on) {
  if (!node.clips?.length || !on?.character) return null;
  const wants = !pipeline || learns(pipeline) ? '' : skeletonOf(ownBody(on.character, on.data), on.data), has = (id) => on.data.clips?.[id]?.skeleton ?? '';
  const clip = node.clips.find((id) => on.data.clips?.[id] && has(id) !== wants);
  return clip && { clip, has: has(clip), wants };
}
// (nodes that act on learned motion: a rule plays the model's moves, a coefficient layer its latent space)
export const needsLearned = (node) => node.kind === 'rule' || node.kind === 'behaviour' || (node.kind === 'layer' && layerKinds.get(node.layerKind)?.stage === 'coefficients');

const STAGES = {
  travel: (l) => ({ text: `latent speed ${fixed(l.latentSpeed)}`, level: level(l.latentSpeed / LATENT_FAST) }),
  synthesis: (l) => ({ text: `${l.atoms?.length ?? 0} atoms mixed` }),
  warp: (l) => ({ text: l.move ? moveText(l.move) : 'no move', on: !!l.move }),
  transition: (l) => ({ text: l.move?.playing ? `${l.move.kind} over the gait` : 'the gait' }),
  ground: (l) => ({ text: `${l.held} points held` }),
  flight: (l) => ({ text: l.airborne ? 'in the air' : 'held up' }),
  balance: (l) => ({ text: `${l.held ? 'over its support' : 'no support'}` }),
};
// a State Machine's state now, as runtime.js inspect gives it: its states playing, presses waiting, values and
// conditions; a transition taken lights for PULSE s
const PULSE = 0.4, FLAGS = ['true', 'false', 'pressed', 'released'];
const valueText = (v, how) => (v === undefined ? '' : how?.every((h) => FLAGS.includes(h)) ? (v ? 'on' : 'off') : fixed(v));
const valuesOf = (l) => Object.assign({}, ...Object.values(l.inside ?? {}).map((m) => m.values));
const waits = (m, name, buffer) => m.presses?.[name] != null && m.clock - m.presses[name] <= buffer;
const valueRows = (values, sockets) => Object.fromEntries(sockets.filter((s) => s.id in values).map((s) => [s.id, { text: valueText(values[s.id], s.how), on: !!values[s.id] }]));
function stateReadout(n, m) {
  const run = m.runs.find((r) => r.name === n.state); if (!run) return { text: 'waiting' };
  const v = n.blend && (m.values?.[n.blend.by] ?? 0), weights = n.blend ? weightsAt(n.blend.points, v) : [];
  const rows = n.blend ? { by: { text: fixed(v) }, ...Object.fromEntries(n.blend.points.map((p, k) => { const w = weights.find(([clip]) => clip === p.clip)?.[1] ?? 0; return [`point:${k}`, { text: fixed(w), level: w, on: w > 0 }]; })) } : {};
  const text = run !== m.runs[0] ? `leaving, weight ${fixed(run.w)}` : m.runs.length > 1 ? `entering, weight ${fixed(run.w)}` : `playing, ${Math.round(run.u * 100)}%`;
  // (what its preview shows: the Clips it plays by weight, at its clock)
  return { text, level: run.u, on: true, rows, preview: { refs: n.blend ? weights : [[n.previews[0]?.id, 1]], at: run.u } };
}
function transitionReadout(n, m) {
  const holds = m.holds?.[n.index] ?? [], age = m.taken === n.index ? m.clock - m.takenAt : Infinity, fading = age < Infinity && m.runs.length > 1 && m.runs[0].w < 1;
  const waiting = n.conditions.filter((c) => c.is === 'pressed' && waits(m, c.if, n.buffer)).map((c) => c.if);
  const rows = Object.fromEntries(n.conditions.map((c, j) => [`when:${j}`, { text: waiting.includes(c.if) ? 'waiting' : valueText(m.values?.[c.if], [c.is]), on: !!holds[j], off: !holds[j] }]));
  const text = fading ? `blending, ${Math.round(m.runs[0].w * 100)}%` : age < PULSE ? 'taken' : waiting.length ? `${waiting.join(', ')} pressed, waiting` : !holds.length ? (n.end ? 'at its end' : 'always') : `${holds.filter(Boolean).length} of ${holds.length} hold`;
  return { text, on: fading || age < PULSE, flash: age < PULSE, progress: fading ? m.runs[0].w : undefined, level: fading ? m.runs[0].w : undefined, rows };
}
// a group of states: as the one of them playing reads, lit while one plays, flashing as a transition in it is taken
function groupReadout(n, m) {
  const member = n.members.find((s) => m.runs.some((r) => r.name === s.state)), age = n.transitions.includes(m.taken) ? m.clock - m.takenAt : Infinity;
  const own = member ? stateReadout(member, m) : { text: 'waiting' };
  return { ...own, text: member ? `${member.label}: ${own.text}` : own.text, flash: age < PULSE, rows: {} };
}
const inMachine = (f) => (n, l) => { const m = l.inside?.[n.runtimeKey]; return m ? f(n, m) : null; };
const KINDS = {
  intent: (n, l) => { const speed = Math.hypot(...(l.intent?.velocity ?? [0, 0])); return { text: `${fixed(speed, 1)} m/s${l.intent?.action ? `, ${l.intent.action}` : ''}`, level: level(speed / FASTEST) }; },
  model: (n, l, pipeline) => (!learns(pipeline) ? { text: 'made from the Skeleton' } : stale(pipeline, l.built) ? { text: 'build stages changed: rebuild', warn: true } : { text: 'built as its pipeline says' }),
  stage: (n, l) => STAGES[n.stage]?.(l),
  layer: (n, l) => { const w = l.layers?.[n.runtimeKey] ?? 0, state = l.states?.[n.runtimeKey], m = l.inside?.[n.runtimeKey]; return { text: state ? `${state}, weight ${fixed(w)}` : `weight now ${fixed(w)}`, level: w, rows: m && valueRows(m.values ?? {}, n.inputs) }; },
  state: inMachine(stateReadout),
  transition: inMachine(transitionReadout),
  stategroup: inMachine(groupReadout),
  parameters: inMachine((n, m) => ({ rows: Object.fromEntries(n.outputs.map((s) => [s.id, { text: waits(m, s.id, n.buffer) ? 'pressed, waiting' : valueText(m.values?.[s.id], s.how), on: !!m.values?.[s.id] }])) })),
  character: (n, l) => ({ rows: valueRows(valuesOf(l), n.outputs) }),
  body: () => { const run = simulationRun(); return run && { text: `simulating on the ${run.text}`, on: true }; },
  action: (n, l) => { const v = valuesOf(l)[n.name]; return { rows: { value: { text: valueText(v, ['true']), on: !!v } } }; },
  rule: (n, l) => (l.move?.rule === n.rule ? { text: moveText(l.move), on: true } : { text: 'waiting' }),
  behaviour: (n, l) => (n.rules.some((r) => r.on && r.id === l.move?.rule) ? { text: moveText(l.move), on: true, rule: l.move.rule } : null),
  gait: (n, l) => (l.move && !l.move.rule && GAIT_MOVES.includes(l.move.kind) ? { text: moveText(l.move), on: true } : { text: 'waiting' }),
  driver: (n, l) => { if (n.missing) return { text: 'drives nothing now: its value is gone', warn: true }; const v = l.drivers?.[n.index]; return v == null ? { text: 'no value', warn: true } : { text: `= ${fixed(v, 3)}`, level: level(v) }; },
  output: (n, l) => ({ text: `${fixed(l.speed, 1)} m/s${l.event ? `, ${l.event.kind}${l.event.part ? ` ${l.event.part}` : l.event.action ? ` ${l.event.action}` : ''}` : ''}` }),
};

// a node's readout from what its Character does now (live, null while it is not playing); a rule not followed says so
export function readoutOf(node, live, pipeline, on = null) {
  if (node.kind === 'rule' && !node.linked) return { text: 'not followed: link it to Rules', warn: true };
  if (needsLearned(node) && pipeline && !learns(pipeline)) return { text: 'needs learned motion: its pipeline learns none', warn: true };
  const off = offSkeleton(node, pipeline, on);
  const named = (id) => (id ? on.data.skeletons?.[id]?.name ?? id : "Aya's skeleton");
  if (off) return { text: `${on.data.clips[off.clip].name ?? off.clip} is on ${named(off.has)}, played on ${named(off.wants)}`, warn: true };
  return live ? KINDS[node.kind]?.(node, live, pipeline) ?? null : null;
}
