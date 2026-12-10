// A calibrated camera placed again after it moved, its lens kept, from points of the rig it sees: marker sheets'
// corners and the person's joints the other cameras place. Nothing is assumed of the move: each sheet places it
// directly (its homography), the joints place it by the direct linear transform over the samples that fit best (least
// median), and the turn the room slid by is one more start. Each start is fitted to every point by Gauss-Newton, a miss
// past ROBUST counting less, and the fit that misses least kept, with how surely it is known.
import { add, sub, scale } from './solve.js';
import { rotation, mulm, mulv, projected, fromCentre, straightened } from './triangulate.js';
import { sheetIn, bestTurn, MODEL, apply } from './sheets.js';

// (picture heights a miss counts fully within; a fit's rounds; the step slopes are measured over; samples tried, and
// the pairs each is judged on)
const ROBUST = 0.02, ROUNDS = 12, STEP = 1e-5, SAMPLES = 60, SCORED = 50;

// the camera turned about its centre by `Q` (in its own axes)
const turned = (cam, Q) => ({ ...cam, R: mulm(Q, cam.R), t: mulv(Q, cam.t) });
// the camera turned so what it saw slides back by `shift` ([x, y] picture fractions the room slid in its picture)
export const turnedBy = (cam, [sx, sy]) => turned(cam, rotation([-sy / cam.f, sx * cam.aspect / cam.f, 0]));

// each pair's miss ([dx, dy] picture heights) with the camera at `cam`; null for a point behind it
const missesOf = (cam, pairs) => pairs.map(({ X, at }) => { const p = projected(cam, X), o = fromCentre(cam, at); return p && [p[0] - o[0], p[1] - o[1]]; });
// the camera moved by six small numbers: a turn about its axes, then a shift along them
const moved = (cam, d) => { const c = turned(cam, rotation(d.slice(0, 3))); return { ...c, t: add(c.t, d.slice(3)) }; };
const weightOf = (m) => { const r = Math.hypot(...m); return r <= ROBUST ? 1 : ROBUST / r; };
const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];
const missOf = (cam, pairs) => median(missesOf(cam, pairs).map((m) => (m ? Math.hypot(...m) : Infinity)));
// each point's picture slopes (2 rows of 6) at `cam`; null for one behind it
const slopesOf = (cam, points) => {
  const base = points.map((X) => projected(cam, X)), J = [0, 1, 2, 3, 4, 5].map((k) => { const d = [0, 0, 0, 0, 0, 0]; d[k] = STEP; const c = moved(cam, d); return points.map((X) => projected(c, X)); });
  return base.map((p, i) => (p && J.every((j) => j[i]) ? [0, 1].map((c) => J.map((j) => (j[i][c] - p[c]) / STEP)) : null));
};

// The camera fitted to `pairs` ({ X: a point in the rig, at: where it shows, picture fractions }) from `cam`: { cam,
// miss: its misses' median (picture heights), spread: how far, at most, the points of `volume` (the space the person
// moves in; the pairs' own by default) may show from where it puts them, the fit's uncertainty (picture heights) };
// null with too few pairs in front of it
export function relocated(cam, pairs, volume = pairs.map((p) => p.X)) {
  if (pairs.length < 6) return null;
  let now = cam, A = null;
  for (let round = 0; round < ROUNDS; round++) {
    const misses = missesOf(now, pairs), slopes = slopesOf(now, pairs.map((p) => p.X));
    A = Array.from({ length: 6 }, () => new Array(6).fill(0)); const b = new Array(6).fill(0);
    let used = 0;
    misses.forEach((m, i) => {
      if (!m || !slopes[i]) return;
      used++; const w = weightOf(m);
      for (const c of [0, 1]) { const g = slopes[i][c]; for (let r = 0; r < 6; r++) { b[r] -= w * g[r] * m[c]; for (let s = 0; s < 6; s++) A[r][s] += w * g[r] * g[s]; } }
    });
    if (used < 6) return null;
    const d = solve6(A, b); if (!d) break;
    now = moved(now, d);
    if (Math.hypot(...d) < 1e-7) break;
  }
  const miss = missOf(now, pairs);
  return { cam: now, miss, spread: spreadOf(now, A, miss, volume) };
}
// (the fit's uncertainty: its misses' spread through the inverse of its normal matrix, as the pictures of the points
// of `volume` it moves, their largest standard deviation)
function spreadOf(cam, A, miss, volume) {
  const sigma = 1.4826 * miss, inverse = [0, 1, 2, 3, 4, 5].map((k) => solve6(A, [0, 1, 2, 3, 4, 5].map((i) => +(i === k))));
  if (inverse.some((row) => !row)) return Infinity;
  const spreads = slopesOf(cam, volume).flatMap((g) => (g ? g.map((row) => Math.sqrt(Math.max(0, row.reduce((s, a, r) => s + a * row.reduce((q, b, c) => q + inverse[r][c] * b, 0), 0)))) : []));
  return sigma * Math.max(0, ...spreads);
}

