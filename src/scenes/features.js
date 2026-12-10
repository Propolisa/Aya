// Terrain features: the pieces a level's ground is summed from, each a pure function of (x, z) giving metres up (or
// down), so a level reads as a list of named places. Water is the other half: a body of water is its surface level
// and the region it fills; the ground under it is carved by a basin or a channel.
const smooth = (t) => { const s = Math.max(0, Math.min(1, t)); return s * s * (3 - 2 * s); };
export const smoothstep = (a, b, v) => smooth((v - a) / (b - a));

// a round hill (or a hollow, with h below 0) of height h whose sides fall over radius r
export const hill = (cx, cz, h, r) => (x, z) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));
// a plateau h m up over the rectangle x0..x1, z0..z1, its sides falling over `edge` m: a short edge is a cliff, a long
// one a slope
export const plateau = ([x0, x1], [z0, z1], h, edge) => (x, z) => h * smoothstep(x0 - edge, x0, x) * (1 - smoothstep(x1, x1 + edge, x)) * smoothstep(z0 - edge, z0, z) * (1 - smoothstep(z1, z1 + edge, z));
// the distance from (x, z) to the polyline `points` ([[x, z], ...]) and how far along it that nearest point is (0..1)
export function alongLine(points, x, z) {
  let best = Infinity, at = 0, run = 0; const total = points.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best) { best = d; at = (run + t * Math.sqrt(l2)) / total; } run += Math.sqrt(l2);
  }
  return { distance: best, along: at };
}
// a channel `depth` m deep along `points`, flat-bottomed `width` m across, its banks rising over `bank` m (a river's bed)
export const channel = (points, depth, width, bank) => (x, z) => -depth * (1 - smoothstep(width / 2, width / 2 + bank, alongLine(points, x, z).distance));
// a bowl `depth` m deep, flat over radius r, its sides rising over `bank` m (a lake's bed)
export const basin = (cx, cz, depth, r, bank) => (x, z) => -depth * (1 - smoothstep(r, r + bank, Math.hypot(x - cx, z - cz)));
// natural roughness: smooth value noise of `size` m features, `h` m high, the same for a seed on every load
export function roughness(h, size, seed = 1) {
  const hash = (i, j) => { let t = Math.imul(i * 374761393 + j * 668265263 + seed * 1442695041, 1274126177); t ^= t >>> 13; t = Math.imul(t, 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
  return (x, z) => {
    const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v), fu = smooth(u - i), fv = smooth(v - j);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return h * (a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv - 0.5);
  };
}
// a feature only outside a rectangle (the town's own ground stays as it is), fading in over `fade` m
export const outside = ([x0, x1], [z0, z1], fade, f) => (x, z) => f(x, z) * smoothstep(0, fade, Math.max(x0 - x, x - x1, z0 - z, z - z1));
// the sum of features
export const sum = (...fs) => (x, z) => fs.reduce((a, f) => a + f(x, z), 0);

// water: a lake's surface over a circle, or a river's along a polyline falling from one level to another
export const lake = (name, cx, cz, r, level) => ({ name, level: () => level, contains: (x, z) => Math.hypot(x - cx, z - cz) <= r });
export const river = (name, points, width, from, to) => ({ name, level: (x, z) => { const { along } = alongLine(points, x, z); return from + (to - from) * along; }, contains: (x, z) => alongLine(points, x, z).distance <= width / 2 });
