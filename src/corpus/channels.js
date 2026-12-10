// The channels every clip is measured in and how much each moves the body: shared by the corpus analysis and
// Aya's motion core, so it has no page of its own (no DOM).
import { K, CONTACT_POINTS } from './analysis.js';
import { bonesOf, channelWeight } from './weights.js';

const SPEED_SPAN = 0.25; // s: a term's speed counts as this long a displacement in its significance
const ROOT_SPAN = 0.5; // s: a cycle's mean speed (and turn rate) counts as the way it carries the body over this long

// ---- a bone's lever: the farthest any joint below it lies from it at rest (how far its rotation carries the body)
export function levers(skel) {
  const n = skel.names.length, world = [];
  for (let b = 0; b < n; b++) world[b] = skel.offsets[b].map((x, k) => x + (skel.parents[b] >= 0 ? world[skel.parents[b]][k] : 0));
  const points = [...world.map((p, b) => ({ p, b })), ...skel.tips.map((t) => ({ p: t.offset.map((x, k) => x + world[t.bone][k]), b: t.bone }))];
  const under = (b, a) => { for (let x = a; x >= 0; x = skel.parents[x]) if (x === b) return true; return false; };
  return world.map((w, b) => Math.max(0.05, ...points.filter((q) => under(b, q.b)).map((q) => Math.hypot(q.p[0] - w[0], q.p[1] - w[1], q.p[2] - w[2]))));
}

// the channels of a skeleton: each one's weight, whether it is a speed, its name, and the contacts (always played)
export function channelsOf(skeleton) {
  const lever = levers(skeleton), height = 0.9;
  // (root speeds and turn rate: about the displacement they make over a third of a second; contact: carried and played, never weighed)
  const weight = Float64Array.from([0.3, 0.3, 0.3 * height, 1, ...skeleton.names.flatMap((_, b) => [lever[b], lever[b], lever[b]]), ...CONTACT_POINTS.map(() => 0)]);
  const speedlike = [true, true, true, false, ...skeleton.names.flatMap(() => [false, false, false]), ...CONTACT_POINTS.map(() => false)];
  const names = ['root forward speed', 'root sideways speed', 'root turn rate', 'root height', ...skeleton.names.flatMap((nm) => ['x', 'y', 'z'].map((a) => `${nm} ${a}`)), ...CONTACT_POINTS.map((p) => `${p} contact`)];
  const always = CONTACT_POINTS.map((_, p) => names.length - CONTACT_POINTS.length + p);
  return { lever, weight, speedlike, names, always };
}

// ---- a term's weight in body motion: the displacement it makes (speeds per radian of the cycle), its speed counting as SPEED_SPAN
export function channelTermWeight({ weight, speedlike }, k, c, period) {
  const omega = 2 * Math.PI * (k + 1) / period;
  return weight[c] / (speedlike[c] ? omega : 1) * Math.sqrt(1 + (omega * SPEED_SPAN) ** 2);
}

// ---- the corpus's significant terms: the fewest (harmonic, channel) terms carrying tau of all motion energy
// (a channel's energy over the cycles that measured it, by their weights, counted as if all had: corpus/weights.js)
export function significantTerms(cycles, tau, channels) {
  const C = channels.weight.length, B = (C - 4 - CONTACT_POINTS.length) / 3, total = new Float64Array(K * C), measured = new Float64Array(C);
  for (const cy of cycles) {
    const w = bonesOf(cy, B);
    for (let c = 0; c < C; c++) { const u = channelWeight(w, c, B); measured[c] += u; if (u) for (let k = 0; k < K; k++) total[k * C + c] += u * (Math.hypot(cy.re[k][c], cy.im[k][c]) * channelTermWeight(channels, k, c, cy.period)) ** 2; }
  }
  for (let c = 0; c < C; c++) if (measured[c] && measured[c] !== cycles.length) for (let k = 0; k < K; k++) total[k * C + c] *= cycles.length / measured[c];
  const order = [...total.keys()].sort((a, b) => total[b] - total[a]), sum = total.reduce((a, b) => a + b, 0);
  const kept = []; let acc = 0; for (const t of order) { kept.push(t); acc += total[t]; if (acc >= tau * sum) break; }
  return { kept, total, sum };
}
// a cycle's place in the latent map: its significant terms (`kept`) weighted by the motion they make, its mean pose, how
// it carries the body and its tempo
// how much each of a cycle's map features was measured, or null when all were
export function featureWeights(cy, kept, channels) {
  const C = channels.weight.length, B = (C - 4 - CONTACT_POINTS.length) / 3, w = bonesOf(cy, B); if (!w) return null;
  const u = (c) => channelWeight(w, c, B);
  return [...kept.flatMap((t) => [u(t % C), u(t % C)]), ...Array.from({ length: C - 4 }, (_, j) => u(4 + j)), 1, 1, 1, 1];
}
export function mapFeatures(cy, kept, channels) {
  const C = channels.weight.length;
  return [...kept.flatMap((t) => { const k = Math.floor(t / C), c = t % C, w = channelTermWeight(channels, k, c, cy.period); return [cy.re[k][c] * w, cy.im[k][c] * w]; }), ...Array.from(cy.mean.slice(4, C), (x, j) => x * channels.weight[4 + j] * 0.5), cy.mean[0] * ROOT_SPAN, cy.mean[1] * ROOT_SPAN, cy.mean[2] * ROOT_SPAN, Math.log(cy.period) * 0.3];
}
