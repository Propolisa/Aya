// What a node sees, drawn in the 3D Viewport (docs/motion-graph.md "What a node sees"). A shape is plain data:
//   { kind: 'points' | 'line' | 'ray' | 'circle' | 'sphere' | 'capsule' | 'arrow' | 'label' | 'sdf', points, at, to, radius,
//     normal, text, role, space, scene, own, behind }
// points: crosses at each; line: through `points`, or `at` to `to`; ray: `at` to its hit `to`, crossed there, with the
// surface's `normal`; circle: about `normal` (up by default); capsule: `at` to `to`, tapering when `radii` gives each end's; arrow: `at` to `to`; label: `text`
// at `at`; sdf: an SDF scene (the SDF editor's tree, in the world) raymarched, hidden behind the meshes where `behind`, in its own colours where `own`. role: the theme colour by name (target, surface, centre, probe, contact, hit, or a theme token such as good).
// space: 'world' (the default) or { bone }, placed by the runtime as its frame ends.
// A layer gives them by f.see while f.seeing (runtime.js); the game, outside the motion graph, by nodeOverlays.emit.
// Each 3D Viewport instance draws those of the Characters on its scene, from fixed buffers updated in place, over it.
import { textLabel } from '@/engines/babylon/index.js';
import { createRaymarcher } from '@propolisa/sdf/babylon/raymarch';

const MOST = 512, LABELS = 8, CROSS = 0.04, RING = 24, HEAD = 0.25, STALE = 250;
const ROLES = { target: 'select', surface: 'weak', centre: 'good', probe: 'weak', contact: 'good', hit: 'fail', limit: 'weak', found: 'good' };

// the game's shapes by node key, each with when it was given (ms); a node key is the graph's or the runtime's
const emitted = new Map();
// shapes by who shows them (a Character), and whether node overlays show at all with the nodes looked at
const shownBy = new Map();
export const nodeOverlays = {
  on: true, looked: new Set(),
  // whether node `key` is looked at, so the game gives its shapes
  seeing: (key) => nodeOverlays.on && nodeOverlays.looked.has(key),
  emit(key, shapes) { if (shapes?.length) emitted.set(key, { shapes, at: performance.now() }); else emitted.delete(key); changes++; },
  // the game's shapes still given, looked at, by node key (kept with the frame beside the runtime's)
  emitted() {
    const now = performance.now();
    return Object.fromEntries([...emitted].filter(([key, e]) => now - e.at < STALE && nodeOverlays.seeing(key)).map(([key, e]) => [key, e.shapes]));
  },
  // the shapes `owner` shows now, by node key (none: null)
  show(owner, byKey) { if (shownBy.get(owner) !== byKey) { shownBy.set(owner, byKey); changes++; } },
  forget(owner) { shownBy.delete(owner); changes++; },
  // whether a shown sdf waits for a shader to draw it
  compiling: () => [...marchers].some((m) => m.shown && m.drawing() === 'none'),
  // what shows now, for scripts: the shapes by node key of each who shows them, and the segments drawn
  shown: () => ({ byOwner: [...shownBy.values()], segments: [...segmentsOf.values()].reduce((a, n) => a + n, 0), marches: [...marchers].map((m) => ({ ...m.stats(), drawing: m.drawing() })) }),
};
globalThis.aya = { ...globalThis.aya, nodeOverlays };

// (changes: counts what was shown, so an instance draws again only after one; segmentsOf: the segments each draws)
let changes = 0, colours = new Map(), frames = 0;
const segmentsOf = new Map(), marchers = new Set();
const B = () => globalThis.BABYLON;
const colourOf = (role) => {
  if (!colours.has(role)) { const token = ROLES[role] ?? role, hex = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim().slice(0, 7) || '#ffffff'; colours.set(role, B().Color3.FromHexString(hex)); }
  return colours.get(role);
};

