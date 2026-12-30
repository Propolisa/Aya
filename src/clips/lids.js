// Eyelids shut by turning about their eyeball's middle, as a lid slides over the eye. Each lid's edge is one arc, seen from ahead, hung from
// the eye's corners: shutting, an expression or a look changes only how far it bows, its shape going to the one the two
// lids meet on, so it flattens and bows the other way without a dip. The lid's skin turns less with how far it lies from
// the edge and off the eye, and never nearer the eye's surface (its cornea's bulge too) than at rest.
// Lashes and anything else on a lid turn with the skin they sit on.
import { BLINK } from './gnm-face.js';
import { SEAMS, cageFrame, inverse3, qrot, seamSides } from './face-cage.js';

// (how far, in radians about the ball, the turn fades past each lid's
// margin; how far off the eye past its margins', in balls' radii, it fades; how near a lash must sit to a lid's skin to turn with it, face
// sizes; the eye's surface kept in cells this wide, radians; columns this wide and skin this near the eye taken for its
// margins, balls' radii; how open an end of them may be and count as shut, radians)
const FOLD = [1, 0.5], OFF = 0.35, NEAR = 0.06, CELL = 0.06, COLUMNS = [0.15, 0.2, 0.3, 0.45], SHUT = 0.035;
// (how far each lid, upper and lower, follows the eye as it looks up or down: the upper lid's levator tracks it nearly whole)
const FOLLOW = [0.9, 0.4];
// (how far a lid's edge stands off the eye, of its radius: about 3 mm with its lashes' roots)
const THICK = 0.25;
// d turned by angle a about unit axis k (Rodrigues)
function turned(d, k, a) {
  const cos = Math.cos(a), sin = Math.sin(a), kd = k[0] * d[0] + k[1] * d[1] + k[2] * d[2], x = [k[1] * d[2] - k[2] * d[1], k[2] * d[0] - k[0] * d[2], k[0] * d[1] - k[1] * d[0]];
  return [0, 1, 2].map((i) => d[i] * cos + x[i] * sin + k[i] * kd * (1 - cos));
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cellOf = (d) => [Math.round(Math.atan2(d[1], d[2]) / CELL), Math.round(Math.atan2(d[0], d[2]) / CELL)];
// (how far the eye's surface lies from its middle toward d: its ball, or its cornea's bulge in the cells about it)
function surfaceAt({ cells, radius }, d) {
  if (d[2] <= 0) return radius;
  const [a, b] = cellOf(d); let r = radius;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) r = Math.max(r, cells.get(`${a + i},${b + j}`) ?? 0);
  return r;
}

