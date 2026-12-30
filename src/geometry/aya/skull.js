// (a lip is a thin wall, on a grid hardly inside: this near, m, is on it)
const THIN = 4e-4;
// (a mouth's hollow lies ahead of its middle, and an ear's behind it is none: ways this far to the front)
const AHEAD = 0.6;
/** how far from the middle of a head its own skin is, that way: found from within, or a way down past the neck ends on a shoulder; and where a face may have `hollows` behind a lip, m deep, by looking back from so far before it */
export function skinFrom({ at, middle, ahead, hollows = 0 }, way) {
  const off = (far) => at(middle.map((v, e) => v + far * way[e]))[0]; let first = 0; for (let s = 0; s < 40; s++) { const d = off(first); if (Math.abs(d) < 2e-5) break; first -= 0.9 * d; }
  let far = first + hollows; if (!hollows || way.reduce((s, v, e) => s + v * ahead[e], 0) < AHEAD || off(far) < 0) return first; for (let s = 0; s < 60 && far > first; s++) { const d = off(far); if (d < THIN) return far; far -= 0.9 * d; } return first;
}