const add = (a, b) => a.map((v, k) => v + b[k]), sub = (a, b) => a.map((v, k) => v - b[k]), scale = (a, s) => a.map((v) => v * s);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a) || 1; return scale(a, 1 / n); };
// two unit axes across `n`
const across = (n) => { const u = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); return [u, cross(unit(n), u)]; };
const ring = (at, radius, n, from = 0, to = 2 * Math.PI, sides = RING) => {
  const [u, v] = across(n), point = (a) => add(at, add(scale(u, radius * Math.cos(a)), scale(v, radius * Math.sin(a))));
  return Array.from({ length: sides }, (_, i) => [point(from + (to - from) * i / sides), point(from + (to - from) * (i + 1) / sides)]);
};
const crossAt = (at, size = CROSS) => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => [add(at, scale(axis, -size)), add(at, scale(axis, size))]);
const path = (points) => points.slice(1).map((p, i) => [points[i], p]);

// a shape as segments [[a, b]]
const SEGMENTS = {
  points: ({ points = [], at }) => (at ? [at, ...points] : points).flatMap((p) => crossAt(p)),
  line: ({ points, at, to }) => path(points ?? [at, to]),
  ray: ({ at, to, normal }) => [[at, to], ...crossAt(to, CROSS / 2), ...(normal ? [[to, add(to, scale(unit(normal), 0.15))]] : [])],
  circle: ({ at, radius = 0.1, normal = [0, 1, 0] }) => ring(at, radius, normal),
  sphere: ({ at, radius = 0.1 }) => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((n) => ring(at, radius, n, 0, 2 * Math.PI, RING / 2)),
  capsule: ({ at, to, radius = 0.05, radii = [radius, radius] }) => {
    const [ra, rb] = radii, axis = unit(sub(to, at)), [u, v] = across(axis), side = (w) => [add(at, scale(w, ra)), add(to, scale(w, rb))];
    const cap = (c, r, d) => [u, v].flatMap((w) => ring(c, r, cross(w, d), 0, Math.PI, RING / 4));
    return [...ring(at, ra, axis, 0, 2 * Math.PI, RING / 2), ...ring(to, rb, axis, 0, 2 * Math.PI, RING / 2), ...[u, v, scale(u, -1), scale(v, -1)].map(side), ...cap(at, ra, scale(axis, -1)), ...cap(to, rb, axis)];
  },
  arrow: ({ at, to }) => {
    const d = sub(to, at), back = scale(d, -HEAD), [u, v] = across(unit(d)), wide = Math.hypot(...d) * HEAD * 0.4;
    return [[at, to], ...[u, v, scale(u, -1), scale(v, -1)].map((w) => [to, add(to, add(back, scale(w, wide)))])];
  },
  label: () => [],
  sdf: () => [],
};

// the strokes as Blender draws its gizmos: each line in its colour over a wider dark outline, both over the scene
// (their own rendering groups, drawn after the meshes), one greased line mesh each of `most` segments (MOST, doubled
// while more show), set in place
const STROKE = { width: 0.014, outline: 0.03, dark: '#101010' };
function strokes(s, name, width, group, most) {
  const b = B(), points = Array.from({ length: most }, () => [0, -1e4, 0, 0, -1e4, 0]);
  const mesh = b.CreateGreasedLine(name, { points, updatable: true }, { width, color: b.Color3.FromHexString(STROKE.dark), useColors: group === 2, colors: points.map(() => b.Color3.White()), colorDistributionType: 0 }, s);
  return Object.assign(mesh, { isPickable: false, layerMask: 1, renderingGroupId: group, isVisible: false });
}
function drawOn(s, own) {
  const drawn = segmentsOf.get(s) ?? 0;
  const shapes = [...shownBy].flatMap(([owner, byKey]) => (byKey && owner.scene === s ? Object.values(byKey).flat() : []));
  if (!shapes.length && !drawn) return;
  const segs = [], colors = [], texts = [];
  let tint = '';
  for (const shape of shapes) {
    const c = colourOf(shape.role ?? 'target'), from = segs.length;
    for (const [p, q] of SEGMENTS[shape.kind]?.(shape) ?? []) { segs.push([...p, ...q]); colors.push(c); }
    tint += `${shape.role}${segs.length - from},`;
    if (shape.kind === 'label' || (shape.text && shape.at)) texts.push(shape);
  }
  marchOn(s, own, shapes.filter((shape) => shape.kind === 'sdf'));
  segmentsOf.set(s, segs.length);
  if (segs.length > own.lines.most) own.lines = linesOf(s, 2 ** Math.ceil(Math.log2(segs.length)), own.lines);
  while (segs.length < own.lines.most) { segs.push([0, -1e4, 0, 0, -1e4, 0]); colors.push(colors[0] ?? B().Color3.White()); }
  const { lines } = own;
  lines.outline.setPoints(segs); lines.stroke.setPoints(segs);
  if (tint !== lines.tint) { lines.tint = tint; lines.stroke.greasedLineMaterial.setColors(colors); }
  lines.outline.isVisible = lines.stroke.isVisible = segmentsOf.get(s) > 0;
  own.labels.forEach((l, i) => l.show(texts[i]?.text, texts[i]?.at));
}

