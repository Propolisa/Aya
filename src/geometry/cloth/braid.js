// A braid's mesh along a chain of points: three strands woven about the chain (each a tube following a figure eight
// about it, a third of a turn apart), tapering to a tie and a short tuft past it. Plain loops, no engine: its topology
// once (braidMesh), its positions and normals each frame from the chain as solved (braidPositions).
const SIDES = 10, PER_SEGMENT = 12, TIE = 0.1, TUFT = 0.12, TAPER = 0.55;

// the rings of a braid of `points` chain points: each strand's along the chain, then the tie's and the tuft's
export const ringsOf = (points) => (points - 1) * PER_SEGMENT + 1;

// its indices and UVs: 3 strand tubes, then a tie tube and a tuft cone, SIDES a ring
export function braidMesh(points) {
  const rings = ringsOf(points), tubes = [rings, rings, rings, 3, 3], indices = [], uvs = [];
  let base = 0;
  for (const count of tubes) {
    for (let r = 0; r < count; r++) for (let s = 0; s <= SIDES; s++) uvs.push(s / SIDES, r / (count - 1));
    for (let r = 0; r + 1 < count; r++) for (let s = 0; s < SIDES; s++) {
      const a = base + r * (SIDES + 1) + s, b = a + SIDES + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    base += count * (SIDES + 1);
  }
  return { indices: Int32Array.from(indices), uvs: Float32Array.from(uvs), vertices: base };
}

// a point on the chain at t (0 to points - 1), Catmull-Rom through its points (xyz flat)
function along(chain, t, out) {
  const n = chain.length / 3, i = Math.min(n - 2, Math.floor(t)), u = t - i;
  const k = (j) => 3 * Math.min(n - 1, Math.max(0, j)), p0 = k(i - 1), p1 = k(i), p2 = k(i + 1), p3 = k(i + 2), u2 = u * u, u3 = u2 * u;
  for (let e = 0; e < 3; e++) out[e] = 0.5 * (2 * chain[p1 + e] + (chain[p2 + e] - chain[p0 + e]) * u + (2 * chain[p0 + e] - 5 * chain[p1 + e] + 4 * chain[p2 + e] - chain[p3 + e]) * u2 + (3 * chain[p1 + e] - chain[p0 + e] - 3 * chain[p2 + e] + chain[p3 + e]) * u3);
}
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// The braid's positions and normals (into out arrays, as braidMesh lays them) from its chain now (world, xyz flat),
// `side` the way across it at its root (the head's across), its thickness (m, the whole braid's width at the root)
// and how many crossings a metre (weave)
export function braidPositions(chain, side, thickness, weave, positions, normals) {
  const points = chain.length / 3, rings = ringsOf(points), centres = [], tangents = [], across = [], ups = [];
  const p = [0, 0, 0], q = [0, 0, 0];
  let length = 0;
  for (let r = 0; r < rings; r++) {
    const t = (r / (rings - 1)) * (points - 1);
    along(chain, t, p); along(chain, Math.min(points - 1, t + 0.05), q);
    if (r > 0) length += Math.hypot(p[0] - centres[r - 1][0], p[1] - centres[r - 1][1], p[2] - centres[r - 1][2]);
    const tangent = r === rings - 1 ? [...tangents[r - 1]] : unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
    // (the frame carried along the chain without twist: its across kept square to each tangent)
    const before = r ? across[r - 1] : side, d = before[0] * tangent[0] + before[1] * tangent[1] + before[2] * tangent[2];
    const x = unit([before[0] - tangent[0] * d, before[1] - tangent[1] * d, before[2] - tangent[2] * d]);
    centres.push([p[0], p[1], p[2]]); tangents.push(tangent); across.push(x); ups.push(cross(tangent, x));
    centres[r].push(length);
  }
  const total = length || 1, half = thickness / 2;
  let v = 0;
  const ring = (c, x, y, radius) => {
    for (let s = 0; s <= SIDES; s++) {
      const a = (2 * Math.PI * s) / SIDES, ca = Math.cos(a), sa = Math.sin(a);
      for (let e = 0; e < 3; e++) { normals[3 * v + e] = x[e] * ca + y[e] * sa; positions[3 * v + e] = c[e] + normals[3 * v + e] * radius; }
      v++;
    }
  };
  for (let k = 0; k < 3; k++) {
    for (let r = 0; r < rings; r++) {
      const s = centres[r][3] / total, taper = 1 - (1 - TAPER) * s, phase = 2 * Math.PI * (centres[r][3] * weave + k / 3), reach = half * 0.5 * taper;
      const ox = Math.sin(phase) * reach, oy = Math.sin(2 * phase) * reach * 0.6, c = [0, 1, 2].map((e) => centres[r][e] + across[r][e] * ox + ups[r][e] * oy);
      // (each strand swells where it crosses over and thins where it passes under, so the plaits read)
      ring(c, across[r], ups[r], half * taper * (0.46 + 0.16 * Math.abs(Math.cos(phase))));
    }
  }
  // (the tie round the braid's end, and the tuft past it)
  const end = centres[rings - 1], t = tangents[rings - 1], x = across[rings - 1], y = ups[rings - 1], tip = half * TAPER;
  const at = (back) => [0, 1, 2].map((e) => end[e] - t[e] * back);
  ring(at(TIE * thickness * 4), x, y, tip * 1.05); ring(at(TIE * thickness * 2), x, y, tip * 1.15); ring(at(0), x, y, tip * 1.05);
  ring(at(0), x, y, tip * 0.95); ring(at(-TUFT * thickness * 4), x, y, tip * 1.25); ring(at(-TUFT * thickness * 8), x, y, tip * 0.15);
  return { positions, normals };
}
