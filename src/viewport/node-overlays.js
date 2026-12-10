// What a node sees, drawn in the 3D Viewport (docs/motion-graph.md "What a node sees"). A shape is plain data:
//   { kind: 'points' | 'line' | 'ray' | 'circle' | 'sphere' | 'capsule' | 'arrow' | 'label', points, at, to, radius,
//     normal, text, role, space }
// points: crosses at each; line: through `points`, or `at` to `to`; ray: `at` to its hit `to`, crossed there, with the
// surface's `normal`; circle: about `normal` (up by default); capsule: `at` to `to`; arrow: `at` to `to`; label: `text`
// at `at`. role: the theme colour by name (target, surface, centre, probe, contact, hit, or a theme token such as good).
// space: 'world' (the default) or { bone }, placed by the runtime as its frame ends.
// A layer gives them by f.see while f.seeing (runtime.js); the game, outside the motion graph, by nodeOverlays.emit.
// Each 3D Viewport instance draws those of the Characters on its scene, from fixed buffers updated in place, over it.
import { textLabel } from '@/engines/babylon/index.js';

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
  // what shows now, for scripts: the shapes by node key of each who shows them, and the segments drawn
  shown: () => ({ byOwner: [...shownBy.values()], segments: [...segmentsOf.values()].reduce((a, n) => a + n, 0) }),
};
globalThis.aya = { ...globalThis.aya, nodeOverlays };

// (changes: counts what was shown, so an instance draws again only after one; segmentsOf: the segments each draws)
let changes = 0, colours = new Map(), frames = 0;
const segmentsOf = new Map();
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
  capsule: ({ at, to, radius = 0.05 }) => {
    const axis = unit(sub(to, at)), [u, v] = across(axis), side = (w) => [add(at, scale(w, radius)), add(to, scale(w, radius))];
    const cap = (c, d) => [u, v].flatMap((w) => { const n = cross(w, d); return ring(c, radius, n, 0, Math.PI, RING / 4).map(([a, b]) => [a, b]); });
    return [...ring(at, radius, axis, 0, 2 * Math.PI, RING / 2), ...ring(to, radius, axis, 0, 2 * Math.PI, RING / 2), ...[u, v, scale(u, -1), scale(v, -1)].map(side), ...cap(at, scale(axis, -1)), ...cap(to, axis)];
  },
  arrow: ({ at, to }) => {
    const d = sub(to, at), back = scale(d, -HEAD), [u, v] = across(unit(d)), wide = Math.hypot(...d) * HEAD * 0.4;
    return [[at, to], ...[u, v, scale(u, -1), scale(v, -1)].map((w) => [to, add(to, add(back, scale(w, wide)))])];
  },
  label: () => [],
};

// the strokes as Blender draws its gizmos: each line in its colour over a wider dark outline, both over the scene
// (their own rendering groups, drawn after the meshes), one greased line mesh each of MOST segments, set in place
const STROKE = { width: 0.014, outline: 0.03, dark: '#101010' };
function strokes(s, name, width, group) {
  const b = B(), points = Array.from({ length: MOST }, () => [0, -1e4, 0, 0, -1e4, 0]);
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
    for (const [p, q] of SEGMENTS[shape.kind]?.(shape) ?? []) if (segs.length < MOST) { segs.push([...p, ...q]); colors.push(c); }
    tint += `${shape.role}${segs.length - from},`;
    if (shape.kind === 'label' || (shape.text && shape.at)) texts.push(shape);
  }
  segmentsOf.set(s, segs.length);
  while (segs.length < MOST) { segs.push([0, -1e4, 0, 0, -1e4, 0]); colors.push(colors[0] ?? B().Color3.White()); }
  const { lines } = own;
  lines.outline.setPoints(segs); lines.stroke.setPoints(segs);
  if (tint !== lines.tint) { lines.tint = tint; lines.stroke.greasedLineMaterial.setColors(colors); }
  lines.outline.isVisible = lines.stroke.isVisible = segmentsOf.get(s) > 0;
  own.labels.forEach((l, i) => l.show(texts[i]?.text, texts[i]?.at));
}

// On an instance's scene: drawn once a frame before it renders, after anything shown changed; the theme's colours read
// again now and then
export function startNodeOverlays({ scene: s }) {
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim();
  const own = { lines: { outline: strokes(s, 'node overlays outline', STROKE.outline, 1), stroke: strokes(s, 'node overlays', STROKE.width, 2) },
    labels: Array.from({ length: LABELS }, (_, i) => textLabel(s, `node overlay label ${i}`, { text: colourOf('target').toHexString().slice(0, 7), back: '#1d1d1d', font }, { size: 0.5, above: 0.05, group: 2 })) };
  let seen = -1;
  s.onBeforeRenderObservable.add(() => { if (++frames % 120 === 0) colours = new Map(); if (seen !== changes) { seen = changes; drawOn(s, own); } });
  s.onDisposeObservable.add(() => segmentsOf.delete(s));
}