// the sdf shapes raymarched over the scene, in their roles' colours: one raymarcher an instance, made again for another
// camera; its values change every frame, so it never prunes
// (its interpreter runs only the ops the shapes shown use: every op's takes over a minute to compile on WebGL)
const MARCH = { epsilon: 0.0004, adaptive_epsilon: true, max_steps: 96, max_dist: 80, relax: 1, ao_samples: 0, resolution_multiplier: 1, outline: 2 };
function marchOn(s, own, fields) {
  if (!fields.length) { own.march?.setEnabled(false); if (own.march) own.march.shown = false; return; }
  const camera = s.activeCamera;
  if (own.march?.camera !== camera) {
    if (own.march) { marchers.delete(own.march); own.march.dispose(); }
    const settings = { ...MARCH };
    own.march = Object.assign(createRaymarcher({ B: B(), scene: s, camera, settings: () => settings, ops: [] }), { camera, settings });
    marchers.add(own.march);
  }
  own.march.settings.occluded = fields.some((f) => f.behind);
  const tinted = (n, c) => ({ ...n, material: n.op.startsWith('sd') ? { r: c.r, g: c.g, b: c.b, a: 1 } : n.material, children: (n.children ?? []).map((k) => tinted(k, c)) });
  const trees = fields.map((f) => (f.own ? f.scene : tinted(f.scene, colourOf(f.role ?? 'surface'))));
  own.march.setTree(trees.length === 1 ? trees[0] : { id: 0, op: 'opUnion', args: {}, material: {}, modifiers: [], children: trees }, { prune: false });
  own.march.setEnabled(true);
  own.march.shown = true;
}

// the outline and stroke meshes of `most` segments, in place of those `was` drew
function linesOf(s, most, was) {
  was?.outline.dispose(); was?.stroke.dispose();
  return { most, outline: strokes(s, 'node overlays outline', STROKE.outline, 1, most), stroke: strokes(s, 'node overlays', STROKE.width, 2, most) };
}

// On an instance's scene: drawn once a frame before it renders, after anything shown changed; the theme's colours read
// again now and then
export function startNodeOverlays({ scene: s }) {
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim();
  const own = { lines: linesOf(s, MOST),
    labels: Array.from({ length: LABELS }, (_, i) => textLabel(s, `node overlay label ${i}`, { text: colourOf('target').toHexString().slice(0, 7), back: '#1d1d1d', font }, { size: 0.5, above: 0.05, group: 2 })) };
  let seen = -1;
  s.onBeforeRenderObservable.add(() => { if (++frames % 120 === 0) colours = new Map(); if (seen !== changes) { seen = changes; drawOn(s, own); } });
  s.onDisposeObservable.add(() => { segmentsOf.delete(s); marchers.delete(own.march); own.march?.dispose(); });
}