// a line's height at x (its points by x, held past its ends), and the cubic through a line's ends nearest its points
function heightOn(line, x) {
  const i = line.findIndex(([at]) => at > x); if (i < 1) return line.at(i)[1];
  const [[x0, y0], [x1, y1]] = [line[i - 1], line[i]]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
// how far a line bows from the chord through its ends, and how much more toward one end (least squares), by its share across
const bowOf = (u) => u * (1 - u);
function bowed(line) {
  const [[x0, y0], [x1, y1]] = [line[0], line.at(-1)], sums = [0, 0, 0, 0, 0];
  for (const [x, y] of line) { const u = (x - x0) / (x1 - x0), b = bowOf(u), k = b * (2 * u - 1), r = y - y0 - (y1 - y0) * u; [b * b, b * k, k * k, b * r, k * r].forEach((v, i) => (sums[i] += v)); }
  const [bb, bk, kk, br, kr] = sums, det = bb * kk - bk * bk;
  return det > 1e-12 ? [(br * kk - kr * bk) / det, (kr * bb - br * bk) / det] : [bb ? br / bb : 0, 0];
}

// Each mesh's lids ({ mesh, eyes: [{ centre, verts, goes, keep }] }: each eye's ball middle in the mesh's own space, each
// of its vertices' place across it and how it goes with its lid (withLid), and how far off the eye's surface it keeps;
// the skin's (own) also its lids' margins (rims: lower, upper, its points across the eye))
// for a cage on its meshes ({ mesh, rest, geom, into }), the skin the one whose eyes are found
export function lidsOf(cage, type, meshes) {
  const f = cageFrame(cage, type), back = [f.q[0], -f.q[1], -f.q[2], -f.q[3]], across = qrot(f.q, [1, 0, 0]), up = qrot(f.q, [0, 1, 0]);
  const flatOf = (p) => qrot(back, [0, 1, 2].map((k) => p[k] - f.centre[k])).map((u) => u / f.size), at = (a, v) => [a[3 * v], a[3 * v + 1], a[3 * v + 2]];
  const skin = meshes.map((m) => ({ m, ...seamSides(cage, m.rest, type, m.mesh.metadata?.ownIndices ?? m.mesh.getIndices()) })).find((s) => s.sides.some((d) => d.eye));
  if (!skin) return [];
  const flat = Array.from({ length: skin.m.rest.length / 3 }, (_, v) => flatOf(at(skin.m.rest, v)));
  const eyes = SEAMS.flatMap((seam, s) => (seam.lid && skin.sides[s].eye ? [{ seam, eye: skin.sides[s].eye }] : [])).map(({ seam, eye }) => {
    const c = eye.centre, from = (p) => p.map((x, k) => x - c[k]), angle = (p) => Math.atan2(p[1] - c[1], p[2] - c[2]);
    // (the eye's surface: its ball's farthest point toward each way ahead)
    const surface = { cells: new Map(), radius: eye.radius };
    for (const v of eye.balled) { const d = from(flat[v]); if (d[2] > 0) { const k = cellOf(d).join(), r = Math.hypot(...d); if (!(surface.cells.get(k) >= r)) surface.cells.set(k, r); } }
    const off = (p) => { const d = from(p); return Math.hypot(...d) - surfaceAt(surface, d); };
    // (each lid's margins: in each column across the eye, its skin lying on the ball nearest its opening's middle, above
    // and below; the middle where the eye looks out, its visible cap's middle, then each column's from the one before
    // going out to the corners, as the lids meet there)
    const tip = angle([0, 1, 2].map((k) => eye.balled.reduce((a, v) => a + flat[v][k], 0) / eye.balled.length));
    const marginsBy = (width) => {
      const lying = new Map(), margins = new Map(), column = (p) => Math.round((p[0] - c[0]) / width);
      flat.forEach((p, v) => { const o = Math.hypot(...from(p)) - eye.radius; if (!skin.loose[v] && o > -width / 2 && o < width) { const k = column(p); lying.set(k, [...(lying.get(k) ?? []), [angle(p), v]]); } });
      for (const step of [1, -1]) for (let k = step > 0 ? 0 : -1, mid = tip; lying.has(k); k += step) {
        let lo = null, up = null; for (const [a, v] of lying.get(k)) { if (a < mid && (!lo || a > lo[0])) lo = [a, v]; if (a >= mid && (!up || a < up[0])) up = [a, v]; }
        if (!lo || !up) break; margins.set(k, [lo[0], up[0], lo[1], up[1]]); mid = (lo[0] + up[0]) / 2;
      }
      return margins;
    };
    // (the narrowest columns the lids' points fill across most of the eye, as a coarse skin has few)
    const [width, margins] = COLUMNS.map((w) => [w * eye.radius, marginsBy(w * eye.radius)]).find(([w, m]) => m.size * w > eye.radius) ?? [COLUMNS[0] * eye.radius, new Map()];
    // (a column with no point on the edge itself left out: past both its neighbours, away from the other lid)
    const edged = ([, m], i, all) => !all[i - 1] || !all[i + 1] || [-1, 1].every((side, j) => side * m[j] - Math.max(side * all[i - 1][1][j], side * all[i + 1][1][j]) < SHUT);
    const line = [...margins].sort((a, b) => a[0] - b[0]).filter(edged);
    // (each lid's margin through its own skin's points, and the curve the two meet on, through the eye's corners)
    const rows = (j, f) => line.map(([, m]) => flat[m[j + 2]]).map((p) => [p[0], f(p[1] - c[1], p[2] - c[2])]).sort((a, b) => a[0] - b[0]), [lower, upper] = [0, 1].map((j) => rows(j, Math.atan2)), [low, high] = [0, 1].map((j) => rows(j, (y) => y));
    const [from0, to0] = [lower[0], lower.at(-1)].map((p) => p?.[0]), gapAt = (x) => heightOn(high, x) - heightOn(low, x), acrossAt = (x) => Math.min(1, Math.max(0, (x - from0) / (to0 - from0)));
    // (each edge as its ends and its bow, with its own shape for a bow of one; the shape they meet in, the lower lid's
    // smoothed)
    const edges = [low, high].map((edge, j) => {
      const ends = [edge[0]?.[1], edge.at(-1)?.[1]], [bow, skew] = edge.length > 2 ? bowed(edge) : [0, 0];
      return { edge, high: (x) => heightOn([lower, upper][j], x), reach: rows(j, Math.hypot), ends, bow, skew, shape: (x) => { const u = acrossAt(x); return bow ? (heightOn(edge, x) - ends[0] - (ends[1] - ends[0]) * u) / bow : bowOf(u); } };
    });
    const lean = edges[0].bow ? Math.max(-0.8, Math.min(0.8, edges[0].skew / edges[0].bow)) : 0, meeting = (x) => { const u = acrossAt(x); return bowOf(u) * (1 + lean * (2 * u - 1)); };
    // (a point's place across the eye, how much it goes with its lid, fading past the eye's corners too, which, and its
    // turn against that lid's edge's, moving as far)
    const withLid = (p) => {
      const x = p[0]; if (!line.length) return [x, 0, 0, 0];
      const d = heightOn(lower, x), u = Math.max(d, heightOn(upper, x)), a = angle(p), isUp = a > (u + d) / 2 ? 1 : 0;
      return [x, (1 - smooth(0, OFF * eye.radius, Math.max(from0 - x, x - to0))) * (1 - smooth(0, FOLD[1 - isUp], isUp ? a - u : d - a)) * (1 - smooth(width, width + OFF * eye.radius, off(p))), isUp, Math.min(1, heightOn(edges[isUp].reach, x) / Math.hypot(p[1] - c[1], p[2] - c[2]))];
    };
    // (each lid's margin across the eye, its skin's points: lower, upper; where they lie and how open the eye is there)
    const rims = line.length ? [2, 3].map((j) => line.map(([, m]) => m[j])) : [], corners = [seam.upper[0], seam.upper.at(-1)].map((i) => type.from[i]).sort((a, b) => flatOf(cage[a])[0] - flatOf(cage[b])[0]), shared = { rims, corners, at: line.map(([k]) => c[0] + k * width), gaps: line.map(([, m]) => flat[m[3]][1] - flat[m[2]][1]), radius: eye.radius, middle: c[0], edges, meeting, acrossAt };
    return { shared, c, surface, off, ball: Int32Array.from(eye.balled), goes: flat.map((p, v) => (skin.loose[v] ? [p[0], 0, 0, 0] : withLid(p))) };
  });
  return meshes.map((m) => {
    const inv = m.into && inverse3(Array.from(m.into)); if (!inv) return null;
    // (where the model's space lies in the mesh's own: its points' middles, turned by `into`)
    const count = m.rest.length / 3, mean = (a) => [0, 1, 2].map((k) => { let t = 0; for (let v = 0; v < count; v++) t += a[3 * v + k]; return t / count; }), mr = mean(m.rest), mg = mean(m.geom);
    const own = m === skin.m, points = own ? flat : Array.from({ length: count }, (_, v) => flatOf(at(m.rest, v)));
    const out = eyes.map(({ shared, c, surface, off, ball, goes }) => {
      const verts = [], along = [], keep = [], lid = own ? null : goes.reduce((a, g, v) => (g[1] && a.push(v), a), []);
      points.forEach((p, u) => {
        let w = own && goes[u][1] ? u : -1;
        if (!own) { let bd = NEAR; for (const v of lid) { const d = Math.hypot(p[0] - flat[v][0], p[1] - flat[v][1], p[2] - flat[v][2]); if (d < bd) { bd = d; w = v; } } }
        if (w >= 0) { verts.push(u); along.push(goes[w]); keep.push(off(p)); }
      });
      const k = qrot(f.q, c.map((y) => y * f.size)).map((v, i) => v + f.centre[i] - mr[i]);
      const centre = [0, 1, 2].map((r) => mg[r] + m.into[3 * r] * k[0] + m.into[3 * r + 1] * k[1] + m.into[3 * r + 2] * k[2]);
      return { centre, surface, shared, verts: Int32Array.from(verts), goes: along, keep: Float32Array.from(keep), ...(own && { ball }) };
    });
    return { mesh: m, eyes: out, across, up, back, size: f.size, inv, own, mr, mg };
  }).filter((l) => l?.eyes.some((e) => e.verts.length));
}

// a point of a mesh about an eye's middle, on the face's axes (a: the mesh's positions), and how high it lies, radians
function placeAbout({ inv, back }, { centre }, a, v) {
  const g = [0, 1, 2].map((k) => a[3 * v + k] - centre[k]);
  return qrot(back, [0, 1, 2].map((r) => inv[3 * r] * g[0] + inv[3 * r + 1] * g[1] + inv[3 * r + 2] * g[2]));
}
export function heightAbout(l, eye, a, v) { const q = placeAbout(l, eye, a, v); return Math.atan2(q[1], q[2]); }
// How far an eye's lids turn up at x across it as played, by lid (0 lower, 1 upper), their corners going as the face
// cage's do (moves: canonical, eye widths). `seen`: how shut the eye is (0 as at rest, 1 shut, below 0 wider) and how much
// further its lower lid rose than a blink's; without, as the expression leaves the skin (out) and the look takes it
function turnsOf(l, eye, seen, pitch, out, moves) {
  const { rims, at, gaps, radius, edges, meeting, acrossAt } = eye.shared, height = (a) => rims.map((rim) => Array.from(rim, (v) => placeAbout(l, eye, a, v)[1] / l.size)), sum = (f) => gaps.reduce((t, _, i) => t + f(i), 0);
  if (!gaps.length) return () => 0;
  const mix = (a, b, k) => a + (b - a) * k, [from, to] = eye.shared.corners.map((k) => moves[3 * k + 1]), hung = (u) => mix(from, to, u), open = edges[1].bow - edges[0].bow;
  let [shut, lift] = seen ?? [];
  if (!seen) {
    const rest = (eye.shared.rest ??= height(l.mesh.geom)), now = height(out), bows = at.map((x) => bowOf(acrossAt(x)));
    const [lower, upper] = [0, 1].map((j) => (sum((i) => bows[i] * (now[j][i] - rest[j][i] - hung(acrossAt(at[i])))) / sum((i) => bows[i] ** 2) + (radius * pitch * FOLLOW[1 - j]) / bowOf(0.5)) / open);
    shut = lower - upper; lift = lower - BLINK * shut;
  }
  const t = Math.min(1, Math.max(0, shut)), rise = BLINK * shut + lift, bow = [edges[0].bow + rise * open, edges[1].bow + (rise - shut) * open];
  // (and `at`: how high that lid's edge then lies at x, radians)
  const turns = (lid, x) => {
    const { edge, reach, ends, shape } = edges[lid], u = acrossAt(x), turn = (y) => Math.asin(Math.max(-1, Math.min(1, y / heightOn(reach, x))));
    const chord = [0, 1].map((i) => mix(ends[i], mix(edges[0].ends[i], edges[1].ends[i], BLINK), t));
    return turn(mix(...chord, u) + hung(u) + bow[lid] * mix(shape(x), meeting(x), t)) - turn(heightOn(edge, x));
  };
  return Object.assign(turns, { at: (lid, x) => edges[lid].high(x) + turns(lid, x) });
}

// How much of the light reaching an eye's surface at rest still does at each of its points, between lids standing THICK
// off it as walls beside a slit (each open to the light by the sine of its angle)
function shadeBall(l, eye, out, shade) {
  const { shared, ball } = eye, { radius, turns } = shared, wall = (d) => (d > 0 ? d / Math.hypot(d, THICK) : 0);
  const lit = (a, at) => (v) => { const q = placeAbout(l, eye, a, v), x = q[0] / l.size + shared.middle, h = Math.atan2(q[1], q[2]); return wall(at(1, x) - h) + wall(h - at(0, x)); };
  const before = (eye.lit ??= Float32Array.from(ball, lit(l.mesh.geom, (lid, x) => shared.edges[lid].high(x)))), now = lit(out, turns.at);
  ball.forEach((v, i) => { shade[v] = before[i] ? Math.min(1, now(v) / before[i]) : 1; });
}

// A mesh's lids turned (out: its positions, its own space) for how shut each eye is (`shut`: each eye's, then each lower lid's lift, as shutOf has them) and
// where the eyes look (`gaze`, pitch and yaw in the head, radians): each eyeball turned that way about its middle, its
// lids following it up and down; the skin's (own) setting how far, and how lit its eyeballs are (l.shade, by point)
export function turnLids(l, shut, out, moves, gaze = null) {
  const { mesh: { into, geom }, eyes, across: k, up, back, size, inv, own } = l, [pitch, yaw] = gaze ?? [0, 0];
  const local = (a, v, centre) => { const g = [0, 1, 2].map((i) => a[v + i] - centre[i]); return [0, 1, 2].map((r) => inv[3 * r] * g[0] + inv[3 * r + 1] * g[1] + inv[3 * r + 2] * g[2]); };
  const put = (v, centre, r) => { for (let i = 0; i < 3; i++) out[v + i] = centre[i] + into[3 * i] * r[0] + into[3 * i + 1] * r[1] + into[3 * i + 2] * r[2]; };
  // (the eye's surface where it has turned to: a point's way turned back by the gaze, about the face's axes)
  const unlooked = (q) => turned(turned(q, [0, 1, 0], -yaw), [1, 0, 0], -pitch);
  eyes.forEach((eye, e) => {
    const { centre, surface, verts, goes, keep, shared, ball } = eye;
    if (own) shared.turns = turnsOf(l, eye, shut && [shut[e], shut[2 + e] ?? 0], pitch, out, moves);
    const rest = (eye.rest ??= Float32Array.from(verts, (v) => heightAbout(l, eye, geom, v)));
    if (ball) for (const b of ball) put(3 * b, centre, turned(turned(local(geom, 3 * b, centre), k, pitch), up, yaw));
    if (ball && shared.gaps.length) shadeBall(l, eye, out, l.shade ??= new Float32Array(out.length / 3).fill(1));
    for (let j = 0; j < verts.length; j++) {
      // (from where the cage has moved it to where its margin's turn puts it)
      const [x, share, lid, near] = goes[j], a = share * (heightAbout(l, eye, out, verts[j]) - rest[j] - near * shared.turns(lid, x)), v = 3 * verts[j];
      let r = turned(local(out, v, centre), k, a);
      // (a point off the eye's surface at rest kept off it by as much, as far as it goes with its lid)
      const q = qrot(back, r).map((u) => u / size), need = keep[j] >= 0 ? surfaceAt(surface, unlooked(q)) : 0, len = Math.hypot(...q);
      const sunk = need && len < need + keep[j] - 1e-5;
      if (sunk) r = r.map((u) => u * (1 + share * ((need + keep[j]) / len - 1)));
      if (sunk || Math.abs(a) > 1e-6) put(v, centre, r);
    }
  });
}
