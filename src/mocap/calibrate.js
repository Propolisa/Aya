// A rig calibrated from the person: the cameras watch someone walk, stop and turn, and their places, lenses and clocks
// are solved from the points they see at once. A bundle adjustment, the points and the cameras fitted in turn, starting
// from each camera's turn from the main one (the Pose Landmarker's 3D bodies, as each camera has them) and the hips'
// distance from it; the scale from the person's limb lengths, the floor from their ankles where they stood still.
import { sub, add, scale, dot, cross, mid, unit } from './solve.js';
import { triangulate, refined, seesJoint, projected, fromCentre, missOf, rotation, mulv, mulm, solve3, around, pointIn, FACE, OUTLIER } from './triangulate.js';
import { bestTurn, sheetsSeen, focalsFrom, seeded, tiedOf, sheetMisses, cornerMissesBy, bentOf, CORNER, groundOf } from './sheets.js';

// the body points it reads, and how much less one counts that marks no sharp place on the person (a hip or a shoulder
// lies somewhere inside it)
const JOINTS = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const VAGUE = { 11: 0.4, 12: 0.4, 23: 0.4, 24: 0.4, 13: 0.7, 14: 0.7, 25: 0.7, 26: 0.7 };
// face mesh points read where two cameras see the face: nose tip, between the brows, the eyes' and the mouth's corners, chin
const MESH = [1, 9, 33, 133, 263, 362, 61, 291, 152].map((i) => FACE + i);
const POINTS = [...JOINTS, ...MESH];
const LIMBS = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [11, 12], [23, 24], [11, 23], [12, 24]];
// a camera's focal length to start from, in picture heights (a 60 degree picture, as a take assumes)
const FOCAL = 0.5 / Math.tan(Math.PI / 6);
// (lenses tried where the sheets leave one unclear, picture heights: wide webcams to long phone lenses)
const GUESSES = [0.7, FOCAL, 1.1, 1.4, 1.8], LONGEST = 60;
// (rounds of fitting, the most moments and points each fits to, the step its slopes are measured over, degrees two cameras look
// the same way within; how much more a sample from the offline pass counts, and one taken standing still; picture
// heights a second a still body moves under; s two cameras' bodies count as one moment within, a still face, and the
// samples a point is read from either side of a moment, the last as far as it may lie past them)
const ROUNDS = 10, MOMENTS = 120, MOST = 800, STEP = 1e-6, SAME = 20, SHARP = 2, STILL = 3, CALM = 0.05, SYNC = 0.07, FACE_NEAR = 0.2, SMOOTH = 0.15, NEAR = 0.03;
// how far a lens and a clock may stray from none before it costs as much as the points' noise: radial distortion,
// principal point (picture heights), offset (s), and the focal length from a typical camera's LENS (as a factor's log)
// (a typical webcam's or phone's focal length, picture heights)
const LENS = 1.1;
const LOOSE = { distortion: 0.3, principal: 0.05, offset: 0.15, lens: Math.log(2) }, NOISE = 0.001;
// (a glitch: a point this far from its neighbours' (picture across and down), those within this many s)
const JUMP = { far: 0.04, within: 0.2 };
// (an ankle's height above the floor, m; the least spread of footprints, m^2, that tilts the floor from the body's up;
// a planted foot's most speed, m/s, and a footprint's most distance from the floor, m)
const ANKLE = 0.08, SPREAD = 0.02, PLANTED = 0.3, STEPPED = 0.06;
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length;
const hipsOf = (points) => mid(points[23], points[24]);
const torsoOf = (points) => sub(mid(points[11], points[12]), hipsOf(points));
const sees = (body) => body && JOINTS.filter((j) => seesJoint(body, j)).length >= JOINTS.length / 2;
const bodyNear = (list, t) => { const { a, b } = around(list, t), s = !b || (a && t - a.time < b.time - t) ? a : b; return s && Math.abs(s.time - t) < SYNC ? s.body : null; };

