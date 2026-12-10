// Marker sheets in the rig: a sheet's place from one camera's view of its marker, the focal length that view implies,
// and its place from corners several cameras placed. A place is { R, t } taking points of one frame into another: a
// camera's takes the rig into the camera (as a camera's R and t do), a sheet's takes the sheet (x along its printed
// top edge, y down it, z into the paper, metres) into the rig.
import { sub, add, scale, dot, cross, unit } from './solve.js';
import { mulv, mulm, transpose, straightened, projected, fromCentre, rotation, triangulate } from './triangulate.js';
import { CORNERS, SIDE } from './markers.js';

export const MODEL = CORNERS.map(([x, y]) => [x, y, 0]);
export const compose = (a, b) => ({ R: mulm(a.R, b.R), t: add(mulv(a.R, b.t), a.t) });
export const inverse = ({ R, t }) => { const T = transpose(R); return { R: T, t: scale(mulv(T, t), -1) }; };
export const apply = ({ R, t }, X) => add(mulv(R, X), t);

// the turn that best takes each a onto its b ([a, b, weight]): the orthogonal part of their correlation (Newton's
// iteration for the polar decomposition); null where they span too little
export function bestTurn(pairs) {
  let M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const [a, b, w] of pairs) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r][c] += w * b[r] * a[c];
  for (let k = 0; k < 30; k++) {
    const co = [cross(M[1], M[2]), cross(M[2], M[0]), cross(M[0], M[1])], det = dot(M[0], co[0]);
    if (!(Math.abs(det) > 1e-12)) return null;
    M = M.map((row, r) => row.map((v, c) => (v + co[r][c] / det) / 2));
  }
  return M;
}

