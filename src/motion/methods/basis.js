// Basis: the harmonic terms (harmonic k, channel c) every cycle atom is written in, most significant first. Contact
// terms carry no motion energy but are always kept, as the voice always plays them (src/motion/synth.js Voice).
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { K } from '../../corpus/analysis.js';
import { channelsOf, significantTerms } from '../../corpus/channels.js';

function basisOf(corpus, tau) {
  const channels = channelsOf(corpus.skeleton), C = channels.weight.length, { kept, total, sum } = significantTerms(corpus.cycles, tau, channels);
  const moves = (t) => corpus.cycles.some((cy) => cy.re[Math.floor(t / C)][t % C] || cy.im[Math.floor(t / C)][t % C]), chosen = new Set(kept);
  const contacts = channels.always.flatMap((c) => Array.from({ length: K }, (_, k) => k * C + c)).filter((t) => !chosen.has(t) && moves(t));
  const order = [...total.keys()].sort((a, b) => total[b] - total[a]);
  return { terms: [...kept, ...contacts].map((t) => [Math.floor(t / C), t % C]), significant: kept.length, energy: order.map((t) => total[t] / sum) };
}

defineMethod('basis', {
  name: 'energy', describe: 'The fewest terms carrying tau of the corpus motion energy, as training picks them',
  settings: z.object({ tau: z.number().min(0).max(1).default(0.95) }),
  make: ({ tau }) => (corpus) => basisOf(corpus, tau),
});
defineMethod('basis', { name: 'all', describe: 'Every harmonic of every channel that moves', make: () => (corpus) => basisOf(corpus, 1) });
