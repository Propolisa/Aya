// A sheet of cloth drawn as thick as its Fabric is, as Blender's Solidify does: the simulated sheet stays one layer, and
// its drawn part is given an outer side, an inner side as far in from its openings as is seen (SEEN), and a rounded edge
// between them. A mesh says how many `layers` of its fabric each vertex is (worn.js): a band of two stands twice as thick,
// outward, and rounds down onto the cloth it is knitted to. Each drawn vertex is a mesh vertex standing off its particle by
// lifts and outs in fabric thicknesses, facing `faces` of the normal (avbd/draw.js); the store's draw prep and standOff
// (where the host draws) place it. Plain arrays, no engine.
const SEEN = 0.08, INNER = -0.5, UV_THICK = 0.003;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// how many layers a triangle is: its thinnest corner's (the row a band is knitted on by is each side's own)
export const layersOf = ({ indices, layers }, t) => (layers?.length ? Math.min(layers[indices[3 * t]], layers[indices[3 * t + 1]], layers[indices[3 * t + 2]]) : 1);
// a rounded edge from its outer side to `turn` round it, about `centre` off the sheet: [lift, out, face, the way along it]
const round = (centre, radius, turn, steps) => Array.from({ length: steps + 1 }, (_, k) => { const a = (turn * k) / steps; return [centre + radius * Math.cos(a), radius * Math.sin(a), Math.cos(a), a * radius]; });

/** The solid's drawing over an asset's (asset.js drawing): { vertices (each drawn one's mesh vertex), triangles (of drawn vertices), uvs, lifts, outs, faces, rings } */
export function solidDrawing(mesh, { vertexParticle, triangles: taken }) {
  const { positions, indices, uvs } = mesh, P = (v) => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]], of = (v) => vertexParticle[v], corners = (t) => [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
  const out = { vertices: [], triangles: [], uvs: uvs ? [] : null, lifts: [], outs: [], faces: [], open: [] }, made = new Map();
  const vertex = (v, [lift, past, face], uv, open) => { out.vertices.push(v); out.uvs?.push(...(uv ?? [uvs[2 * v], uvs[2 * v + 1]])); out.lifts.push(lift); out.outs.push(past); out.faces.push(face); out.open.push(open); return out.vertices.length - 1; };
  const shared = (v, stand, open) => { const key = `${v} ${stand[0]} ${stand[2]}`; if (!made.has(key)) made.set(key, vertex(v, stand, null, open)); return made.get(key); };
  // (each edge by its two particles: its triangles, each with its own way along it)
  const edges = new Map(), whole = (t) => new Set(corners(t).map(of)).size === 3;
  for (const t of taken) if (whole(t)) corners(t).forEach((u, k, c) => { const v = c[(k + 1) % 3], key = Math.min(of(u), of(v)) + ' ' + Math.max(of(u), of(v)), e = { u, v, w: c[(k + 2) % 3], layers: layersOf(mesh, t) }; if (edges.has(key)) edges.get(key).push(e); else edges.set(key, [e]); });
  const rolled = [];
  for (const sides of edges.values()) {
    const [thick, thin] = sides.sort((a, b) => b.layers - a.layers);
    if (!thin) rolled.push([thick, round(thick.layers / 2 + INNER, thick.layers / 2, Math.PI, thick.layers > 1 ? 5 : 3)]);
    else if (thick.layers > thin.layers) rolled.push([thick, [...round(thin.layers + INNER, thick.layers - thin.layers, Math.PI / 2, 3), [INNER, thick.layers - thin.layers, 0, 2 * (thick.layers - thin.layers)]]]);
  }
  for (const t of taken) { const l = layersOf(mesh, t); out.triangles.push(...corners(t).map((v) => shared(v, [l + INNER, 0, 1], l))); }
  for (const [{ u, v, w, layers }, profile] of rolled) {
    // (its UVs run on past the edge at the rate they reach it)
    const along = sub(P(v), P(u)), side = sub(P(w), P(u)), s = dot(side, along) / dot(along, along), back = Math.hypot(...sub(side, along.map((x) => x * s))), rate = uvs && [0, 1].map((e) => (uvs[2 * u + e] + s * (uvs[2 * v + e] - uvs[2 * u + e]) - uvs[2 * w + e]) / back);
    const rows = profile.map((stand) => [u, v].map((c) => vertex(c, stand, uvs && [0, 1].map((e) => uvs[2 * c + e] + rate[e] * stand[3] * UV_THICK), layers)));
    for (let k = 0; k + 1 < rows.length; k++) { const [a, b] = rows[k], [c, d] = rows[k + 1]; out.triangles.push(b, a, c, b, c, d); }
  }
  const seen = withinSeen(rolled.filter(([, profile]) => profile.at(-1)[2] < 0).flatMap(([{ u, v }]) => [u, v]), edges, of, P);
  for (const t of taken) if (whole(t) && corners(t).some((v) => seen.has(of(v)))) { const [a, b, c] = corners(t).map((v) => shared(v, [INNER, 0, -1], 1)); out.triangles.push(a, c, b); }
  const { open, ...drawing } = out;
  return { ...drawing, rings: ringsOf(Array.from(taken.filter(whole), (t) => ({ at: corners(t).map(of), layers: layersOf(mesh, t) })), out.vertices.map(of), open) };
}
// the particles within SEEN of a rim (its mesh vertices), along the cloth's edges
function withinSeen(rim, edges, of, P) {
  const near = new Map(), link = (a, b, l) => (near.get(a) ?? near.set(a, []).get(a)).push([b, l]), far = new Map(rim.map((v) => [of(v), 0])), queue = [...far.keys()];
  for (const [{ u, v }] of edges.values()) { const l = Math.hypot(...sub(P(u), P(v))); link(of(u), of(v), l); link(of(v), of(u), l); }
  while (queue.length) { const a = queue.shift(); for (const [b, l] of near.get(a) ?? []) { const d = far.get(a) + l; if (d < (far.get(b) ?? SEEN) - 1e-9) { far.set(b, d); queue.push(b); } } }
  return far;
}
// each drawn vertex's ring: the other corners (as drawn vertices) of the triangles about its particle at least as many
// layers as `open` says, so a band's own edge is open where it is knitted on
function ringsOf(triangles, particles, open) {
  const about = new Map(), first = new Map(), at = [0], corners = [];
  for (const { at: c, layers } of triangles) c.forEach((p, k) => (about.get(p) ?? about.set(p, []).get(p)).push([layers, c[(k + 1) % 3], c[(k + 2) % 3]]));
  particles.forEach((p, k) => { if (!first.has(p)) first.set(p, k); });
  particles.forEach((p, k) => { for (const [layers, b, c] of about.get(p) ?? []) if (layers >= open[k]) corners.push(first.get(b), first.get(c)); at.push(corners.length); });
  return { at, corners };
}

