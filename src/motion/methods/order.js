// Order: which atoms come first. A quality tier is a prefix of the atoms, so the order decides what each tier keeps.
// The first method covers before it adds detail: one atom of every group (each style's walk, then each style and take,
// each gait, each move kind), then farthest-point sampling until the space is evenly covered, then the rest by energy.
// A lower tier so loses fine detail but keeps every style and action. The input: { corpus, latent, groups }, where
// groups.cycles and groups.moves are levels, coarse to fine, each a key per atom (null: in no group at that level).
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { K } from '../../corpus/analysis.js';
import { channelsOf, channelTermWeight } from '../../corpus/channels.js';
import { KIND } from '../model.js';

const MOMENTS = [0, 8, 16, 24, 32, 40, 48];
// what sets atoms apart: a cycle's latent point; a move's weighted channels at a few moments
const moveFeatures = (moves, weight) => moves.map((m) => MOMENTS.flatMap((u) => Array.from(m.curves[u], (v, c) => v * (c < 3 ? 0.3 : weight[c]))));
// how much an atom moves the body: a cycle's weighted harmonic energy, a move's weighted spread about its mean
const cycleEnergy = (cy, ch) => { let e = 0; for (let k = 0; k < K; k++) for (let c = 0; c < cy.mean.length; c++) e += (channelTermWeight(ch, k, c, cy.period) ** 2) * (cy.re[k][c] ** 2 + cy.im[k][c] ** 2); return e; };
const moveEnergy = (m, weight) => m.curves[0].reduce((e, _, c) => { const w = (c < 3 ? 0.3 : weight[c]) ** 2, mu = m.curves.reduce((a, r) => a + r[c], 0) / m.curves.length; return e + m.curves.reduce((a, r) => a + w * (r[c] - mu) ** 2, 0); }, 0);
const d2 = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += (a[k] - b[k]) ** 2; return s; };

// the order of one kind's atoms in three phases: [cover, spread, fill]
function phases(points, levels, energy, spacing) {
  const n = points.length, taken = new Uint8Array(n), cover = [];
  for (const keys of levels) {
    const groups = new Map(); keys.forEach((k, i) => { if (k !== null && k !== undefined) (groups.get(k) ?? groups.set(k, []).get(k)).push(i); });
    for (const members of groups.values()) {
      if (members.some((i) => taken[i])) continue;
      const centre = points[members[0]].map((_, k) => members.reduce((a, i) => a + points[i][k], 0) / members.length);
      const medoid = members.reduce((b, i) => (d2(points[i], centre) < d2(points[b], centre) ? i : b));
      taken[medoid] = 1; cover.push(medoid);
    }
  }
  // farthest points from what is kept, until none lies farther than `spacing` times the median distance to a neighbour
  const nearestGap = Array.from({ length: n }, (_, i) => { let best = Infinity; for (let j = 0; j < n; j++) if (j !== i) best = Math.min(best, d2(points[i], points[j])); return best; }).sort((a, b) => a - b);
  const enough = nearestGap[n >> 1] * spacing ** 2, gap = new Float64Array(n).fill(Infinity), spread = [];
  const keep = (j) => { for (let i = 0; i < n; i++) if (!taken[i]) gap[i] = Math.min(gap[i], d2(points[i], points[j])); };
  cover.forEach(keep);
  for (;;) {
    let far = -1; for (let i = 0; i < n; i++) if (!taken[i] && (far < 0 || gap[i] > gap[far])) far = i;
    if (far < 0 || (cover.length + spread.length > 0 && gap[far] <= enough)) break;
    taken[far] = 1; spread.push(far); keep(far);
  }
  const fill = [...Array(n).keys()].filter((i) => !taken[i]).sort((a, b) => energy[b] - energy[a]);
  return [cover, spread, fill];
}
// kinds' phases merged: phase by phase, the kinds interleaved by rank within each
const merge = (byKind) => [0, 1, 2].flatMap((p) => byKind.flatMap(([kind, ph]) => ph[p].map((i, r) => [(r + 0.5) / ph[p].length, { kind, i }])).sort((a, b) => a[0] - b[0]).map(([, x]) => x));

defineMethod('order', {
  name: 'coverage', describe: 'Every style and action first, then even coverage of the space, then the rest by energy',
  settings: z.object({ spacing: z.number().positive().default(2).meta({ description: 'Coverage is even once no atom lies farther from a kept one than this many times the median neighbour distance' }) }),
  make: ({ spacing }) => ({ corpus, latent, groups }) => {
    const ch = channelsOf(corpus.skeleton);
    return merge([
      [KIND.cycle, phases(latent.points, groups.cycles, corpus.cycles.map((cy) => cycleEnergy(cy, ch)), spacing)],
      [KIND.move, phases(moveFeatures(corpus.moves, ch.weight), groups.moves, corpus.moves.map((m) => moveEnergy(m, ch.weight)), spacing)],
    ]);
  },
});

defineMethod('order', {
  name: 'energy', describe: 'The atoms that move the body most first',
  make: () => ({ corpus }) => {
    const ch = channelsOf(corpus.skeleton), byEnergy = (energy) => [...energy.keys()].sort((a, b) => energy[b] - energy[a]);
    return merge([[KIND.cycle, [[], [], byEnergy(corpus.cycles.map((cy) => cycleEnergy(cy, ch)))]], [KIND.move, [[], [], byEnergy(corpus.moves.map((m) => moveEnergy(m, ch.weight)))]]]);
  },
});
