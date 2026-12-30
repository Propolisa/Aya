// Weight Paint for a Clip's influence (viewport/weight-paint.js): a target painting the Clip editor's Clip on every
// instance. The brush reaches the bones under it on screen, each bone one weight (its segment, from its joint to the
// next); the body shows the weights in Blender's blue to red, blended along the skin by its bone weights, its bones drawn
// in them. A stroke plays as it paints (clipEditor.painting) and is kept once, on release, as one clip.influence_set.
import { watch } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { definePanel } from '@/ui/registry.js';
import { paintTarget, painting } from '@/viewport/weight-paint.js';
import { heat, skinOf } from '@/playground/skin.js';
import { jointOf, toSegment } from '@/playground/composition.js';
import { clipEditor, shownClip } from './editor.js';
import { poseMode } from './pose-mode.js';
import { programOf, resolver } from './library.js';
import { weightOf } from './influence.js';
import InfluencePanel from './InfluencePanel.vue';

// the bones the Clip shown has channels for; a bone it has none for shows as 0, as it moves nothing
const bodyParts = () => new Set(programOf(clipEditor.path, resolver(state.value), state.value)?.layout.kinds.get('body')?.parts ?? []);
// each bone's weight as it plays now: the stroke's, else the Clip's
export const weightNow = (bone) => clipEditor.painting?.[bone] ?? weightOf(shownClip.value?.influence, bone);
export const influencePainting = () => painting('influence');

// each bone's segment, joint to joint (a last bone, its joint and a little past it), in view px
export function bonesOnScreen(view) {
  const p = view?.followed(); if (!p?.drawn) return null;
  const at = p.drawn.map(view.projector(true)), behind = p.drawn.map(view.projector()).map((q) => !q);
  const { names, parents } = p.model.skeleton;
  return names.map((name, b) => {
    const kids = parents.flatMap((q, c) => (q === b ? [c] : [])), past = (k) => at[b].map((v, e) => v + (v - at[k][e]) * 0.4);
    const ends = kids.length ? kids.map((c) => at[c]) : parents[b] >= 0 ? [past(parents[b])] : [at[b]];
    return { name, segments: ends.map((e) => [at[b], e]), behind: behind[b] };
  });
}

// ---- drawn on each instance: the body and bones in their weights
export const colourOf = (w) => { const c = [0, 0, 0, 1]; heat(w, c, 0); return new window.BABYLON.Color4(...c); };
export function drawBody(own, p, shownWeight) {
  if (p.bound !== own.skinned) { own.skin?.dispose(); own.skinned = p.bound; own.skin = p.bound ? skinOf(p.bound.model.meshes) : null; }
  if (!own.skin) return;
  const binding = p.bound.binding, names = p.model.skeleton.names;
  own.skin.paint((mesh) => { const j = jointOf(binding, mesh); return j >= 0 ? shownWeight(names[j]) : 0; }, `influence ${names.map(shownWeight).join(' ')}`);
}
export function drawBones(view, own, p, shownWeight) {
  const B = window.BABYLON, { names, parents } = p.model.skeleton;
  const segments = parents.flatMap((q, c) => (q < 0 ? [] : [[q, c]]));
  const at = segments.map((ends) => ends.map((j) => B.Vector3.FromArray(p.drawn[j]))), colors = segments.map(([q]) => { const c = colourOf(shownWeight(names[q])); return [c, c]; });
  if (own.lines && own.lines.count !== segments.length) { own.lines.dispose(); own.lines = null; }
  own.lines = B.MeshBuilder.CreateLineSystem('influence bones', { lines: at, colors, updatable: true, instance: own.lines }, view.scene);
  Object.assign(own.lines, { isPickable: false, layerMask: 1, renderingGroupId: 1, count: segments.length });
}

const influence = {
  id: 'influence',
  reach(view, here) {
    return (bonesOnScreen(view) ?? []).filter((b) => !b.behind).map((b) => ({ key: b.name, d: Math.min(...b.segments.map(([a, e]) => toSegment(here, a, e))) }));
  },
  weightOf: (bone, stroke) => stroke?.get(bone) ?? weightOf(shownClip.value?.influence, bone),
  preview: (stroke) => { clipEditor.painting = stroke ? Object.fromEntries(stroke) : null; },
  keep: (stroke) => { clipEditor.painting = null; run('clip.influence_set', { weights: Object.fromEntries(stroke) }).catch((e) => { clipEditor.status = e.message; }); },
  draw(view, own) {
    const p = view.followed(); if (!p?.drawn) return;
    const has = bodyParts(), shownWeight = (bone) => (has.has(bone) ? weightNow(bone) : 0);
    drawBody(own, p, shownWeight); drawBones(view, own, p, shownWeight);
  },
  stop: (own) => { own.skin?.dispose(); own.lines?.dispose(); },
};

const shown = () => !!clipEditor.path;
defineCommand({
  name: 'clip.influence_paint', label: 'Weight Paint', effect: 'view',
  describe: "Paint the influence of the Clip editor's Clip on the Character in the 3D Viewport, as Blender's Weight Paint: each bone's weight, blue none, red all",
  input: z.object({ on: z.boolean().optional() }),
  poll: () => influencePainting() || shown(),
  run: (_, { on = !influencePainting() }) => {
    if (on && !shown()) throw new CommandError('no Clip shown in the Clip editor');
    if (on) { paintTarget(influence); if (poseMode.on) run('pose.mode_toggle', { on: false }).catch(() => {}); } else if (influencePainting()) paintTarget(null);
  },
});
// (it leaves the mode once no Clip is shown)
watch(() => influencePainting() && shown(), (on) => { if (!on && influencePainting()) paintTarget(null); });

definePanel({ id: 'VIEW3D_PT_influence', editor: 'view3d', region: 'sidebar', category: 'Tool', label: 'Weight Paint', poll: influencePainting, component: InfluencePanel });
definePanel({ id: 'CLIP_PT_influence', editor: 'clip', region: 'sidebar', category: 'Clip', label: 'Influence', poll: shown, component: InfluencePanel });
