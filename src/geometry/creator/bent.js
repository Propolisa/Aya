// The bend of a finished head (stance.js bendOf) off the card, for what goes with its skull and is no skin: its hair.
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** `places` (three numbers each) taken along by a bend { count, told }, and the `ways` something runs there turned with it, both new; `like` how many places on end are the same one (a strip's two sides) */
export function bentPlaces({ count, told }, places, ways = null, like = 1) {
  const last = 4 + 8 * count, row = (k) => told.subarray(last + 4 * k, last + 4 * k + 3), [even, ex, ey, ez, up] = [0, 1, 2, 3, 4].map(row), out = Float64Array.from(places), turned = ways && Float32Array.from(ways), go = [0, 0, 0], x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0];
  for (let o = 0; o < places.length; o += 3 * like) {
    const p = places[o], q = places[o + 1], r = places[o + 2], a = p - told[0], b = q - told[1], c = r - told[2], much = 1 - smooth(0.9, 1.2, -(a * up[0] + b * up[1] + c * up[2]) / told[3]); if (!much) continue;
    for (let e = 0; e < 3; e++) { go[e] = even[e] + a * ex[e] + b * ey[e] + c * ez[e]; x[e] = ex[e]; y[e] = ey[e]; z[e] = ez[e]; }
    for (let k = 4; k < last; k += 8) { const d0 = p - told[k], d1 = q - told[k + 1], d2 = r - told[k + 2], l = Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2), s = 1 / Math.max(l, 1e-6); for (let e = 0; e < 3; e++) { const pull = told[k + 4 + e]; go[e] += l * pull; x[e] += d0 * s * pull; y[e] += d1 * s * pull; z[e] += d2 * s * pull; } }
    for (let k = o; k < o + 3 * like; k += 3) for (let e = 0; e < 3; e++) out[k + e] += much * go[e];
    if (!ways) continue; const w = [0, 1, 2].map((e) => ways[o + e] + much * (ways[o] * x[e] + ways[o + 1] * y[e] + ways[o + 2] * z[e])), l = Math.hypot(...w) || 1; for (let k = o; k < o + 3 * like; k += 3) for (let e = 0; e < 3; e++) turned[k + e] = w[e] / l;
  }
  return { places: out, ways: turned };
}