// the plane's (x, y) taken to a picture's (u, v) through the four corners (direct linear transform), as 3 by 3 rows
function homographyOf(from, to) {
  const A = [], b = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  });
  const h = solved(A, b);
  return h && [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
}
function solved(A, b) {
  const M = A.map((row, i) => [...row, b[i]]), n = b.length;
  for (let c = 0; c < n; c++) {
    const p = M.slice(c).reduce((best, row, i) => (Math.abs(row[c]) > Math.abs(M[best][c]) ? c + i : best), c);
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// how far the sheet placed at `place` (in the camera) misses its corners in the picture, picture heights each way
const missesIn = (cam, place, corners) => MODEL.flatMap((X, i) => { const p = projected({ ...cam, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }, apply(place, X)), q = fromCentre(cam, corners[i]); return p ? [p[0] - q[0], p[1] - q[1]] : [1, 1]; });
// A sheet's place in a camera from its corners there (picture points, clockwise from the printed top left): from the
// homography of its marker, then moved to fit them best (Gauss-Newton); { place, miss: picture heights, other: the
// place the sheet tilted the other way about its line of sight fits at, as a small sheet seen at a slant may lie,
// with its miss } or null
export function sheetIn(cam, corners) {
  const H = homographyOf(MODEL, corners.map((at) => straightened(cam, at)));
  if (!H) return null;
  const [h1, h2, h3] = [0, 1, 2].map((c) => H.map((row) => row[c])), k = 2 / (Math.hypot(...h1) + Math.hypot(...h2)) * Math.sign(h3[2] || 1);
  const r1 = scale(h1, k), r2 = scale(h2, k), R0 = bestTurn([[[1, 0, 0], r1, 1], [[0, 1, 0], r2, 1], [[0, 0, 1], cross(r1, r2), 1]]);
  if (!R0) return null;
  const start = { R: R0, t: scale(h3, k) }, centre = apply(start, [SIDE / 2, SIDE / 2, 0]), sight = unit(centre), normal = R0.map((row) => row[2]);
  const mirrored = sub(scale(sight, 2 * dot(normal, sight)), normal), axis = cross(normal, mirrored), turn = mulm(rotation(scale(unit(axis), Math.atan2(Math.hypot(...axis), dot(normal, mirrored)))), R0);
  const flipped = Math.hypot(...axis) > 1e-9 ? { R: turn, t: sub(centre, mulv(turn, [SIDE / 2, SIDE / 2, 0])) } : null;
  const [best, other] = [start, flipped].filter(Boolean).map((p) => fittedIn(cam, p, corners)).filter((p) => p.place.t[2] > 0).sort((a, b) => a.miss - b.miss);
  return best ? { ...best, other: other ?? null } : null;
}
// the sheet moved from `place` to fit its corners best (Gauss-Newton, each step kept only where it fits better)
function fittedIn(cam, place, corners) {
  const moved = (p, d) => ({ R: mulm(rotation(d.slice(0, 3)), p.R), t: add(p.t, d.slice(3)) }), cost = (r) => r.reduce((s, v) => s + v * v, 0);
  let r = missesIn(cam, place, corners);
  for (let step = 0; step < 10; step++) {
    const J = [0, 1, 2, 3, 4, 5].map((i) => { const d = [0, 0, 0, 0, 0, 0]; d[i] = 1e-6; return missesIn(cam, moved(place, d), corners).map((v, n) => (v - r[n]) / 1e-6); });
    const x = solved(J.map((a, i) => J.map((b, j) => a.reduce((s, v, n) => s + v * b[n], 0) * (i === j ? 1.001 : 1) + 1e-12)), J.map((a) => -a.reduce((s, v, n) => s + v * r[n], 0)));
    const next = x && moved(place, x), nextR = next && missesIn(cam, next, corners);
    if (!next || cost(nextR) >= cost(r)) break;
    place = next; r = nextR;
  }
  return { place, miss: Math.sqrt(cost(r) / 4) };
}

// A sheet's place in the rig from its corners placed there (four points or null): the printed square turned and moved
// onto them, its own size kept; null with fewer than three
export function sheetFrom(points) {
  const both = points.map((p, i) => p && [MODEL[i], p]).filter(Boolean);
  if (both.length < 3) return null;
  const mean = (list) => scale(list.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / list.length);
  const m = mean(both.map(([a]) => a)), c = mean(both.map(([, b]) => b));
  const [a0, b0] = both[0], [a1, b1] = both[1], [a2, b2] = both[2];
  const normal = unit(cross(sub(b1, b0), sub(b2, b0))), modelNormal = unit(cross(sub(a1, a0), sub(a2, a0)));
  if (!normal || !modelNormal) return null;
  const R = bestTurn([...both.map(([a, b]) => [sub(a, m), sub(b, c), 1]), [scale(modelNormal, SIDE), scale(normal, SIDE), 1]]);
  return R && { R, t: sub(c, mulv(R, m)) };
}
// the sheet's up (out of its printed face) and a point on it, in the rig
export const faceOf = (sheet) => ({ up: sheet.R.map((row) => -row[2]), at: sheet.t });

// (how far a still sheet's corners may stray between grabs, picture heights, before it counts as moved; how much a
// corner's miss counts against a body point's, and up to what miss it counts fully; how far apart in angle (degrees)
// and height (m) sheets lie on one floor; how far from level (degrees) a sheet may lie and still be on the floor; the
// detector's corner noise (px, as markers.test measures it) and how many times that a sheet may miss a flat square by)
const MOVED = 0.01, CORNER = 20, SOFT = 0.004, LEVEL = 5, STEP = 0.03, FLAT = 20, SIGMA = 0.5, SQUARE = 5;
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const I = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };

// The sheets each camera saw over its grabs (`grabs[k]`: each grab's markers { id, corners: picture points }), each
// corner the median of its grabs: { seen: { id: [{ k, corners }] }, moved: ids whose corners strayed between grabs }
export function sheetsSeen(grabs, cameras) {
  const seen = {}, moved = new Set();
  grabs.forEach((list, k) => {
    const aspect = cameras[k].aspect, byId = {};
    for (const grab of list ?? []) for (const { id, corners } of grab) (byId[id] ??= []).push(corners);
    for (const [id, sets] of Object.entries(byId)) {
      const corners = [0, 1, 2, 3].map((i) => [0, 1].map((a) => median(sets.map((c) => c[i][a]))));
      const stray = Math.max(...sets.flatMap((c) => c.map((p, i) => Math.hypot((p[0] - corners[i][0]) * aspect, p[1] - corners[i][1]))));
      if (stray > MOVED) moved.add(+id); else (seen[id] ??= []).push({ k, corners });
    }
  });
  for (const id of moved) delete seen[id];
  return { seen, moved: [...moved] };
}
// Each camera's focal length from the sheets it sees: the one a true square fits all of them best at (searched over a
// range of lenses), where that is clear (fitting clearly worse a quarter either side); else `otherwise`
// the lenses tried, picture heights: from very wide to long
// (how many placings of the cameras so far are kept while seeding)
const BEAM = 16;
const LENSES = Array.from({ length: 31 }, (_, i) => 0.45 * 6 ** (i / 30));
export const focalsFrom = (cams, seen, otherwise) => cams.map((cam, k) => {
  const views = Object.values(seen).flatMap((list) => list.filter((v) => v.k === k));
  if (!views.length) return otherwise;
  const cost = (f) => views.reduce((sum, v) => sum + (sheetIn({ ...cam, f }, v.corners)?.miss ?? 1) ** 2, 0);
  return clearest(LENSES.map((f) => [f, cost(f)])) ?? otherwise;
});
// the lens ([lens, cost] each) that fits clearly best: fitting four times worse a quarter either side; else null
function clearest(tried) {
  const n = tried.reduce((b, t, i) => (t[1] < tried[b][1] ? i : b), 0), least = tried[n][1], near = (f) => tried.reduce((a, t) => (Math.abs(Math.log(t[0] / f)) < Math.abs(Math.log(a[0] / f)) ? t : a));
  const [f] = tried[n];
  return n > 0 && n < tried.length - 1 && near(f * 1.25)[1] > 4 * least + 1e-12 && near(f / 1.25)[1] > 4 * least + 1e-12 ? f : null;
}
// The cameras placed from the sheets they share, best first: from a camera that sees sheets, the next camera the one a
// placed camera shares its largest-looking sheet with, placed where that sheet puts it. A sheet seen small at a slant
// may lie tilted either way, so both ways are tried in both cameras, and with a range of lenses where the camera sees
// two placed sheets or more. The BEAM placings that fit every placed sheet best are kept at each step, so a tilt only
// a later camera shows wrong is undone. A group without the main camera is hung from a camera in it the person placed
// (`cams[k]`, null where it could not). { cams, bySheets: the cameras the sheets placed }
export function seeded(cams, given, seen) {
  const views = given.map((cam, k) => Object.fromEntries(Object.entries(seen).flatMap(([id, list]) => list.filter((v) => v.k === k).map((v) => [id, { corners: v.corners, size: sizeOf(cam, v.corners) }]))));
  const known = new Map(), placesOf = (k, f, id) => {
    const key = `${k} ${f} ${id}`;
    if (!known.has(key)) { const p = sheetIn({ ...given[k], f }, views[k][id].corners); known.set(key, p ? [p.place, ...(p.other ? [p.other.place] : [])] : []); }
    return known.get(key);
  };
  const result = [...cams], bySheets = new Set(), done = new Set();
  const missOf = (cam, k, sheets) => rms(Object.entries(views[k]).filter(([id]) => sheets.has(id)).flatMap(([id, v]) => MODEL.map((X, i) => {
    const p = projected(cam, apply(sheets.get(id), X)), q = fromCentre(cam, v.corners[i]);
    return p ? Math.hypot(p[0] - q[0], p[1] - q[1]) / v.size : Infinity;
  })));
  const camOf = (state, k) => ({ ...given[k], f: state.f[k], ...state.poses.get(k) });
  // (each sheet placed as the placed cameras that see it agree on best, each tilt each saw it at tried; the state's
  // cost, how far every placed camera misses every placed sheet it sees)
  const placeSheets = (state) => {
    Object.keys(seen).forEach((id) => {
      const seeing = [...state.poses.keys()].filter((k) => views[k][id]);
      const tries = seeing.flatMap((k) => placesOf(k, state.f[k], id).map((p) => compose(inverse(state.poses.get(k)), p)));
      const missAll = (sheet) => seeing.reduce((sum, k) => sum + missOf(camOf(state, k), k, new Map([[id, sheet]])) ** 2, 0);
      if (tries.length) state.sheets.set(id, tries.reduce((a, b) => (missAll(b) < missAll(a) ? b : a)));
    });
    state.cost = [...state.poses.keys()].reduce((sum, k) => sum + missOf(camOf(state, k), k, state.sheets) ** 2, 0);
    return state;
  };
  for (const root of [0, ...given.keys()]) {
    if (done.has(root) || !Object.keys(views[root]).length) continue;
    let beam = [placeSheets({ poses: new Map([[root, I]]), sheets: new Map(), f: given.map((c) => c.f), cost: 0 })];
    for (;;) {
      const { poses, sheets } = beam[0], shared = (m) => Object.keys(views[m]).filter((id) => sheets.has(id));
      const link = (m) => Math.max(...shared(m).map((id) => Math.min(views[m][id].size, ...[...poses.keys()].filter((k) => views[k][id]).map((k) => views[k][id].size))));
      const next = views.map((_, m) => m).filter((m) => !poses.has(m) && !done.has(m) && shared(m).length).sort((a, b) => link(b) - link(a))[0];
      if (next === undefined) break;
      const id = shared(next).sort((a, b) => views[next][b].size - views[next][a].size)[0], from = [...poses.keys()].filter((k) => views[k][id]).sort((a, b) => views[b][id].size - views[a][id].size)[0];
      const lenses = shared(next).length > 1 ? LENSES : [given[next].f];
      const children = beam.flatMap((state) => {
        const triesAt = (f) => placesOf(from, state.f[from], id).flatMap((a) => {
          const sheet = compose(inverse(state.poses.get(from)), a), placed = new Map([...state.sheets, [id, sheet]]);
          return placesOf(next, f, id).map((b) => { const pose = compose(b, inverse(sheet)); return { f, pose, miss: missOf({ ...given[next], f, ...pose }, next, placed) }; });
        });
        const best = (tries) => tries.reduce((a, b) => (b.miss < a.miss ? b : a), { miss: Infinity });
        const byLens = lenses.length > 1 ? lenses.map((f) => best(triesAt(f))) : [];
        const f = (lenses.length > 1 && clearest(byLens.map((t) => [t.f, t.miss ** 2]))) || given[next].f;
        return triesAt(f).filter((t) => t.miss < Infinity).map((t) => placeSheets({ poses: new Map([...state.poses, [next, t.pose]]), sheets: new Map(state.sheets), f: state.f.map((v, k) => (k === next ? f : v)), cost: 0 }));
      });
      if (!children.length) { done.add(next); continue; }
      beam = children.sort((a, b) => a.cost - b.cost).slice(0, BEAM);
    }
    const [{ poses, f }] = beam;
    [...poses.keys()].forEach((k) => done.add(k));
    if (poses.size < 2) continue;
    const anchor = poses.has(0) ? 0 : [...poses.keys()].find((k) => cams[k]);
    if (anchor === undefined) continue;
    const toFrame = anchor === 0 ? inverse(poses.get(0)) : compose(inverse(poses.get(anchor)), cams[anchor]);
    for (const [k, pose] of poses) { const { R, t } = compose(pose, toFrame); result[k] = { ...given[k], f: f[k], R, t }; bySheets.add(k); }
  }
  return { cams: result, bySheets };
}
const rms = (list) => Math.sqrt(list.reduce((a, v) => a + v * v, 0) / list.length);

// how large a sheet looks: its marker's narrowest width (its area over its longest side), picture heights
export function sizeOf(cam, corners) {
  const p = corners.map((c) => fromCentre(cam, c)), side = (i) => Math.hypot(p[i][0] - p[(i + 1) % 4][0], p[i][1] - p[(i + 1) % 4][1]);
  const area = Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * a[1], 0)) / 2;
  return area / Math.max(...[0, 1, 2, 3].map(side));
}

