// Compared tracks in the 3D Viewport: while branches are compared, the Character of each one at the playhead stands with
// the shown one, its skeleton in its branch's tone, and the shown Character is outlined in its own. The onion skins take
// the same tracks (onion.js setTracks), so each track's ghosts carry its tone too.
import { watch } from 'vue';
import { compareTracks, liveSource, shownLayout, timeline } from '@/timeline/live.js';
import { field } from '@/timeline/frame.js';
import * as onion from './onion.js';
import { scene } from '../viewport/view.js';
import { followed } from './character.js';

const OUTLINE = 0.012;
const css = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
const colourOf = (token) => window.BABYLON.Color3.FromHexString(css(token));

// the shown Character's meshes outlined in a tone (none: not outlined)
function outline(p, tone) {
  for (const m of p?.bound?.model.meshes ?? []) {
    m.renderOutline = !!tone;
    if (tone) Object.assign(m, { outlineColor: colourOf(tone), outlineWidth: OUTLINE });
  }
}

export function startCompare(s = scene()) {
  const B = window.BABYLON;
  let lines = null, made = [], outlined = null;
  const draw = (tracks, parents, layout) => {
    const bones = parents.flatMap((q, j) => (q < 0 ? [] : [[q, j]]));
    const segments = tracks.flatMap((t) => { const joints = field(layout, t.pose, 'joints'), at = (j) => B.Vector3.FromArray(joints, 3 * j); return bones.map(([q, j]) => [at(q), at(j)]); });
    const colors = tracks.flatMap((t) => { const c = colourOf(t.tone).toColor4(1); return bones.map(() => [c, c]); });
    if (lines && lines.count !== segments.length) { lines.dispose(); lines = null; }
    if (!segments.length) return lines?.setEnabled(false);
    lines = B.MeshBuilder.CreateLineSystem('compared tracks', { lines: segments, colors, updatable: true, instance: lines }, s);
    Object.assign(lines, { isPickable: false, layerMask: 1, renderingGroupId: 1, count: segments.length });
    lines.setEnabled(true);
  };
  s.onBeforeRenderObservable.add(() => {
    const key = [timeline.version, timeline.time, timeline.compare, followed()];
    if (key.every((v, k) => v === made[k])) return;
    made = key;
    const source = liveSource(), layout = shownLayout(), tracks = source && layout?.kind === source.layout.kind ? compareTracks() : [];
    draw(tracks.filter((t) => !t.shown), source?.parents ?? [], layout);
    const p = followed(), tone = tracks.find((t) => t.shown)?.tone ?? null;
    if (outlined && outlined !== p) outline(outlined, null);
    outline(p, tone); outlined = p;
  });
  // (the onion skins follow the tracks compared, or the branch shown alone)
  watch(() => (timeline.version, compareTracks().map((t) => t.id).join()), () => {
    const tracks = compareTracks().map(({ id, label, tone, history }) => ({ id, label, tone, history }));
    onion.setTracks?.(tracks.length ? tracks : undefined);
  });
}
