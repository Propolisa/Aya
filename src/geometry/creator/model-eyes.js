// The colours of a model's eyes, read off its own picture: its white in the open and at the rim, its iris about the pupil and at its edge, and its pupil.
const at = (list, i, n) => Array.from({ length: n }, (_, k) => list[n * i + k]), sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const linear = (v) => ((v /= 255) < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), median = (l) => l.sort((a, b) => a - b)[l.length >> 1];
/** the parts of a mesh, each its triangles: those that share places are one */
export function piecesOf(positions, indices) {
  const names = new Map(), one = Array.from({ length: positions.length / 3 }, (_, i) => { const k = at(positions, i, 3).map((v) => Math.round(v * 1e5)).join(); return names.get(k) ?? names.set(k, names.size).get(k); }), up = Array.from({ length: names.size }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < indices.length; t += 3) { const a = top(one[indices[t]]); up[top(one[indices[t + 1]])] = a; up[top(one[indices[t + 2]])] = a; }
  const pieces = new Map(); for (let t = 0; t < indices.length; t += 3) { const k = top(one[indices[t]]); (pieces.get(k) ?? pieces.set(k, []).get(k)).push(t); } return [...pieces.values()];
}
/** the ball places lie on: { at, r, off (how far from it they are, on average) } */
export function ballThrough(places) {
  const mid = [0, 1, 2].map((k) => places.reduce((s, p) => s + p[k], 0) / places.length), A = Array.from({ length: 4 }, () => new Float64Array(5));
  for (const p of places) { const d = sub(p, mid), row = [2 * d[0], 2 * d[1], 2 * d[2], 1], y = dot(d, d); for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += row[i] * row[j]; A[i][4] += row[i] * y; } }
  for (let i = 0; i < 4; i++) { let best = i; for (let j = i + 1; j < 4; j++) if (Math.abs(A[j][i]) > Math.abs(A[best][i])) best = j; [A[i], A[best]] = [A[best], A[i]]; if (!A[i][i]) return null; for (let j = 0; j < 4; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k < 5; k++) A[j][k] -= f * A[i][k]; } }
  const c = A.map((r, i) => r[4] / r[i]), r = Math.sqrt(Math.max(0, c[3] + c[0] ** 2 + c[1] ** 2 + c[2] ** 2)); return { at: mid.map((v, k) => v + c[k]), r, off: places.reduce((s, p) => s + Math.abs(Math.hypot(...sub(sub(p, mid), c.slice(0, 3))) - r), 0) / places.length };
}
// (a piece of a mesh that is one of these eyes' balls: that ball, or null)
function eyeball({ positions, indices }, piece, eyes) { const places = piece.map((t) => at(positions, indices[t], 3)); if (places.length < 40) return null; const ball = ballThrough(places); return ball && ball.r >= 0.009 && ball.r <= 0.017 && ball.off <= 0.0012 && eyes.some((e) => Math.hypot(...sub(ball.at, e)) < 0.012) ? ball : null; }
/** a mesh's triangles without the balls of its `eyes` (places, metres), which no skin lies on */
export function withoutEyes(mesh, eyes) { const balls = new Set(piecesOf(mesh.positions, mesh.indices).filter((p) => eyeball(mesh, p, eyes)).flat()); return balls.size ? Uint32Array.from(mesh.indices.filter((_, i) => !balls.has(i - (i % 3)))) : mesh.indices; }
// (degrees off the iris' own middle where each colour is asked for: eyes look a little aside)
const RINGS = { pupil: [0, 6], irisIn: [8, 13], irisOut: [14, 21], white: [26, 31], rim: [47, 58] };
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, apart = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI, DARK = 0.09, IRIS = 27;
// (where an iris looks: the middle of what is dark about it)
function gazeOf(seen, ahead) {
  let way = unit(ahead); for (let i = 0; i < 12; i++) { const dark = seen.filter((s) => dot(s.colour, [0.2126, 0.7152, 0.0722]) < DARK && apart(s.way, way) < IRIS); if (dark.length < 30) return null; way = unit([0, 1, 2].map((k) => dark.reduce((t, s) => t + s.way[k], 0))); }
  return way;
}
// (an iris is patches of two colours, not their mean: the warmer half about the pupil, the cooler half toward its edge)
const usual = (ring, l) => { const cool = (c) => c[2] / Math.max(c[0], 1e-4), way = { irisIn: -1, irisOut: 1 }[ring], some = way ? [...l].sort((a, b) => way * (cool(b) - cool(a))).slice(0, l.length >> 1) : l; return [0, 1, 2].map((e) => median(some.map((c) => c[e]))); };
/** its eyes' colours, linear, or null where a mesh has no balls near `eyes` (places, metres): { pupil, irisIn, irisOut, white, rim }; `picture` { data (rgba), width, height }, `ahead` where it looks */
export function eyeColoursOf({ positions, uvs, indices }, eyes, picture, ahead = [0, 0, 1]) {
  const told = Object.fromEntries(Object.keys(RINGS).map((k) => [k, []]));
  for (const piece of piecesOf(positions, indices)) {
    const ball = eyeball({ positions, indices }, piece, eyes); if (!ball) continue;
    const seen = []; for (const t of piece) {
      const [a, b, c] = [0, 1, 2].map((k) => indices[t + k]), [A, B, C] = [a, b, c].map((i) => at(positions, i, 3)), [u, v, w] = [a, b, c].map((i) => at(uvs, i, 2)), many = Math.min(60, Math.ceil(Math.hypot(...cross(sub(B, A), sub(C, A))) * 4e6));
      for (let k = 0; k < many; k++) {
        let x = (0.5 + k * 0.7548777) % 1, y = (0.5 + k * 0.5698403) % 1; if (x + y > 1) [x, y] = [1 - x, 1 - y]; const z = 1 - x - y, d = sub([0, 1, 2].map((e) => z * A[e] + x * B[e] + y * C[e]), ball.at);
        const [s, q] = [0, 1].map((e) => { const f = z * u[e] + x * v[e] + y * w[e]; return f - Math.floor(f); }), i = 4 * (Math.min(picture.height - 1, Math.floor(q * picture.height)) * picture.width + Math.min(picture.width - 1, Math.floor(s * picture.width))); seen.push({ way: unit(d), colour: [picture.data[i], picture.data[i + 1], picture.data[i + 2]].map(linear) });
      }
    }
    const gaze = gazeOf(seen, ahead); if (gaze) for (const s of seen) { const off = apart(s.way, gaze), ring = Object.keys(RINGS).find((n) => off >= RINGS[n][0] && off < RINGS[n][1]); if (ring) told[ring].push(s.colour); }
  }
  return Object.values(told).every((l) => l.length > 30) ? Object.fromEntries(Object.entries(told).map(([k, l]) => [k, usual(k, l)])) : null;
}
