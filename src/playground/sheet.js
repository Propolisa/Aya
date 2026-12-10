// The sprite sheet's layout, pure: a grid of equal cells around the frame shown, and where a ghost sits as the view
// blends from the world (0) to the sheet (1). Cells count from the centre cell, x right and y down; quaternions are
// [x, y, z, w] and matrices Babylon's (row vectors, the translation in 12..14).

const oddFloor = (n) => Math.max(1, 2 * Math.floor((n - 1) / 2) + 1);
const oddCeil = (n) => Math.max(1, 2 * Math.ceil((n - 1) / 2) + 1);

// The grid for a view of width x height px in cells of `cell` px, a band of rows per track: one row, wide enough to pan
// half a cell either way, or (wrap) rows read left to right, a row more above and below to pan into. centre: the
// index in its band of the cell that holds each track's frame shown; before and after: the frames either side.
export function sheetGrid({ width, height, cell, wrap, bands = 1 }) {
  const cols = wrap ? oddFloor(width / cell) : oddCeil(width / cell) + 2;
  const rows = !wrap ? 1 : bands > 1 ? Math.max(1, Math.floor(oddFloor(height / cell) / bands)) : oddCeil(height / cell) + 2;
  const centre = Math.floor((rows - 1) / 2) * cols + Math.floor(cols / 2);
  return { cols, rows, wrap, centre, before: centre, after: cols * rows - 1 - centre };
}

// the cell of the frame `offset` frames from the one shown (fractional while panning), in band `band` from the shown
// track's: [x, y] in cells from the centre cell
export function cellOf(offset, band, { cols, rows, wrap, centre }) {
  if (!wrap) return [offset, band];
  const k = centre + offset, row = Math.floor(k / cols);
  return [k - row * cols - Math.floor(cols / 2), row - Math.floor((rows - 1) / 2) + band * rows];
}

// each frame's offset from the frame shown (frames: { s } on one chain): earlier ones before it in time order, later after
export function offsetsFrom(frames, shown) {
  const earlier = frames.filter((f) => f.s < shown).sort((a, b) => b.s - a.s), later = frames.filter((f) => f.s > shown).sort((a, b) => a.s - b.s);
  return new Map([...earlier.map((f, k) => [f, -1 - k]), ...later.map((f, k) => [f, 1 + k])]);
}

export const ease = (s) => (s < 0.5 ? 4 * s * s * s : 1 - (-2 * s + 2) ** 3 / 2);
const lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const rotate = (q, v) => qmul(qmul(q, [...v, 0]), conj(q)).slice(0, 3);
export const yawTurn = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
export function slerp(a, b, t) {
  let d = a.reduce((sum, v, k) => sum + v * b[k], 0);
  const to = d < 0 ? b.map((v) => -v) : b; d = Math.abs(d);
  if (d > 0.9995) { const q = lerp(a, to, t), l = Math.hypot(...q); return q.map((v) => v / l); }
  const w = Math.acos(d), s = Math.sin(w), p = Math.sin((1 - t) * w) / s, r = Math.sin(t * w) / s;
  return a.map((v, k) => v * p + to[k] * r);
}

// the turn of a camera orbiting at (alpha, beta) as Babylon's ArcRotateCamera: its x right, y up and z forward
export function viewTurn(alpha, beta) {
  const f = [-Math.cos(alpha) * Math.sin(beta), -Math.cos(beta), -Math.sin(alpha) * Math.sin(beta)];
  const r = [f[2], 0, -f[0]], l = Math.hypot(...r) || 1, x = r.map((v) => v / l);
  const y = [f[1] * x[2] - f[2] * x[1], f[2] * x[0] - f[0] * x[2], f[0] * x[1] - f[1] * x[0]];
  return fromAxes(x, y, f);
}
function fromAxes([m00, m10, m20], [m01, m11, m21], [m02, m12, m22]) {
  const t = m00 + m11 + m22;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11); return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

// A ghost's turn in the sheet: its heading turned to the shown frame's (align), then seen from the orbit as the sheet
// camera sees it (the sheet's own view turn)
export const sheetTurn = ({ heading, shownHeading, align, sheet, orbit }) => qmul(qmul(sheet, conj(orbit)), yawTurn(align ? shownHeading - heading : 0));

// The ghost's placement at blend e: its pivot moved toward `to` and turned toward `turn` about itself, as a matrix
export function placement(pivot, to, turn, e) {
  const q = slerp([0, 0, 0, 1], turn, e), at = lerp(pivot, to, e), m = new Float32Array(16);
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((axis, i) => m.set(rotate(q, axis), 4 * i));
  const moved = rotate(q, pivot);
  m.set([at[0] - moved[0], at[1] - moved[1], at[2] - moved[2], 1], 12);
  return m;
}
export const transform = (m, [x, y, z]) => [x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14]];