// ---- the same where the host draws (stack.js drawRegion), as avbd/draw.js does it
/** Each drawn vertex's way from its ring over the particles as `drawn`: its unit normal in the triangles' winding, and along its open edge */
export function ringsNow({ rings }, particles, drawn) {
  const normals = new Float64Array(3 * particles.length), edges = new Float64Array(3 * particles.length);
  for (let k = 0, o = 0; k < particles.length; k++, o += 3) {
    const p = 3 * particles[k], n = [0, 0, 0];
    for (let r = rings.at[k]; r < rings.at[k + 1]; r += 2) {
      const [b, c] = [3 * particles[rings.corners[r]], 3 * particles[rings.corners[r + 1]]], u = [0, 1, 2].map((e) => drawn[b + e] - drawn[p + e]), w = [0, 1, 2].map((e) => drawn[c + e] - drawn[p + e]), g = cross(u, w);
      for (let e = 0; e < 3; e++) { n[e] += g[e]; edges[o + e] += w[e] - u[e]; }
    }
    const l = Math.sqrt(dot(n, n)) || 1;
    for (let e = 0; e < 3; e++) normals[o + e] = n[e] / l;
  }
  return { normals, edges };
}
/** how far out past each of `count` particles its cloth is drawn `thick` (m), or null for a sheet drawn as thin as it is */
export function standsOf(drawing, count, thick) {
  if (!drawing?.solid) return null;
  const out = new Float32Array(count), { solid: { lifts }, vertices, vertexParticle } = drawing;
  vertices.forEach((v, k) => { const p = vertexParticle[v]; out[p] = Math.max(out[p], thick * lifts[k]); });
  return out;
}
/** positions, on the sheet, and their outward normals stood off it by `thick` (m) */
export function standOff({ lifts, outs, faces }, edges, thick, sign, positions, normals) {
  for (let k = 0, o = 0; k < lifts.length; k++, o += 3) {
    const n = [normals[o], normals[o + 1], normals[o + 2]], g = cross(n, [edges[o], edges[o + 1], edges[o + 2]]), l = (Math.sqrt(dot(g, g)) || 1) * sign, turned = Math.sqrt(Math.max(0, 1 - faces[k] * faces[k]));
    for (let c = 0; c < 3; c++) { positions[o + c] += thick * (n[c] * lifts[k] + (g[c] / l) * outs[k]); normals[o + c] = n[c] * faces[k] + (g[c] / l) * turned; }
  }
}
