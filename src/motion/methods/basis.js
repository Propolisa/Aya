// Basis: the harmonic terms (harmonic k, channel c) every cycle atom is written in, most significant first. Always kept:
// contact terms, which carry no motion energy but the voice plays (src/motion/synth.js Voice), and the hips' first ROOTS
// harmonics ahead, across and up, a few cm that weigh little beside a limb's swing but without which the body glides
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { K } from '../../corpus/analysis.js';
import { channelsOf, significantTerms } from '../../corpus/channels.js';
import { ROOT, rotationOf } from '../body.js';

const ROOTS = 4;

// the fewest harmonics of each joint that carry `share` of its own motion
function ownOf(total, C, joints, share) {
  return Array.from({ length: joints }, (_, b) => {
    const own = Array.from({ length: 3 * K }, (_, i) => Math.floor(i / 3) * C + rotationOf(b) + (i % 3)).sort((a, z) => total[z] - total[a]), sum = own.reduce((s, t) => s + total[t], 0), kept = [];
    for (let had = 0, i = 0; sum > 0 && had < share * sum; i++) { kept.push(own[i]); had += total[own[i]]; }
    return kept;
  }).flat();
}
function basisOf(corpus, tau, share = 0) {
  const channels = channelsOf(corpus.skeleton), C = channels.weight.length, { kept, total, sum } = significantTerms(corpus.cycles, tau, channels);
  const moves = (t) => corpus.cycles.some((cy) => cy.re[Math.floor(t / C)][t % C] || cy.im[Math.floor(t / C)][t % C]), chosen = new Set(kept);
  const of = (list, most) => list.flatMap((c) => Array.from({ length: most }, (_, k) => k * C + c)), always = [...of([ROOT.forward, ROOT.side, ROOT.height], ROOTS), ...of(channels.always, K), ...ownOf(total, C, corpus.skeleton.names.length, share)].filter((t, i, all) => !chosen.has(t) && moves(t) && all.indexOf(t) === i);
  const order = [...total.keys()].sort((a, b) => total[b] - total[a]);
  return { terms: [...kept, ...always].map((t) => [Math.floor(t / C), t % C]), significant: kept.length, energy: order.map((t) => total[t] / sum) };
}

defineMethod('basis', {
  name: 'energy', describe: 'The fewest terms carrying tau of the corpus motion energy, as training picks them',
  settings: z.object({ tau: z.number().min(0).max(1).default(0.95) }),
  make: ({ tau }) => (corpus) => basisOf(corpus, tau),
});
defineMethod('basis', {
  name: 'each', describe: "Those of 'energy', which place a cycle among the others, and for every joint the fewest that carry `share` of its own motion: a neck or a shoulder blade moves little beside a leg, and is seen all the same",
  settings: z.object({ tau: z.number().min(0).max(1).default(0.95), share: z.number().min(0).max(1).default(0.95) }),
  make: ({ tau, share }) => (corpus) => basisOf(corpus, tau, share),
});
defineMethod('basis', { name: 'all', describe: 'Every harmonic of every channel that moves', make: () => (corpus) => basisOf(corpus, 1) });
