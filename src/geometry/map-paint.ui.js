// Weight Paint for a vertex weight map (cloth/map.js) at a data path, on the followed Character's model as it is
// drawn: a target of viewport/weight-paint.js. The brush reaches the vertices of the map's mesh that face the view
// within its circle; the mesh shows the weights in Blender's blue to red, and the stack's entries painted on it are held
// off while it is painted, so the whole mesh is drawn as skinned. A stroke is kept once, on release, as one data.set.
import { markRaw, reactive, watch } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { definePanel } from '@/ui/registry.js';
import { widgets } from '@/ui/props/schema.js';
import { paintTarget, painting } from '@/viewport/weight-paint.js';
import { viewHere } from '@/viewport/instances.js';
import { skinOf } from '@/playground/skin.js';
import { poseMode } from '@/clips/pose-mode.js';
import { holdGeometry } from './geometry.js';
import { mapOf, weightsOf } from './cloth/map.js';
import WeightMapField from './WeightMapField.vue';
import MapPaintPanel from './MapPaintPanel.vue';

const B = () => globalThis.BABYLON;
// the map painted now: its path and the name of the mesh it is painted on
export const mapPaint = reactive({ path: '', mesh: '' });
export const paintingMap = (path) => painting('map') && (path === undefined || mapPaint.path === path);

const skinnedOf = (p) => p?.bound?.model.meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0) ?? [];
// the map's mesh on the followed model, its weights as kept, and its vertices facing the view on screen now
function meshOf(view) { return skinnedOf(view?.followed()).find((m) => m.name === mapPaint.mesh) ?? null; }
function onScreen(view, mesh) {
  const at = view.scene.getRenderId(); if (target.screen?.at === at && target.screen.mesh === mesh && target.screen.view === view) return target.screen.points;
  const world = mesh.computeWorldMatrix(true), p = mesh.getPositionData(true, true), n = mesh.getNormalsData(true, true), eye = view.scene.activeCamera.globalPosition;
  const project = view.projector(), points = new Array(p.length / 3), q = new (B().Vector3)(), d = new (B().Vector3)();
  for (let v = 0; v < points.length; v++) {
    B().Vector3.TransformCoordinatesFromFloatsToRef(p[3 * v], p[3 * v + 1], p[3 * v + 2], world, q);
    B().Vector3.TransformNormalFromFloatsToRef(n[3 * v], n[3 * v + 1], n[3 * v + 2], world, d);
    points[v] = d.x * (q.x - eye.x) + d.y * (q.y - eye.y) + d.z * (q.z - eye.z) < 0 ? project([q.x, q.y, q.z]) : null;
  }
  target.screen = { at, mesh, view, points };
  return points;
}

const target = {
  id: 'map', kept: new Float32Array(0), shown: new Float32Array(0), version: 0, screen: null,
  reach(view, [x, y]) {
    const mesh = meshOf(view); if (!mesh) return [];
    return onScreen(view, mesh).flatMap((s, v) => (s ? [{ key: v, d: Math.hypot(s[0] - x, s[1] - y) }] : []));
  },
  weightOf: (v, stroke) => stroke?.get(v) ?? target.kept[v] ?? 0,
  preview(stroke) {
    target.shown = Float32Array.from(target.kept);
    for (const [v, w] of stroke ?? []) target.shown[v] = w;
    target.version++;
  },
  keep(stroke) {
    target.preview(stroke);
    run('data.set', { path: mapPaint.path, value: mapOf(mapPaint.mesh, target.shown) }).catch(() => {});
  },
  draw(view, own) {
    const p = view.followed(); if (!p?.bound) return;
    if (p.bound !== own.bound) { own.skin?.dispose(); own.bound = p.bound; own.skin = skinOf(p.bound.model.meshes); }
    own.skin.colour((m) => (m.name === mapPaint.mesh && m.getTotalVertices() === target.shown.length ? target.shown : null), `map ${mapPaint.path} ${target.version}`);
  },
  stop: (own) => own.skin?.dispose(),
};

// the stack entry holding the map at a path (the list item it is under), and its stack
function entryOf(path) {
  const keys = parsePath(path), at = keys.findLastIndex((k) => typeof k === 'number');
  return at < 0 ? null : { stack: keys.slice(0, at), entry: keys.slice(0, at + 1) };
}
// the weights as kept, for the mesh painted (a map painted on another mesh, or none, starts at 0)
function kept() {
  const map = getAt(state.value, parsePath(mapPaint.path)), mesh = meshOf(viewHere()), n = mesh?.getTotalVertices() ?? 0;
  const w = map?.mesh === mapPaint.mesh ? weightsOf(map) : new Float32Array(n);
  return w.length === n ? w : new Float32Array(n);
}

function start(path, mesh) {
  const at = entryOf(path); if (!at) throw new CommandError(`"${path}" is not a map in a stack`);
  Object.assign(mapPaint, { path, mesh });
  // (the entry and every other painted on the same mesh: the whole mesh drawn as skinned, in its weights)
  holdGeometry((edits) => {
    if (edits !== getAt(state.value, at.stack)) return null;
    const own = getAt(state.value, at.entry), held = edits.filter((e) => e === own || e.settings?.map?.mesh === mapPaint.mesh);
    return { key: held.map((e) => e.name).join('\n'), has: (e) => held.includes(e) };
  });
  target.kept = kept(); target.preview(null);
  paintTarget(markRaw(target));
}
function stop() {
  holdGeometry(null); if (painting('map')) paintTarget(null);
  Object.assign(mapPaint, { path: '', mesh: '' });
}

defineCommand({
  name: 'geometry.weight_paint', label: 'Paint Map', effect: 'view',
  describe: "Paint a vertex weight map on the followed Character's model in the 3D Viewport, as Blender's Weight Paint: blue 0, red 1; its entry is held off while painted",
  input: z.object({
    path: z.string().meta({ description: 'The data path of the map' }),
    mesh: z.string().optional().meta({ description: "The model's mesh to paint it on; else the one it was painted on, or the model's largest" }),
    on: z.boolean().optional(),
  }),
  run: (_, { path, mesh, on = !paintingMap(path) }) => {
    if (!on) return paintingMap(path) ? stop() : undefined;
    const p = viewHere()?.followed(), meshes = skinnedOf(p); if (!meshes.length) throw new CommandError('no Character followed in the 3D Viewport to paint on');
    const map = getAt(state.value, parsePath(path)); if (map === undefined) throw new CommandError(`no map at "${path}"`);
    const name = mesh ?? (meshes.some((m) => m.name === map.mesh) ? map.mesh : meshes.reduce((a, m) => (m.getTotalVertices() > a.getTotalVertices() ? m : a)).name);
    if (!meshes.some((m) => m.name === name)) throw new CommandError(`the model has no mesh "${name}"; it has ${meshes.map((m) => m.name).join(', ')}`);
    if (poseMode.on) run('pose.mode_toggle', { on: false }).catch(() => {});
    start(path, name);
  },
});
// (it leaves the mode once another target is painted, or the map is gone)
watch(() => mapPaint.path && (!painting('map') || getAt(state.value, parsePath(mapPaint.path)) === undefined), (gone) => gone && stop());
widgets.set('weight-map', markRaw(WeightMapField));
definePanel({ id: 'VIEW3D_PT_map_paint', editor: 'view3d', region: 'sidebar', category: 'Tool', label: 'Weight Paint', poll: () => paintingMap(), component: MapPaintPanel });
