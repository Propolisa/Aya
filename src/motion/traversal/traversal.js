// The traversal map (navigation.md Traversal map): the world read as a game's navigation reads it, labelled just in
// time and kept. The ground is sampled on a CELL m grid in CHUNK-cell chunks, each made the first time anything asks
// for one of its cells (as navmesh tiles are built on demand); neighbouring cells within STEP of each other are walked
// between. Where they are not, the edge is labelled from its shape, as traversal systems label ledges (Unreal's
// traversable ledges, Recast's generated jump links): scanning on along the way gives the rise, the top's depth and the
// ground beyond, which make it a vault, a climb onto, a climb, a drop or a wall (events.js traversal), and a link from
// the cell before it to where the move lands. A link exists only where the motion library has a move that fits it
// (the action's coverage), and markup decides over the labelling: tags on a box, zones, and links laid by hand.
import { STEP } from '../synth.js';
import { TRAVERSAL, travelOf, GAP_LAND } from './kinds.js';

export const CELL = 0.25;
const CHUNK = 32, OFF = 2048, SPAN = 4096, DEEP = 2.5, SAME = 0.1, LAND = 0.5, DROP_MOST = 4, FINE = 0.02;
// (a gap: the ground falling GAP.under m or more at the edge, and footing again within GAP.most m, no more than GAP.fall
// below nor GAP.rise above)
const GAP = { under: 0.6, most: 4, fall: 1.6, rise: 1 };
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const KINDS = ['vault', 'onto', 'climb', 'down', 'gap'];
export const cellOf = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];
export const centre = (i, j) => [(i + 0.5) * CELL, (j + 0.5) * CELL];
export const keyOf = (i, j) => (i + OFF) * SPAN + (j + OFF);
export const ofKey = (k) => [Math.floor(k / SPAN) - OFF, (k % SPAN) - OFF];

// whether a walk from cell (i, j) along (di, dj) crosses any riser square onto its tread: where the ground rises or falls
// over SAME, the higher side is level across the way (a flight of stairs met from its side, or crossed aslant, is no stair)
export function square(height, i, j, di, dj) {
  const a = height(i, j), b = height(i + di, j + dj); if (Math.abs(b - a) <= SAME) return true;
  const [hi, hj, top] = b > a ? [i + di, j + dj, b] : [i, j, a];
  return [1, -1].every((k) => Math.abs(height(hi - dj * k, hj + di * k) - top) <= SAME);
}

// the moves the library has, as the heights it covers: a kind's recorded rises (a vault's bar), and how far from one a
// link may be and still be met by a recording warped to it (events.js chooseEvent blends and warps within these)
// (a gap: a recorded jump, step up or drop within GAP_RISE of its change of height whose flight clears it with GAP_LAND
// to spare, and overshoots by no more than GAP_OVER)
const TOLERANCE = { vault: 0.3, onto: 0.3, climb: 0.35, down: 0.6 }, GAP_RISE = 0.4, GAP_OVER = 2.5;
export function coverageOf(events, kindOf) {
  const heights = Object.fromEntries(KINDS.map((k) => [k, []])), leaps = events.filter((e) => ['jump', 'onto', 'down'].includes(kindOf(e))).map((e) => [e.rise, travelOf(e)]);
  for (const e of events) { const k = kindOf(e); if (heights[k]) heights[k].push(Math.abs(k === 'vault' ? e.box.height : e.rise)); }
  return (kind, height, gap = 0) => (kind === 'gap' ? leaps.some(([r, t]) => Math.abs(r - height) <= GAP_RISE && t >= gap + GAP_LAND && t <= gap + GAP_OVER) : heights[kind].some((h) => Math.abs(h - Math.abs(height)) <= TOLERANCE[kind] || (kind === 'down' && Math.abs(height) <= h)));
}

// markup: what an artist lays over the labelling, as levels are marked up for traversal. A box's or a zone's tags:
// { parkour: false } (no moves at all), { deny: [kinds] }, { allow: [kinds] } (only these), { seat: false } (not sat
// on); a zone is a rectangle
// { x: [from, to], z: [from, to], ...tags, name }; deny wins. Links laid by hand, { kind, from: [x, z], to: [x, z] },
// add moves the shapes alone would not give (the library must still have one that fits)
const permits = (tags, kind) => !tags || (tags.parkour !== false && !tags.deny?.includes(kind) && (!tags.allow || tags.allow.includes(kind)));
const within = (zone, x, z) => x >= zone.x[0] && x <= zone.x[1] && z >= zone.z[0] && z <= zone.z[1];