// The camera placed afresh from what it sees, its lens from `cam`: each known sheet it sees (`sheets`, each { corners
// in the rig, at: its corners in the picture }), the joint `pairs`, and the `starts` given (the camera turned back by
// the room's slide); the best fit of them all to every point, as relocated gives it, or null
export function placedAfresh(cam, { sheets = [], pairs = [], starts = [], volume }) {
  const all = [...sheets.flatMap((s) => s.corners.map((X, c) => ({ X, at: s.at[c] }))), ...pairs];
  if (all.length < 6) return null;
  const tries = [...starts, ...sheets.flatMap((s) => fromSheet(cam, s)), ...(pairs.length >= 6 ? [fromPairs(cam, pairs)] : [])].filter(Boolean);
  const fits = tries.map((start) => relocated(start, all, volume ?? all.map((p) => p.X))).filter(Boolean);
  return fits.sort((a, b) => a.miss - b.miss)[0] ?? null;
}
// the camera from a sheet it sees: the sheet's place in the camera (either way it may lie) carried onto its corners in the rig
function fromSheet(cam, { corners, at }) {
  const seen = sheetIn(cam, at); if (!seen) return [];
  return [seen, seen.other].filter(Boolean).map(({ place }) => ({ ...cam, ...rigidFit(corners, MODEL.map((X) => apply(place, X))) }));
}
// the turn and shift taking points `a` onto `b` best (their centres matched, then the best turn)
function rigidFit(a, b) {
  const ca = scale(a.reduce(add), 1 / a.length), cb = scale(b.reduce(add), 1 / b.length);
  const R = bestTurn(a.map((p, i) => [sub(p, ca), sub(b[i], cb), 1]));
  return R && { R, t: sub(cb, mulv(R, ca)) };
}
// the camera from joint pairs by the direct linear transform, over samples of 6 the one whose fit misses least by median
function fromPairs(cam, pairs) {
  let best = null, seed = 1;
  const pick = () => { seed = (seed * 16807) % 2147483647; return pairs[seed % pairs.length]; };
  // (each sample judged on an even spread of SCORED pairs)
  const judged = pairs.filter((_, i) => i % Math.ceil(pairs.length / SCORED) === 0);
  for (let k = 0; k < SAMPLES; k++) {
    const sample = Array.from({ length: 6 }, pick), c = dlt(cam, sample);
    if (!c) continue;
    const miss = missOf(c, judged); if (!best || miss < best.miss) best = { cam: c, miss };
  }
  return best?.cam ?? null;
}
// [R | t] through 6 or more points, their centre at the origin so its depth fixes the scale, then the nearest turn
function dlt(cam, pairs) {
  const centre = scale(pairs.map((p) => p.X).reduce(add), 1 / pairs.length), A = [], b = [];
  for (const { X, at } of pairs) {
    const [x, y, z] = sub(X, centre), [u, v] = straightened(cam, at);
    A.push([x, y, z, 1, 0, 0, 0, 0, -u * x, -u * y, -u * z]); b.push(u);
    A.push([0, 0, 0, 0, x, y, z, 1, -v * x, -v * y, -v * z]); b.push(v);
  }
  const AtA = A[0].map((_, r) => A[0].map((_, c) => A.reduce((s, row) => s + row[r] * row[c], 0))), Atb = A[0].map((_, r) => A.reduce((s, row, i) => s + row[r] * b[i], 0));
  const p = solveN(AtA, Atb); if (!p) return null;
  const rows = [p.slice(0, 3), p.slice(4, 7), p.slice(8, 11)], k = 3 / rows.reduce((s, r) => s + Math.hypot(...r), 0);
  const R = bestTurn([0, 1, 2].map((c) => [[0, 1, 2].map((i) => +(i === c)), rows.map((r) => r[c] * k), 1]));
  if (!R) return null;
  const t = [p[3] * k, p[7] * k, k];
  return { ...cam, R, t: sub(t, mulv(R, centre)) };
}