// where the hips are from a camera, from the picture and the torso's length: its 3D one over its length in the picture
function hipsFrom(cam, body) {
  const at = fromCentre(cam, mid(body.image[23], body.image[24])), top = fromCentre(cam, mid(body.image[11], body.image[12]));
  const k = Math.hypot(...torsoOf(body.world)) / Math.max(1e-3, Math.hypot(top[0] - at[0], top[1] - at[1]));
  return [at[0] * k, at[1] * k, cam.f * k];
}
// the cameras to start from: the main one at the origin, each other turned as its bodies are from the main camera's and
// placed by the hips; null for a camera that never saw the person with the main one
function initial(frames, bases) {
  return bases.map((cam, k) => {
    if (k === 0) return cam;
    const both = frames.filter((f) => sees(f[0]) && sees(f[k]));
    const pairs = both.flatMap((f) => JOINTS.filter((j) => seesJoint(f[0], j) && seesJoint(f[k], j))
      .map((j) => [sub(f[0].world[j], hipsOf(f[0].world)), sub(f[k].world[j], hipsOf(f[k].world)), Math.min(f[0].seen[j], f[k].seen[j])]));
    const R = both.length && bestTurn(pairs);
    if (!R) return null;
    const offsets = both.map((f) => sub(hipsFrom(cam, f[k]), mulv(R, hipsFrom(bases[0], f[0]))));
    return { ...cam, R, t: [0, 1, 2].map((a) => median(offsets.map((o) => o[a]))) };
  });
}

// each camera's samples with a point far from where the samples either side have it (a glitch) counted unseen
function cleaned(list) {
  return list.map((s, i) => {
    if (!s.body) return s;
    const near = list.slice(Math.max(0, i - 2), i + 3).filter((x) => x !== s && x.body && Math.abs(x.time - s.time) < JUMP.within);
    const seen = s.body.seen.map((v, j) => {
      const others = near.filter((x) => seesJoint(x.body, j)).map((x) => x.body.image[j]);
      return others.length < 2 || Math.hypot(...[0, 1].map((c) => s.body.image[j][c] - median(others.map((p) => p[c])))) < JUMP.far ? v : 0;
    });
    return { ...s, body: { ...s.body, seen } };
  });
}
// the samples of a camera within SMOOTH s of a moment
function windowOf(list, t) {
  let from = 0, hi = list.length;
  while (from < hi) { const m = (from + hi) >> 1; if (list[m].time < t - SMOOTH) from = m + 1; else hi = m; }
  let to = from; while (to < list.length && list[to].time <= t + SMOOTH) to++;
  return { list, from, to, t };
}
// a point where a camera's samples near a moment have it: a quadratic through them in time (a line through two or three),
// each counting as sure as it was and more from the offline pass, so its noise is much the same wherever the moment
// falls between them; [at, seen], null unless they see it on both sides
function pointAt({ list, from, to, t }, key) {
  const near = [];
  for (let i = from; i < to; i++) { const p = pointIn(list[i], key); if (p) near.push([list[i].time - t, p[0], p[1] * (list[i].sharp ? SHARP : 1), p[1]]); }
  if (near.length < 2 || near[0][0] > NEAR || near.at(-1)[0] < -NEAR) return null;
  const terms = near.length > 3 ? 3 : 2, A = Array.from({ length: terms }, () => Array(terms).fill(0)), b = [0, 1].map(() => Array(terms).fill(0));
  for (const [u, at, w] of near) for (let r = 0; r < terms; r++) {
    const ur = r ? u ** r : 1;
    for (let c = 0; c < terms; c++) A[r][c] += w * ur * (c ? u ** c : 1);
    for (const a of [0, 1]) b[a][r] += w * ur * at[a];
  }
  const fit = b.map((rhs) => solved(A, rhs));
  return fit[0] && fit[1] ? [[fit[0][0], fit[1][0]], mean(near.map((n) => n[3]))] : null;
}
// how still the person is at each moment (1 moving, up to STILL standing still): their points' speed in every picture
function stillness(moments, tracks) {
  return moments.map((t) => {
    const speeds = tracks.flatMap((list) => {
      const before = windowOf(list, t - 0.1), after = windowOf(list, t + 0.1);
      return JOINTS.map((j) => { const p = pointAt(before, j), q = pointAt(after, j); return p && q ? Math.hypot(q[0][0] - p[0][0], q[0][1] - p[0][1]) / 0.2 : NaN; }).filter(Number.isFinite);
    });
    return speeds.length ? 1 + (STILL - 1) / (1 + (median(speeds) / CALM) ** 2) : 1;
  });
}
// a point's view of camera k at a moment: where it saw the point (read at the moment and the camera's offset) and how
// much the view counts; null where it did not see it. A face point counts only while the person stands still, from the
// nearest sample with the face
function viewOf(tracks, k, cam, moment, key, cache) {
  const at = cache?.[k].get(moment.t) ?? windowOf(tracks[k], moment.t + cam.offset); cache?.[k].set(moment.t, at);
  const p = key < FACE ? pointAt(at, key) : moment.still > STILL - 1 && faceNear(tracks[k], at.t, key);
  return p ? { k, cam, at: p[0], w: p[1] * moment.still * (VAGUE[key] ?? 1) } : null;
}
function faceNear(list, t, key) {
  const s = list.filter((x) => x.face && Math.abs(x.time - t) < FACE_NEAR).sort((x, y) => Math.abs(x.time - t) - Math.abs(y.time - t))[0];
  return s?.face.image[key - FACE] && [s.face.image[key - FACE], SHARP];
}
// each moment's points placed from the cameras: { moment, points: { key: { X, views: [{ k, w }] that agree within
// `outlier` } } }, a point fewer than two place left out
const tracked = (moments, tracks, cams, outlier) => moments.map((moment) => ({ moment, points: Object.fromEntries(POINTS.map((key) => {
  const found = triangulate(cams.map((cam, k) => viewOf(tracks, k, cam, moment, key)).filter(Boolean), outlier);
  return found && [key, { X: found.X, views: found.views.map(({ k, w, at }) => ({ k, w, at })) }];
}).filter(Boolean)) }));
// eyes over ankles as a share of standing height (anthropometric means: eyes 0.936, ankles 0.039)
const EYES_OVER_ANKLES = 0.897;
// what makes the rig metres: the person's `height` (m) over their eyes' height over their ankles where they stood stillest,
// else their limb lengths as the landmarker gives them over their length in the placed points
function scaleOf(frames, placed, height) {
  const stillest = [...placed].sort((a, b) => b.moment.still - a.moment.still).slice(0, Math.max(10, placed.length >> 2));
  const stands = stillest.filter(({ points: p }) => [2, 5, 27, 28].every((j) => p[j])).map(({ points: p }) => Math.hypot(...sub(mid(p[2].X, p[5].X), mid(p[27].X, p[28].X))));
  if (height > 0 && stands.length) return (EYES_OVER_ANKLES * height) / median(stands);
  const known = LIMBS.map(([a, b]) => median(frames.flatMap((f) => f.filter((body) => body && seesJoint(body, a) && seesJoint(body, b)).map((body) => Math.hypot(...sub(body.world[a], body.world[b]))))));
  const found = LIMBS.map(([a, b]) => median(placed.filter(({ points: p }) => p[a] && p[b]).map(({ points: p }) => Math.hypot(...sub(p[a].X, p[b].X)))));
  return median(known.map((k, i) => k / found[i]).filter(Number.isFinite)) || 1;
}
// the placed points one by one ({ moment, key, X, views }), X scaled by s
const pointsOf = (placed, s = 1) => placed.flatMap(({ moment, points: p }) => Object.entries(p).map(([key, { X, views }]) => ({ moment, key: +key, X: scale(X, s), views })));
// at most `most` of a list, spread evenly through it
const thinned = (list, most) => list.filter((_, i) => i % Math.ceil(list.length / most) === 0);

