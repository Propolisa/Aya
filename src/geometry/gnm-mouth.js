// What is in a mouth, as one: no picture of a face tells where its teeth and tongue are, and GNM's guess of each apart sets arches too narrow and too far back behind full lips, and its
// jaws apart. So a head has the mean head's mouth, as wide as its own lips are and lying behind them as that does (GNM Head, Google LLC, Apache 2.0).
const SIZES = [0.92, 1.15], JOINS = [0.002, 0.012];
const widthOf = (A, motion, ring) => { const xs = ring.map((v) => A[3 * motion.of[v]]); return Math.max(...xs) - Math.min(...xs); };
/** how large the mouth of a head's points `P` is beside the mean head's, which its teeth are too */
export const mouthSize = (P, mean, motion, ring) => Math.max(SIZES[0], Math.min(SIZES[1], widthOf(P, motion, ring) / widthOf(mean, motion, ring)));
/** a head's points `P` (GNM's own) with the insides of its mouth seated behind its lips; `mean` the mean head's, `ring` the vertices round its lips' opening, of `motion` (gnm-motion.js) */
export function seated(P, mean, motion, ring) {
  const told = (A) => { const at = ring.map((v) => [0, 1, 2].map((e) => A[3 * motion.of[v] + e])), xs = at.map((p) => p[0]), n = ring.length / 2; return { at, from: [(Math.max(...xs) + Math.min(...xs)) / 2, (at[n / 2][1] + at[n + n / 2][1]) / 2, Math.max(...at.map((p) => p[2]))] }; };
  const own = told(P), usual = told(mean), size = mouthSize(P, mean, motion, ring), Q = P.slice(), { lining } = motion.groups;
  for (const [from, to] of Object.values(motion.groups)) for (let v = from; v < to; v++) {
    const i = 3 * motion.of[v], p = [0, 1, 2].map((e) => mean[i + e]); let much = 1; if (v >= lining[0] && v < lining[1]) { const near = Math.min(...usual.at.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))), u = Math.max(0, Math.min(1, (near - JOINS[0]) / (JOINS[1] - JOINS[0]))); much = u * u * (3 - 2 * u); } // (its lining begins at the lips themselves)
    for (let e = 0; e < 3; e++) Q[i + e] += much * (own.from[e] + size * (p[e] - usual.from[e]) - Q[i + e]);
  } return Q;
}
