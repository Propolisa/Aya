// The draw prep's layout (draw.js): its own tables packed as the store's are (layout.js), into DF (f32), DI (i32) and DO
// (the drawn vertices, two vec4 each), beside the store's F, whose points it reads. drawTables builds them for the parts
// drawn; drawRunner runs the kernels on the CPU over a store's W.
import { drawEase, drawPrep } from "./draw.js";

/** The store's fields it reads (in F): a point's solved place, its skinned place and skinned normal, and both places as the step before ended. */
export const DRAW_STORE = ["x", "target", "normal", "xWas", "targetWas"];

/** [name, array, table, width]: tables are vertices (every part's, in order), parts and the ring. */
export const DRAW_FIELDS = [
  ["drawPin", "DF", "vertices", 1],
  ["drawLift", "DF", "vertices", 1],
  ["drawOut", "DF", "vertices", 1],
  ["drawFace", "DF", "vertices", 1],
  ["partShare", "DF", "parts", 1],
  ["partAim", "DF", "parts", 1],
  ["partSign", "DF", "parts", 1],
  ["partThick", "DF", "parts", 1],
  ["drawPoint", "DI", "vertices", 1],
  ["drawPart", "DI", "vertices", 1],
  ["ringStart", "DI", "verticesPlusOne", 1],
  ["ringPoint", "DI", "ring", 1],
  ["draw", "DO", "vertices", 8],
];
export const DRAW_KERNELS = ["drawEase", "drawPrep"];
// (drawAlpha: how far from the step before to the last it is drawn)
export const DRAW_SCALARS = [["drawDt", "f32"], ["drawAlpha", "f32"]];
// (count first, where an engine writes it; colourOffset, 0, as every GLSL pass has it)
export const DRAW_DISPATCH = [["count", "i32"], ["colourOffset", "i32"]];
/** The compiler's store for the draw prep: the store's fields it reads (in F), then its own. */
export const DRAW_COMPILE = {
  buffers: { F: "f32", DF: "f32", DI: "i32", DO: "f32" },
  fields: [...DRAW_STORE.map((name) => [name, "F"]), ...DRAW_FIELDS.map(([name, array]) => [name, array])],
  scalars: DRAW_SCALARS,
  dispatch: DRAW_DISPATCH,
};
// (texels a row of the drawn vertices as a texture, two a vertex: vertex v at (2v % 2048, 2v / 2048) and the next)
export const DRAW_TEXELS = 2048;

const rowsOf = (table, n) =>
  ({ vertices: n.vertices, verticesPlusOne: n.vertices + 1, parts: n.parts, ring: n.ring })[table];

/** Offsets and sizes for counts n ({ vertices, parts, ring }). */
export function drawLayoutOf(n) {
  const size = { DF: 0, DI: 0, DO: 0 },
    offsets = {};
  for (const [name, array, table, width] of DRAW_FIELDS) {
    offsets[name] = size[array];
    size[array] += Math.max(1, rowsOf(table, n) * width);
  }
  return { offsets, size, counts: n };
}

/**
 * The draw tables of parts, each { points: a store point a vertex, pins: 0 to 1 a vertex, triangles: vertex indices,
 * sign: 1, or -1 for a mirrored part, share, aim, and drawn solid thick (m), lifts, outs and faces a vertex (draw.js) and
 * rings (ringsOf's, where an edge is not the triangles' own) }: { layout, arrays, bases (each part's first vertex) }.
 */
export function drawTables(parts) {
  const vertices = parts.reduce((s, p) => s + p.points.length, 0);
  const rings = parts.map((p) => p.rings ?? ringsOf(p));
  const ring = rings.reduce((s, r) => s + r.at[r.at.length - 1], 0);
  const layout = drawLayoutOf({ vertices, parts: parts.length, ring });
  const arrays = {
    DF: new Float32Array(layout.size.DF),
    DI: new Int32Array(layout.size.DI),
    DO: new Float32Array(layout.size.DO),
  };
  const { offsets: o } = layout,
    bases = [];
  let base = 0,
    at = 0;
  parts.forEach((part, k) => {
    bases.push(base);
    arrays.DF[o.partShare + k] = part.share ?? 0;
    arrays.DF[o.partAim + k] = part.aim ?? 1;
    arrays.DF[o.partSign + k] = part.sign ?? 1;
    arrays.DF[o.partThick + k] = part.thick ?? 0;
    const r = rings[k];
    for (let v = 0; v < part.points.length; v++) {
      arrays.DF[o.drawPin + base + v] = part.pins[v];
      arrays.DF[o.drawLift + base + v] = part.lifts?.[v] ?? 0;
      arrays.DF[o.drawOut + base + v] = part.outs?.[v] ?? 0;
      arrays.DF[o.drawFace + base + v] = part.faces?.[v] ?? 1;
      arrays.DI[o.drawPoint + base + v] = part.points[v];
      arrays.DI[o.drawPart + base + v] = k;
      arrays.DI[o.ringStart + base + v] = at + r.at[v];
    }
    for (let q = 0; q < r.corners.length; q++) arrays.DI[o.ringPoint + at + q] = part.points[r.corners[q]];
    base += part.points.length;
    at += r.at[r.at.length - 1];
  });
  arrays.DI[o.ringStart + vertices] = at;
  return { layout, arrays, bases };
}

// each vertex's ring: the other two corners of every triangle about its point (welded vertices share it), in winding
export function ringsOf({ points, triangles }) {
  const byPoint = new Map();
  for (let t = 0; t < triangles.length; t += 3)
    for (let c = 0; c < 3; c++) {
      const p = points[triangles[t + c]];
      if (!byPoint.has(p)) byPoint.set(p, []);
      byPoint.get(p).push(triangles[t + ((c + 1) % 3)], triangles[t + ((c + 2) % 3)]);
    }
  const at = [0],
    corners = [];
  for (let v = 0; v < points.length; v++) {
    corners.push(...(byPoint.get(points[v]) ?? []));
    at.push(corners.length);
  }
  return { at, corners };
}

/** The draw prep on the CPU over a store's W: run(dt) eases every part (unless ease is false) and fills arrays.DO. */
export function drawRunner(storeW, { layout, arrays }) {
  const views = Object.fromEntries(
    DRAW_FIELDS.map(([name, array, table, width]) => [
      name,
      arrays[array].subarray(layout.offsets[name], layout.offsets[name] + rowsOf(table, layout.counts) * width),
    ]),
  );
  const W = { ...Object.fromEntries(DRAW_STORE.map((name) => [name, storeW[name]])), ...views, drawDt: 0, drawAlpha: 1, count: 0 };
  return {
    W,
    run(dt, ease = true) {
      W.drawDt = dt;
      if (ease) for (let n = 0; n < layout.counts.parts; n++) drawEase(n, W);
      for (let v = 0; v < layout.counts.vertices; v++) drawPrep(v, W);
    },
  };
}
