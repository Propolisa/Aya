// How hard muscles work: the moment a joint must bear (forces.js) shared over those that pull its way, each by its strength and how far from the joint it pulls, at the
// least sum of squared efforts; and an effort that follows as a muscle does, for one never jumps.

// (s for an effort to rise and to fall: OpenSim's own muscles')
const RISE = 0.01, FALL = 0.04;
/** each muscle's effort, 0 to 1, to bear `moment`, N m the way the muscles' arms are told: `muscles` [{ arm: m from the joint, strength: N at full effort as it now stands }], `against` how much of that effort its
 * opposites answer with; and how much of the moment is `left` that they have no strength for */
export function shared(moment, muscles, against = 0) {
  const most = muscles.map(({ arm, strength }) => arm * strength * Math.sign(moment)), effort = muscles.map(() => 0), free = new Set(most.flatMap((p, i) => (p > 0 ? [i] : []))); let left = Math.abs(moment);
  while (free.size && left > 1e-9) {
    const k = left / [...free].reduce((s, i) => s + most[i] ** 2, 0), full = [...free].filter((i) => k * most[i] >= 1);
    if (!full.length) { for (const i of free) effort[i] = k * most[i]; left = 0; break; } for (const i of full) { effort[i] = 1; left -= most[i]; free.delete(i); }
  }
  if (against) { const pulls = most.flatMap((p, i) => (p > 0 ? [i] : [])), mean = pulls.reduce((s, i) => s + effort[i], 0) / (pulls.length || 1); most.forEach((p, i) => { if (p < 0) effort[i] = against * mean; }); }
  return { effort, left: Math.max(0, left) };
}
/** an effort `dt` s on from `was`, on its way to what is `asked` */
export const followed = (was, asked, dt) => was + (asked - was) * (1 - Math.exp(-dt / (asked > was ? RISE : FALL)));
// (how fast a fibre can shorten, its own lengths a second; Hill's bend; and how much harder than still one resists being drawn out: OpenSim's own muscles')
const FASTEST = 10, BEND = 0.25, DRAWN = 1.4;
/** how much of its strength a muscle has as its fibres, `fibre` m long, shorten by `speed` m/s (drawn out: under 0): less the faster, and more when drawn out */
export function ofStrength(speed, fibre) { const v = speed / (FASTEST * fibre); return v >= 0 ? Math.max(0, (1 - v) / (1 + v / BEND)) : DRAWN - (DRAWN - 1) / (1 - (v * (1 + 1 / BEND)) / (DRAWN - 1)); }
