// A joint's composition through the pipeline: from a frame the runtime traced (createCharacter's trace), what each step
// changed of one joint, in pipeline order. A step's change is the joint's local rotation change (degrees) and how far its
// end moved (cm). With the chain on, each step's impact also counts its parents' turns up to the root, weighted by a
// falloff over their distance, as they move the joint's end in the world.
import { Pose, qexp, qconj, qmul, angleOf } from './kinematics.js';
import { rotationOf, ROOT } from './body.js';
import { kindLabel } from './stack.js';
import { falloff } from './synth.js';
import { toEngine } from './handedness.js';

export const STEP_LABELS = { synthesis: 'Latent Synthesis', slope: 'Slope', transition: 'Move and Warp', ground: 'Ground', warp: 'Lean (Warp)', balance: 'Balance' };
// (the node each frame stage's step links to in the Character's graph)
export const STEP_NODES = { synthesis: 'synthesis', slope: 'ground', transition: 'transition', ground: 'ground', warp: 'warp', balance: 'balance' };
const LEAST = { cm: 0.05, deg: 0.05 };

const parentsOf = (skeleton, b) => { const chain = []; for (let a = b; a >= 0; a = skeleton.parents[a]) chain.push(a); return chain; };
// a joint's end: its first child's joint, else its own
const endOf = (skeleton, b) => { const c = skeleton.parents.indexOf(b); return c < 0 ? b : c; };
// the channels a joint's own turn (and the root's height) is made of
const ownChannels = (b, root) => [0, 1, 2].map((k) => rotationOf(b) + k).concat(root ? [ROOT.height] : []);

const Q = () => new Float64Array(4);
const q1 = Q(), q2 = Q(), q3 = Q();
function turnedBy(before, after, b) {
  const r = rotationOf(b);
  qexp(q1, before[r], before[r + 1], before[r + 2]); qexp(q2, after[r], after[r + 1], after[r + 2]);
  return angleOf(qmul(q3, qconj(q1, q1), q2)) * 180 / Math.PI;
}

// what a step's layer aims at, in words: its chain or bone and where its target is
export function targetsOf(layer, marks = []) {
  const s = layer?.settings ?? {}, part = s.chain ?? s.bone ?? s.chains?.join(', ');
  const at = s.space === 'socket' ? `socket ${s.socket}` : s.space === 'found' ? 'what its rule found' : s.space === 'world' ? `world (${s.target.join(', ')})` : s.target ? `character (${s.target.join(', ')})` : null;
  const named = [part, at].filter(Boolean).join(' to ');
  return [...(named ? [named] : []), ...marks.map((m) => `${m.kind} at (${m.at.map((v) => v.toFixed(2)).join(', ')})`)];
}

// a step's name: a frame stage's label, a layer's name (its rule's after it)
export const stepLabel = (step) => (step.layer ? `${step.layer.name || kindLabel(step.layer.kind)}${step.rule ? ` (${step.rule})` : ''}` : STEP_LABELS[step.key] ?? kindLabel(step.key));

// The rows of joint `b`'s composition, sorted by impact, and the total: { joint, rows: [{ key, label, deg, cm, impact,
// moved, sources, targets, step }], total: { deg, cm }, moved }. moved: how far the step carried the joint's end in the
// world (m, [x, y, z]); over the steps they sum to its whole change from the rest pose.
export function composition(trace, skeleton, b, { chain = false, reach = Infinity, falloff: kind = 'smooth' } = {}) {
  const pose = new Pose(skeleton), frame = { heading: trace.heading, position: [0, 0, 0], base: 0 }, end = endOf(skeleton, b);
  const parents = parentsOf(skeleton, b).map((a, depth) => ({ a, weight: depth === 0 ? 1 : chain ? falloff(kind, depth / (reach + 1)) : 0, channels: ownChannels(a, skeleton.parents[a] < 0) })).filter((p) => p.weight > 0);
  const endAt = (x) => toEngine(Array.from(pose.update(x, frame).joint[end]));
  // (the rest pose stands at the hips' synthesized height, so their height counts only as later steps change it)
  const rest = new Float64Array(trace.steps[0].channels.length), rows = [];
  rest[ROOT.height] = trace.steps[0].channels[ROOT.height];
  let before = rest;
  for (const step of trace.steps) {
    const after = step.channels, there = endAt(after), was = endAt(before), moved = there.map((v, k) => v - was[k]);
    const shift = parents.map(({ a, weight, channels }) => {
      const x = Float64Array.from(after); for (const c of channels) x[c] = before[c];
      return { a, weight, cm: 100 * Math.hypot(...endAt(x).map((v, k) => v - there[k])) };
    });
    const cm = shift.find((p) => p.a === b).cm, impact = shift.reduce((sum, p) => sum + p.weight * p.cm, 0), deg = turnedBy(before, after, b);
    rows.push({ key: step.key, label: stepLabel(step), deg, cm, impact, moved, sources: [...(step.atoms ?? []), ...(step.move ? [step.move] : [])], targets: step.layer ? targetsOf(step.layer, step.marks) : [], step });
    before = after;
  }
  const start = endAt(rest), whole = endAt(before).map((v, k) => v - start[k]);
  return {
    joint: skeleton.names[b], chain, rows: rows.filter((r) => r.impact >= LEAST.cm || r.deg >= LEAST.deg).sort((p, q) => q.impact - p.impact || q.deg - p.deg),
    total: { deg: turnedBy(rest, before, b), cm: 100 * Math.hypot(...whole) }, moved: whole, all: rows,
  };
}