// a camera moved by d: its turn (0 to 2), place (3 to 5), focal length (6), distortion (7, 8), principal point (9, 10)
// and offset (11)
const moved = (cam, d) => ({ ...cam, R: mulm(rotation(d.slice(0, 3)), cam.R), t: add(cam.t, d.slice(3, 6)), f: cam.f + d[6],
  distortion: [cam.distortion[0] + d[7], cam.distortion[1] + d[8]], principal: [cam.principal[0] + d[9], cam.principal[1] + d[10]], offset: cam.offset + d[11] });
const MAIN = [6, 7, 8, 9, 10], OTHER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
// how far each camera's lens and clock stray, each as LOOSE counts
const strays = (cam) => [...cam.distortion.map((v) => v / LOOSE.distortion), ...cam.principal.map((v) => v / LOOSE.principal), cam.offset / LOOSE.offset, Math.log(cam.f / LENS) / LOOSE.lens];

// What cameras miss by: each point re-placed from its views and their misses in the pictures, a miss counting fully up
// to `soft`, less beyond (Huber), as it did with `cams`; a view its clock moves out of keeps where it was. A lens or clock
// straying from none costs as a little more noise does
function missesOf(cams, points, tracks, soft, tied = []) {
  const weights = points.map(({ X, views }) => views.map((v) => { const m = missOf({ cam: cams[v.k], at: v.at }, X); return Math.sqrt(v.w * (m < soft ? 1 : soft / m)); }));
  const hold = NOISE * Math.sqrt(points.length + tied.reduce((n, { views }) => n + 4 * views.length * CORNER, 0)), base = points.map(({ moment, key, views }) => views.map((v) => viewOf(tracks, v.k, cams[v.k], moment, key) ?? v));
  return (cs) => {
    const cache = cs.map(() => new Map());
    return [...points.flatMap(({ X, moment, key, views }, n) => {
      const seen = views.map((v, m) => ({ ...(cs[v.k].offset === cams[v.k].offset ? base[n][m] : viewOf(tracks, v.k, cs[v.k], moment, key, cache) ?? v), cam: cs[v.k] })), at = refined(X, seen, 2);
      return seen.flatMap((v, m) => { const p = projected(v.cam, at), q = fromCentre(v.cam, v.at), s = weights[n][m]; return p ? [(p[0] - q[0]) * s, (p[1] - q[1]) * s] : [s, s]; });
    }), ...sheetMisses(cs, tied), ...cs.flatMap((c) => strays(c).map((v) => v * hold))];
  };
}
const costOf = (r) => r.reduce((s, v) => s + v * v, 0);
// each camera's clock kept only where it fits the views clearly better than none (the Bayesian information criterion)
function settled(cams, points, tracks, soft) {
  const misses = missesOf(cams, points, tracks, soft), r = misses(cams), cost = costOf(r), enough = cost / r.length * Math.log(r.length);
  return cams.map((c, k) => (k && costOf(misses(cams.map((x, j) => (j === k ? { ...x, offset: 0 } : x)))) - cost < enough ? { ...c, offset: 0 } : c));
}
// The cameras moved together to fit what they see best (Levenberg-Marquardt over each one's turn, place, focal length,
// lens and clock, the main camera's lens only)
function fitted(cams, points, tracks, soft, tied = [], steps = 3) {
  const free = cams.flatMap((_, k) => (k ? OTHER : MAIN).map((i) => [k, i]));
  const movedBy = (x) => cams.map((cam, k) => { const d = Array(12).fill(0); free.forEach(([c, i], n) => { if (c === k) d[i] = x[n]; }); return moved(cam, d); });
  const misses = missesOf(cams, points, tracks, soft, tied);
  const zero = free.map(() => 0);
  let r = misses(cams), cost = costOf(r), damping = 1e-3;
  for (let step = 0; step < steps && (points.length || tied.length); step++) {
    const J = free.map((_, n) => misses(movedBy(zero.map((__, m) => (m === n ? STEP : 0)))).map((v, i) => (v - r[i]) / STEP));
    const H = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i], 0))), g = J.map((a) => a.reduce((s, v, i) => s + v * r[i], 0));
    for (let tries = 0; tries < 6; tries++) {
      const x = solved(H.map((row, i) => row.map((v, j) => v + (i === j ? damping * (v + 1e-9) : 0))), g.map((v) => -v)), next = x && movedBy(x);
      const nextR = next && misses(next), nextCost = nextR && costOf(nextR);
      if (next && nextCost < cost) { cams = next; r = nextR; cost = nextCost; damping /= 3; break; }
      damping *= 4;
    }
  }
  return cams;
}
// a small linear system solved (Gaussian elimination, partial pivoting), null when singular
function solved(A, b) {
  const M = A.map((row, i) => [...row, b[i]]), n = b.length;
  for (let c = 0; c < n; c++) {
    const p = M.slice(c).reduce((best, row, i) => (Math.abs(row[c]) > Math.abs(M[best][c]) ? c + i : best), c);
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// The floor under the person ({ up, height: the main camera's above it }): a plane through their ankles wherever a foot
// stood planted at about the height most stood at (not on a wall or a box), up as their body stood stillest unless the
// footprints spread too little to tilt it
function floorOf(placed) {
  const byTime = [...placed].sort((a, b) => a.moment.t - b.moment.t);
  const ankles = byTime.flatMap(({ points: p }, i) => [27, 28].filter((j) => {
    const before = byTime[i - 1]?.points[j], after = byTime[i + 1]?.points[j];
    return p[j] && before && after && Math.hypot(...sub(after.X, before.X)) < PLANTED * (byTime[i + 1].moment.t - byTime[i - 1].moment.t);
  }).map((j) => p[j].X));
  const stillest = [...placed].sort((a, b) => b.moment.still - a.moment.still).slice(0, Math.max(10, placed.length >> 2));
  const ups = stillest.filter(({ points: p }) => p[11] && p[12] && p[27] && p[28]).map(({ points: p }) => unit(sub(mid(p[11].X, p[12].X), mid(p[27].X, p[28].X))));
  if (ankles.length < 6 || !ups.length) return null;
  const body = unit([0, 1, 2].map((a) => mean(ups.map((u) => u[a])))), planeOf = (points) => {
    const centre = [0, 1, 2].map((a) => mean(points.map((p) => p[a])));
    const C = [0, 1, 2].map((r) => [0, 1, 2].map((c) => mean(points.map((p) => (p[r] - centre[r]) * (p[c] - centre[c])))));
    const quadratic = (v) => dot(v, mulv(C, v));
    let normal = body, largest = [1, 0, 0];
    for (let k = 0; k < 30; k++) { normal = unit(solve3(C.map((row, i) => row.map((v, j) => v + (i === j ? 1e-9 : 0))), normal) ?? normal); largest = unit(mulv(C, largest)) ?? largest; }
    const up = C[0][0] + C[1][1] + C[2][2] - quadratic(normal) - quadratic(largest) > SPREAD ? scale(normal, Math.sign(dot(normal, body))) : body;
    return { up, at: dot(up, centre) };
  };
  const heights = ankles.map((p) => dot(body, p)), floor = [...heights].sort((a, b) => a - b)[heights.length >> 2];
  const footprints = ankles.filter((_, i) => Math.abs(heights[i] - floor) < STEPPED);
  const { up, at } = planeOf(footprints.length >= 6 ? footprints : ankles);
  return { up, height: ANKLE - at };
}

// How well a rig fits: `error` the typical miss (px), and per camera its own and how much of the time it saw the person
// (`coverage`), `together` how much of the time two or more did; a quality and a plain hint for what to do about it.
// With every camera placed by sheets (`bySheets`), the person need not be seen by several at once
function judged(frames, cams, placed, tracks, tied = [], bySheets = false) {
  const corners = cornerMissesBy(cams, tied), misses = cams.map((cam, k) => [...corners[k], ...placed.flatMap(({ moment, points }) => Object.entries(points).flatMap(([key, { X, views }]) => views.filter((v) => v.k === k).map(() => missOf(viewOf(tracks, k, cam, moment, +key), X))))]);
  const share = (n) => (frames.length ? n / frames.length : bySheets ? 1 : 0);
  const coverage = cams.map((_, k) => share(frames.filter((f) => sees(f[k])).length)), together = share(frames.filter((f) => f.filter(sees).length > 1).length);
  const typical = median(misses.flat()), errors = misses.map((m, k) => +(median(m) * cams[k].size[1]).toFixed(1));
  // (a camera looking the main one's way within SAME degrees sees no depth the main one does not)
  const same = cams.findIndex((c, k) => k && dot(c.R[2], cams[0].R[2]) > Math.cos(SAME * Math.PI / 180));
  const thin = bySheets ? -1 : cams.findIndex((_, k) => coverage[k] < 0.5), seldom = bySheets ? 1 : together;
  const quality = same >= 0 && !bySheets || !(typical < 0.02 && seldom > 0.3) ? 'poor' : typical < 0.008 && thin < 0 && seldom > 0.5 ? 'good' : 'fair';
  const hint = same >= 0 && !bySheets ? `${cams[same].label} looks the same way as ${cams[0].label}, so it adds no depth. Place it about 90° round from it, and calibrate again.`
    : seldom < 0.3 ? 'The cameras rarely saw you at once. Stand where every camera sees you from head to feet, and calibrate again.'
    : thin >= 0 ? `${cams[thin].label} saw you ${Math.round(coverage[thin] * 100)}% of the time. Turn it toward where you stand, or step back so it sees all of you.`
    : quality === 'poor' ? 'The views disagree. Keep the cameras still, stop where asked, turn a full circle, and calibrate again.'
    : quality === 'fair' ? 'Usable. For a closer fit, calibrate again in brighter light, standing fully still where asked.'
    : 'Good. Each joint is placed from every camera that sees it.';
  return { error: +(typical * cams[0].size[1]).toFixed(1), errors, coverage: coverage.map((c) => +c.toFixed(2)), together: +together.toFixed(2), quality, hint };
}

// cameras `cs` fitted to the tied sheets alone until they settle (a round gains under a hundredth), at most LONGEST rounds
function sheetFit(cs, tracks, tied) {
  for (let round = 0, cost = Infinity; round < LONGEST; round++) {
    cs = fitted(cs, [], tracks, 0, tied, 10);
    const now = costOf(sheetMisses(cs, tied));
    if (now > 0.99 * cost) break;
    cost = now;
  }
  return cs;
}
// A rig from what each camera saw (`tracks`, the main camera's first: its samples by time, each { time: s, body: a Pose
// Landmarker body { world, image, seen } or null, face: a Face Landmarker face { image } or none, sharp: from the
// offline pass }) and the cameras ({ id, label, size: [width, height] }): { cameras: each with its R, t, f, aspect,
// distortion, principal and offset, the main one at the origin, in metres; floor; error, errors, coverage, together,
// quality, hint, sheets: { used, floor, moved, left, bySheets, alone, places } }. `height`, the person's in m, makes it metres where
// no sheet does; `grabs[k]`, the marker sheets camera k saw in each of its grabs, place and size it where they can
export function calibrate(seen, cameras, height = 0, grabs = []) {
  const tracks = seen.map(cleaned);
  const times = tracks[0].filter((s) => s.body).map((s) => s.time), still = stillness(times, tracks);
  const moments = times.map((t, n) => ({ t, still: still[n] })), frames = times.map((t) => tracks.map((list) => bodyNear(list, t)));
  const blank = cameras.map((c) => ({ ...c, aspect: c.size[0] / c.size[1], f: FOCAL, distortion: [0, 0], principal: [0, 0], offset: 0, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }));
  const { seen: sheets, moved } = sheetsSeen(grabs, blank), focals = focalsFrom(blank, sheets, null);
  let tied = tiedOf(sheets), left = [];
  // (a lens the sheets leave unclear is guessed from common ones; each guess is fitted to the sheets alone, and the one
  // they fit best kept, so a far sheet seen small never settles the rig in the wrong place)
  const { byPerson, bySheet, bySheets } = (focals.includes(null) && tied.length ? GUESSES : [FOCAL]).map((guess) => {
    const bases = blank.map((c, k) => ({ ...c, f: focals[k] ?? guess })), byPerson = initial(frames, bases), { cams: seed, bySheets } = seeded(byPerson, bases, sheets);
    const whole = tied.length && tied.every(({ views }) => views.every((v) => seed[v.k])), bySheet = whole ? sheetFit(seed, tracks, tied) : seed;
    return { byPerson, bySheet, bySheets, cost: whole ? costOf(sheetMisses(bySheet, tied)) : Infinity };
  }).reduce((a, b) => (b.cost < a.cost ? b : a));
  let cams = startOf([byPerson.map((c, k) => c ?? bySheet[k]), bySheet], moments, tracks, tied);
  const lost = cams.findIndex((c) => !c);
  if (lost >= 0) return { cameras: null, error: null, quality: 'poor', hint: `${cameras[lost].label} never saw you with ${cameras[0].label}${Object.keys(sheets).length ? ', and shares no sheet with them' : ''}. Stand where both see you from head to feet, or lay a sheet both see, and calibrate again.` };
  const rounds = (n, from = 0) => {
    for (let round = from; round < n; round++) {
      const outlier = Math.max(OUTLIER, 0.3 * 0.7 ** round), placed = tracked(thinned(moments, MOMENTS), tracks, cams, outlier), s = tied.length ? 1 : scaleOf(frames, placed, height);
      cams = cams.map((c) => ({ ...c, t: scale(c.t, s) }));
      cams = fitted(cams, thinned(pointsOf(placed, s), MOST), tracks, outlier / 4, tied, moments.length ? 3 : 10);
    }
  };
  rounds(ROUNDS);
  // (a sheet that fits no flat square in some camera is bent: fitted again without it)
  left = bentOf(cams, sheets);
  if (left.length) { tied = tiedOf(sheets, left); rounds(ROUNDS, ROUNDS - 3); }
  left.forEach((id) => delete sheets[id]);
  if (moments.length) cams = settled(cams, thinned(pointsOf(tracked(moments, tracks, cams, OUTLIER)), MOST), tracks, OUTLIER / 4);
  let placed = tracked(moments, tracks, cams, OUTLIER);
  const ground = groundOf(cams, sheets, floorOf(placed));
  if (ground.scale !== 1) { cams = cams.map((c) => ({ ...c, t: scale(c.t, ground.scale) })); placed = tracked(moments, tracks, cams, OUTLIER); }
  const judgement = judged(frames, cams, placed, tracks, tied, bySheets.size === cameras.length);
  const aside = tied.length && height > 0 && moments.length ? scaleOf(frames, placed, height) : 1;
  const used = { used: ground.used, floor: ground.floorSheets, moved, left, bySheets: bySheets.size === cameras.length, alone: !moments.length, places: ground.places ?? [] };
  // (sheets alone that leave a lens far from any camera's were seen too small to place the cameras surely)
  const unsure = !moments.length && cams.some((c) => Math.abs(Math.log(c.f / LENS)) > LOOSE.lens);
  if (unsure) return { cameras: cams, floor: ground.floor, ...judgement, quality: 'poor', hint: 'The sheets look small to the cameras, so their places are unsure. Move the sheets nearer, or raise the resolution, and calibrate again.', sheets: used };
  return { cameras: cams, floor: ground.floor ?? floorOf(placed), ...judgement, hint: sheetHint(judgement, used, cameras, sheets, aside, !moments.length), sheets: used };
}
// Where the fit starts: from the cameras the person placed (a sheet placing those it could not) or those the sheets
// placed, whichever fits both best once sized to the sheets. Cameras at chest height see floor sheets at a slant, which
// fixes their lens and depth poorly; cameras high in a room see them well and the person seldom
function startOf(seeds, moments, tracks, tied) {
  const whole = seeds.filter((c, n) => c.every(Boolean) && seeds.findIndex((d) => d.every((x, k) => x === c[k])) === n);
  if (whole.length < 2 || !tied.length) return whole[0] ?? seeds[0];
  const sized = (cs, s) => cs.map((c) => ({ ...c, t: scale(c.t, s) })), few = thinned(moments, 30);
  const costAt = (cs) => { const points = thinned(pointsOf(tracked(few, tracks, cs, 0.3)), 300); return costOf(missesOf(cs, points, tracks, 0.3 / 4, tied)(cs)); };
  const fitted = whole.map((cs) => { const s = Array.from({ length: 41 }, (_, i) => 0.5 * 4 ** (i / 40)).reduce((a, v) => (costOf(sheetMisses(sized(cs, v), tied)) < costOf(sheetMisses(sized(cs, a), tied)) ? v : a)); return sized(cs, s); });
  const costs = fitted.map(costAt);
  return fitted[costs.indexOf(Math.min(...costs))];
}
// the hint, told first what the sheets need: one moved or bent, the sheets and the height disagreeing, a camera seeing
// none while others do; else what the sheets did
function sheetHint({ quality, hint }, { used, floor, moved, left }, cameras, sheets, aside, alone) {
  const named = (ids) => ids.map((id) => `Sheet ${id + 1}`).join(' and '), seeing = new Set(Object.values(sheets).flatMap((views) => views.map((v) => v.k)));
  const blind = used.length ? cameras.findIndex((_, k) => !seeing.has(k)) : -1;
  if (moved.length || left.length) return `${named([...moved, ...left])} moved or ${moved.length + left.length > 1 ? 'are' : 'is'} not flat, so ${moved.length + left.length > 1 ? 'they were' : 'it was'} left out. Lay the sheets flat and keep them still.`;
  if (Math.abs(aside - 1) > 0.08) return `The sheets and your height disagree by ${Math.round(Math.abs(aside - 1) * 100)}%. Check each sheet's ruler measures 10 cm and your height, and calibrate again.`;
  if (quality === 'poor') return hint;
  if (blind >= 0) return `${cameras[blind].label} sees no sheet. Tape one upright facing it, or move one nearer.`;
  if (quality !== 'good' || !used.length) return hint;
  const count = `${used.length} sheet${used.length > 1 ? 's' : ''}`;
  if (alone) return floor.length ? 'Good. The sheets alone placed every camera, and gave the size and floor.' : 'Good. The sheets alone placed every camera and gave the size. No sheet lies on the floor, so stand in view once to find it.';
  return floor.length ? `Good. Size and floor from ${count}.` : `Good. Size from ${count}, the floor from your feet.`;
}