// The camera fitted, from `cam`, to the person's joints as one other camera sees them too (`twos`, each { other: its
// view { cam, at }, at: where this camera sees the joint }) by their epipolar misses (Sampson's), which tell its turn and
// the way to the other camera but not how far it is: that distance is kept as `cam` has it. { cam, miss: the misses'
// median, picture heights }, or null with too few
export function pairedFit(cam, twos) {
  if (twos.length < 8) return null;
  const other = twos[0].other.cam, away = Math.hypot(...sub(centreOf(cam), centreOf(other)));
  const missesOf2 = (c) => twos.map(({ other: o, at }) => sampson(o.cam, o.at, c, at) * c.f);
  let now = cam;
  for (let round = 0; round < ROUNDS; round++) {
    const r = missesOf2(now), J = [0, 1, 2, 3, 4, 5].map((k) => { const d = [0, 0, 0, 0, 0, 0]; d[k] = STEP; return missesOf2(moved(now, d)); });
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = new Array(6).fill(0);
    r.forEach((m, i) => { const w = weightOf([m]), g = J.map((j) => (j[i] - m) / STEP); for (let p = 0; p < 6; p++) { b[p] -= w * g[p] * m; for (let q = 0; q < 6; q++) A[p][q] += w * g[p] * g[q]; } });
    const d = solve6(A, b); if (!d) break;
    now = atDistance(moved(now, d), other, away);
    if (Math.hypot(...d) < 1e-7) break;
  }
  return { cam: now, miss: median(missesOf2(now).map(Math.abs)) };
}
const centreOf = (c) => scale(c.R.map((_, i) => c.R[0][i] * c.t[0] + c.R[1][i] * c.t[1] + c.R[2][i] * c.t[2]), -1);
// the camera slid along the way to `other` so its centre lies `away` from it
const atDistance = (cam, other, away) => { const o = centreOf(other), C = add(o, scale(sub(centreOf(cam), o), away / Math.hypot(...sub(centreOf(cam), o)))); return { ...cam, t: scale(mulv(cam.R, C), -1) }; };
// how far a point `atA` in camera A and `atB` in camera B miss lying on one ray pair (Sampson's first-order distance, in
// straightened picture units)
export function sampson(A, atA, B, atB) {
  const x = [...straightened(A, atA), 1], y = [...straightened(B, atB), 1];
  const Rr = mulm(B.R, [0, 1, 2].map((i) => A.R.map((row) => row[i]))), tr = sub(B.t, mulv(Rr, A.t));
  const E = mulm([[0, -tr[2], tr[1]], [tr[2], 0, -tr[0]], [-tr[1], tr[0], 0]], Rr), n = Math.hypot(...tr) || 1;
  const Ex = mulv(E, x), Ety = [0, 1, 2].map((i) => E[0][i] * y[0] + E[1][i] * y[1] + E[2][i] * y[2]), e = y[0] * Ex[0] + y[1] * Ex[1] + y[2] * Ex[2];
  return e / n / (Math.hypot(Ex[0], Ex[1], Ety[0], Ety[1]) / n || 1);
}

// a 6 by 6 system solved, damped a little so a direction the pairs leave open stays put
const solve6 = (A, b) => solveN(A.map((row, r) => row.map((v, c) => v + (r === c ? 1e-9 + 1e-6 * A[r][r] : 0))), b);
// a square system by Gaussian elimination with pivoting
function solveN(A, b) {
  const n = b.length, M = A.map((row, r) => [...row, b[r]]);
  for (let c = 0; c < n; c++) {
    const p = M.slice(c).reduce((best, row, k) => (Math.abs(row[c]) > Math.abs(M[best][c]) ? c + k : best), c);
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, r) => row[n] / row[r]);
}
