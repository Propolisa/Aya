// Drawn over the followed Character in the 3D Viewport while the Mocap workspace runs: the part of the body the Match
// figure's pointer is over (each of its bones from its joint to the next, in the selection colour), and each contact the
// Mocap layer holds, a small marker labelled with its target ("eye") on the Character's own target, drawn over the
// Character, the hovered one larger.
import { reactive, watch } from 'vue';
import { followed } from '@/playground/character.js';
import { textLabel } from '@/engines/babylon/index.js';
import { bonesOf } from './match.js';
import { TARGETS } from './contacts.js';
import { capture } from './capture.js';
import { viewport } from '../viewport/stage.js';

// part: the Match figure's; contact: the side whose contact the pointer is over
export const hovered = reactive({ part: null, contact: null });

// (MARK: a marker's size and its label's, m)
const MARK = { size: 0.015, label: 0.14, above: 0.035 };
let lines = null, observer = null;
const marks = [];
const scene = () => viewport.camera?.getScene();
const colour = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
function drawPart(p, B) {
  if (!hovered.part) { lines?.dispose(); lines = null; return; }
  const { names, parents } = p.model.skeleton, bones = bonesOf(hovered.part).map((n) => names.indexOf(n)).filter((b) => b >= 0);
  const segments = bones.flatMap((b) => parents.flatMap((q, c) => (q === b ? [[p.joints[b], p.joints[c]].map((v) => B.Vector3.FromArray(v))] : [])));
  if (!segments.length) return;
  const c = B.Color4.FromHexString(`${colour('--select')}ff`);
  if (lines && lines.count !== segments.length) { lines.dispose(); lines = null; }
  lines = B.MeshBuilder.CreateLineSystem('mocap match', { lines: segments, colors: segments.map(() => [c, c]), updatable: true, instance: lines }, scene());
  Object.assign(lines, { isPickable: false, layerMask: 1, renderingGroupId: 1, count: segments.length, isVisible: true });
}
// a contact's marker: a small sphere in the good colour and its label
function markOf(B, s) {
  const ball = B.MeshBuilder.CreateSphere('mocap contact', { diameter: 1, segments: 8 }, s), mat = new B.StandardMaterial('mocap contact', s);
  Object.assign(mat, { emissiveColor: B.Color3.FromHexString(colour('--good')), disableLighting: true });
  Object.assign(ball, { material: mat, isPickable: false, layerMask: 1, renderingGroupId: 3 });
  const label = textLabel(s, 'mocap contact label', { text: colour('--text-hi'), back: colour('--window'), font: getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() }, { size: MARK.label, above: MARK.above, group: 3 });
  return { ball, label, dispose: () => { ball.dispose(); mat.dispose(); label.dispose(); } };
}
function drawContacts(p, B) {
  const touches = (capture.source && p.touches) || [];
  while (marks.length < touches.length) marks.push(markOf(B, scene()));
  marks.forEach((m, i) => {
    const t = touches[i]; m.ball.isVisible = !!t; m.label.show(t && TARGETS[t.id].kind, t?.at); if (!t) return;
    m.ball.position.set(...t.at); m.ball.scaling.setAll(MARK.size * (hovered.contact === t.side ? 1.8 : 1) * (0.4 + 0.6 * t.weight));
  });
}
function draw() {
  const p = followed(), B = window.BABYLON; if (!p?.joints || !B) return;
  drawPart(p, B); drawContacts(p, B);
}
watch(() => !!(hovered.part || capture.source), (on) => {
  const s = scene(); if (!s) return;
  if (on && !observer) observer = s.onBeforeRenderObservable.add(draw);
  if (on) return;
  s.onBeforeRenderObservable.remove(observer); observer = null; lines?.dispose(); lines = null;
  marks.splice(0).forEach((m) => m.dispose());
});