// the map over a world ({ surfaceOver, surfaceAt, boxes, zones, links }), with `covered(kind, height)` the library's coverage
export function traversalMap(world, covered = () => true) {
  const chunks = new Map(), labelled = new Map(), authored = new Map();
  const chunk = (ci, cj) => {
    const k = keyOf(ci, cj); let c = chunks.get(k); if (c) return c;
    c = { h: new Float32Array(CHUNK * CHUNK), box: new Int16Array(CHUNK * CHUNK) };
    for (let a = 0; a < CHUNK; a++) for (let b = 0; b < CHUNK; b++) { const [h, box] = world.surfaceOver(...centre(ci * CHUNK + a, cj * CHUNK + b), CELL / 2); c.h[a * CHUNK + b] = h; c.box[a * CHUNK + b] = box; }
    chunks.set(k, c); return c;
  };
  const at = (i, j) => { const ci = Math.floor(i / CHUNK), cj = Math.floor(j / CHUNK), c = chunk(ci, cj), n = (i - ci * CHUNK) * CHUNK + (j - cj * CHUNK); return [c.h[n], c.box[n]]; };
  const height = (i, j) => at(i, j)[0];
  const allowed = (kind, box, x, z) => permits(world.boxes[box]?.tags, kind) && (world.zones ?? []).every((zone) => !within(zone, x, z) || permits(zone, kind));
  // a label: what the edge from cell (i, j) along `d` is, with the link it makes when the library covers it and markup
  // allows it ({ kind, from, to: cell keys, dir, edge: [x, y, z] the ledge's point, height (negative down), depth, box,
  // usable, why (when not) })
  const label = (i, j, [di, dj]) => {
    const here = height(i, j), next = height(i + di, j + dj), rise = next - here, [cx, cz] = centre(i, j), edge = [cx + di * CELL / 2, 0, cz + dj * CELL / 2];
    if (Math.abs(rise) <= STEP) return null;
    // (the ledge's own place, found on the exact surface in FINE m steps: the grid's cells are conservative, a ledge on
    // a cell's edge may stand up to a cell short of it)
    const exact = (from, until, past) => { for (let s = from; s <= until; s += FINE) { const h = world.surfaceAt(cx + di * s, cz + dj * s)[0]; if (past(h)) return s; } return null; };
    const lip = exact(0, 2 * CELL, (h) => Math.abs(h - here) > STEP);
    if (lip !== null) { edge[0] = cx + di * lip; edge[2] = cz + dj * lip; }
    let kind, to, depth = 0, box;
    if (rise > 0) {
      let k = 1; while (k * CELL < DEEP && Math.abs(height(i + (k + 1) * di, j + (k + 1) * dj) - next) <= SAME) k++;
      depth = k * CELL; const beyond = height(i + (k + 1) * di, j + (k + 1) * dj) - here; box = at(i + di, j + dj)[1]; edge[1] = next;
      if (rise > TRAVERSAL.reach) kind = 'blocked';
      else if (rise <= TRAVERSAL.low && depth <= TRAVERSAL.thin && Math.abs(beyond) <= STEP) { kind = 'vault'; const far = lip !== null && exact(lip, lip + depth + CELL, (h) => Math.abs(h - here) <= STEP); if (far !== null && far !== false) depth = far - lip; const l = k + 1 + Math.ceil(LAND / CELL); to = [i + l * di, j + l * dj]; }
      else { const kinds = rise <= TRAVERSAL.low ? ['onto', 'climb'] : ['climb', 'onto']; kind = kinds.find((x) => covered(x, rise)) ?? kinds[0]; const l = Math.min(k, 1 + Math.ceil(LAND / CELL)); to = [i + l * di, j + l * dj]; } // (near the line between onto and climb, whichever the library has)
    } else {
      const l = 1 + Math.ceil(LAND / CELL); to = [i + l * di, j + l * dj]; box = at(i, j)[1]; edge[1] = here;
      const land = height(...to); kind = land - here < -DROP_MOST ? 'blocked' : 'down';
      if (Math.abs(land - next) > STEP) kind = 'blocked'; // (the ground falls on past where the move lands: no footing there)
    }
    const h = to ? height(...to) - here : rise, link = { kind, from: keyOf(i, j), to: to && keyOf(...to), dir: [di, dj], edge, height: kind === 'vault' ? rise : h, depth, box };
    link.usable = kind !== 'blocked' && covered(kind, link.height) && allowed(kind, box, edge[0], edge[2]);
    if (!link.usable) link.why = kind === 'blocked' ? 'too high or deep' : !covered(kind, link.height) ? 'no move recorded' : 'markup';
    return link;
  };
  // a jump across the gap from cell (i, j) along `d`, where the ground falls away at the edge and comes back within reach:
  // a link to LAND m onto the far side, its gap the exact distance from the lip to the far face
  const gapLabel = (i, j, [di, dj]) => {
    const here = height(i, j), under = height(i + di, j + dj); if (here - under < GAP.under) return null;
    const footing = (h) => h >= here - GAP.fall && h <= here + GAP.rise && h > under + STEP;
    let k = 2; while (k * CELL <= GAP.most && !footing(height(i + k * di, j + k * dj))) k++;
    if (k * CELL > GAP.most) return null;
    const far = height(i + k * di, j + k * dj), l = k + Math.ceil(LAND / CELL); if ([k + 1, l].some((n) => Math.abs(height(i + n * di, j + n * dj) - far) > STEP)) return null; // (footing on the far side)
    const [cx, cz] = centre(i, j), exact = (from, until, past) => { for (let s = from; s <= until; s += FINE) if (past(world.surfaceAt(cx + di * s, cz + dj * s)[0])) return s; return until; };
    const lip = exact(0, 2 * CELL, (h) => here - h > STEP), face = exact(lip, (k + 1) * CELL, footing);
    const link = { kind: 'gap', from: keyOf(i, j), to: keyOf(i + l * di, j + l * dj), dir: [di, dj], edge: [cx + di * lip, here, cz + dj * lip], height: far - here, gap: face - lip, depth: face - lip, box: at(i + k * di, j + k * dj)[1] };
    const covers = covered('gap', link.height, link.gap); link.usable = covers && allowed('gap', link.box, link.edge[0], link.edge[2]); if (!link.usable) link.why = covers ? 'markup' : 'no move recorded';
    return link;
  };
  // every label on cell (i, j)'s edges (and the gaps from them), and the links laid by hand from it, made the first time asked
  const labels = (i, j) => {
    const k = keyOf(i, j); let l = labelled.get(k); if (l) return l;
    l = DIRS.flatMap((d) => [label(i, j, d), gapLabel(i, j, d)]).filter(Boolean).concat(authored.get(k) ?? []); labelled.set(k, l); return l;
  };
  for (const a of world.links ?? []) {
    const from = cellOf(...a.from), to = cellOf(...a.to), d = [a.to[0] - a.from[0], a.to[1] - a.from[1]], l = Math.hypot(...d), dir = d.map((v) => v / l);
    let s = 0; const here = height(...from); while (s < l && Math.abs(height(...cellOf(a.from[0] + dir[0] * s, a.from[1] + dir[1] * s)) - here) <= STEP) s += CELL / 2; // (the edge: where the ground first changes along it)
    const edge = [a.from[0] + dir[0] * s, 0, a.from[1] + dir[1] * s]; edge[1] = Math.max(here, height(...cellOf(edge[0], edge[2])));
    const link = { kind: a.kind, from: keyOf(...from), to: keyOf(...to), dir, edge, height: height(...to) - here, depth: 0, box: -1, authored: true };
    link.usable = covered(a.kind, link.height); if (!link.usable) link.why = 'no move recorded';
    (authored.get(link.from) ?? authored.set(link.from, []).get(link.from)).push(link);
  }
  // whether cell (i, j) and its neighbour along (di, dj) are walked between (a diagonal only when both cells beside it are too)
  const walkable = (i, j, di, dj) => {
    const h = height(i, j), ok = (a, b) => Math.abs(height(a, b) - h) <= STEP;
    return ok(i + di, j + dj) && (!di || !dj || (ok(i + di, j) && ok(i, j + dj))) && square(height, i, j, di, dj);
  };
  // whether one may sit on box `box` at (x, z): sitting is no parkour, so only `seat: false` or a denied 'sit' forbids it
  const seatable = (box, x, z) => [world.boxes[box]?.tags, ...(world.zones ?? []).filter((zone) => within(zone, x, z))].every((t) => !t || (t.seat !== false && !t.deny?.includes('sit')));
  return { height, at, labels, walkable, seatable, chunks, labelled };
}