// the sheets two or more cameras see, each with its views
export const tiedOf = (seen, without = []) => Object.entries(seen).filter(([id, views]) => views.length > 1 && !without.includes(+id)).map(([id, views]) => ({ id: +id, views }));
// a tied sheet's place in the rig: each corner placed from its views, the printed square fitted to them
const placedSheet = (cs, views) => sheetFrom([0, 1, 2, 3].map((i) => triangulate(views.map((v) => ({ k: v.k, cam: cs[v.k], at: v.corners[i], w: 1 })), Infinity)?.X ?? null));
const cornerMisses = (cs, views, sheet) => views.flatMap((v) => MODEL.map((X, i) => {
  const p = sheet && projected(cs[v.k], apply(sheet, X)), q = fromCentre(cs[v.k], v.corners[i]);
  return p ? [p[0] - q[0], p[1] - q[1]] : null;
}));
// What the tied sheets' corners miss by with cameras `cs`, weighted against the body's points (Huber past SOFT): the
// printed square, its size kept, fitted to the corners the cameras place, then seen again by each
export const sheetMisses = (cs, tied) => tied.flatMap(({ views }) => cornerMisses(cs, views, placedSheet(cs, views)).flatMap((d) => {
  if (!d) return [CORNER * SOFT, CORNER * SOFT];
  const m = Math.hypot(...d), s = CORNER * Math.sqrt(m < SOFT ? 1 : SOFT / m);
  return [d[0] * s, d[1] * s];
}));
// how far each camera misses the tied sheets' corners (picture heights), camera by camera
export const cornerMissesBy = (cs, tied) => cs.map((_, k) => tied.flatMap(({ views }) => { const sheet = placedSheet(cs, views), d = cornerMisses(cs, views, sheet); return views.flatMap((v, n) => (v.k === k ? d.slice(n * 4, n * 4 + 4).map((x) => (x ? Math.hypot(...x) : Infinity)) : [])); }));
// The sheets not lying flat: those whose corners in some camera fit no flat square of their printed size, by more than
// the detector's corner noise allows (SQUARE times its SIGMA, px). Judged in each view on its own, so a far sheet seen
// small is never blamed for a rig that fits it poorly
export const bentOf = (cs, seen) => Object.entries(seen).filter(([, views]) => {
  const sheet = views.length > 1 && placedSheet(cs, views);
  return views.some((v) => squareMiss(cs[v.k], v.corners, sheet && compose(cs[v.k], sheet)) * cs[v.k].size[1] > SQUARE * SIGMA);
}).map(([id]) => +id);
// how far a view's corners miss the flat square best fitted to them alone, from its own place and from `start` (the
// place the rig gives it, where it has one), picture heights
const squareMiss = (cam, corners, start) => Math.min(sheetIn(cam, corners)?.miss ?? Infinity, start ? fittedIn(cam, start, corners).miss : Infinity);
export { CORNER };

