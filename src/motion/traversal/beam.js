// Beams: a narrow top under the body with a drop on both sides, walked along as the
// walks one, the body drawn onto its line while its rule holds; the rule's layers play the balance walk.
import { defineSituation, within } from '../situations.js';

// (m: SAMPLE the precision across, COARSE between the first samples, BEYOND past the widest top a drop is looked for, LONG the least a top runs on along
// its line; TURNS: ways across tried; ALONG: the least cosine of the asked way to the line that walks along it)
const SAMPLE = 0.02, COARSE = 0.1, BEYOND = 0.15, LONG = 1, TURNS = 12, ALONG = 0.7;

// how far the top runs from `p` along (ux, uz) before the ground falls by `fall`, up to `most` m: sampled COARSE apart,
// the first fall then halved to SAMPLE
function extent(ground, p, ux, uz, top, fall, most) {
  const falls = (d) => ground(p[0] + ux * d, p[2] + uz * d) < top - fall;
  for (let d = COARSE; d < most + COARSE; d += COARSE) {
    const far = Math.min(d, most); if (!falls(far)) continue;
    let lo = far - COARSE, hi = far; while (hi - lo > SAMPLE) { const mid = (lo + hi) / 2; if (mid > 0 && falls(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  return Infinity;
}

defineSituation({
  kind: 'beam', label: 'Beam',
  describe: "A narrow top under the body, as wide as the width range, the ground falling by the height range's least on both sides, walked along: the body drawn onto its line",
  find(s, r) {
    const ground = s.world?.ground, p = s.at; if (!ground || s.move) return null;
    const top = ground(p[0], p[2]), most = r.width[1] + BEYOND;
    let best = null;
    for (let k = 0; k < TURNS; k++) {
      const a = Math.PI * k / TURNS, ux = Math.cos(a), uz = Math.sin(a), out = extent(ground, p, ux, uz, top, r.height[0], most); if (out === Infinity) continue; // (no fall one way: no beam across this way)
      const back = extent(ground, p, -ux, -uz, top, r.height[0], most);
      if (out + back < (best?.width ?? Infinity)) best = { width: out + back, ux, uz, shift: (out - back) / 2 };
    }
    if (!best || !within(best.width, r.width)) return null;
    const along = [-best.uz, best.ux], length = [1, -1].reduce((l, w) => l + Math.min(LONG, extent(ground, p, along[0] * w, along[1] * w, top, r.height[0], LONG)), 0);
    const way = s.heading + (s.turn ?? 0), cos = Math.sin(way) * along[0] + Math.cos(way) * along[1];
    if (length < LONG || (s.askedSpeed > 0.3 && Math.abs(cos) < ALONG)) return null;
    return { width: best.width, height: top, at: [p[0] + best.ux * best.shift, p[2] + best.uz * best.shift], along: cos < 0 ? along.map((v) => -v) : along };
  },
  cost: () => 0,
  guide: (beam) => ({ at: beam.at, along: beam.along }),
});