// The rig's size and floor from the sheets: { scale: what the rig's lengths are to be multiplied by, floor: { up,
// height: the main camera's above it } or null, used: the sheets that count, floorSheets: those the floor lies on,
// places: each sheet's corners in the rig, once sized }.
// Tied sheets kept their printed size in the fit, so they leave the size as it is; a sheet one camera sees gives it
// from that camera's height above it against its height above `ground` (the floor the person stood on). The floor is
// the floor sheet the most cameras see and every sheet level with it
export function groundOf(cams, seen, ground) {
  const facesOf = (cs) => Object.entries(seen).map(([id, views]) => {
    if (views.length > 1) { const sheet = placedSheet(cs, views); return sheet && { id: +id, sheet, cameras: views.length }; }
    const one = sheetIn(cs[views[0].k], views[0].corners);
    return one && { id: +id, sheet: compose(inverse(cs[views[0].k]), one.place), cameras: 1, k: views[0].k, inCamera: one.place };
  }).filter(Boolean);
  let faces = facesOf(cams), scaleBy = 1;
  if (!faces.some((f) => f.cameras > 1)) {
    if (!ground) return { scale: 1, floor: null, used: [], floorSheets: [] };
    const ratios = faces.filter((f) => angle(faceOf(f.sheet).up, ground.up) < 2 * LEVEL).map((f) => {
      const normal = f.inCamera.R.map((row) => row[2]), metric = Math.abs(dot(normal, f.inCamera.t)), C = centreOfCam(cams[f.k]);
      return metric / (dot(ground.up, C) + ground.height);
    });
    const typical = median(ratios), agree = ratios.filter((r) => Math.abs(r / typical - 1) < 0.05);
    if (agree.length) { scaleBy = agree.reduce((a, v) => a + v) / agree.length; faces = facesOf(cams.map((c) => ({ ...c, t: scale(c.t, scaleBy) }))); }
    else faces = [];
  }
  if (!faces.length) return { scale: 1, floor: null, used: [], floorSheets: [] };
  const C0 = centreOfCam(cams[0]), planes = faces.map((f) => { const { up, at } = faceOf(f.sheet); return { ...f, up, height: dot(up, sub(scale(C0, scaleBy), at)) }; });
  const places = faces.map((f) => ({ id: f.id, corners: MODEL.map((X) => apply(f.sheet, X).map((v) => +v.toFixed(4))) }));
  // (a sheet lies on the floor when it lies near level with the feet's floor, or, with no feet, faces up as the main
  // camera stands; sheets taped upright give size and places, and the floor is the feet's)
  const lying = planes.filter((p) => (ground ? angle(p.up, ground.up) < FLAT : angle(p.up, [0, -1, 0]) < 45));
  const first = [...lying].sort((a, b) => b.cameras - a.cameras || a.id - b.id)[0];
  if (!first) return { scale: scaleBy, floor: null, used: faces.map((f) => f.id), floorSheets: [], places };
  const level = lying.filter((p) => angle(p.up, first.up) < LEVEL && Math.abs(p.height - first.height) < STEP), weight = level.reduce((a, p) => a + p.cameras, 0);
  const up = unit(level.reduce((a, p) => add(a, scale(p.up, p.cameras)), [0, 0, 0])), height = level.reduce((a, p) => a + p.height * p.cameras, 0) / weight;
  return { scale: scaleBy, floor: { up, height }, used: faces.map((f) => f.id), floorSheets: level.map((p) => p.id), places };
}
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI;
const centreOfCam = (cam) => scale(mulv(transpose(cam.R), cam.t), -1);
