// Paint Capture: Weight Paint (viewport/weight-paint.js) on the playing Character's Mocap layer, what the camera takes
// in. Each bone is one weight, as a Clip's influence paints (a wrist's carries its fingers), and each region of the face
// one more, a dot on the face; the body shows them in Blender's blue to red as the capture plays through them. Painting
// and Body Match set the same weights (match.js), each bone starting at its part's Body Match share.
import { watch } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { paintTarget, painting } from '@/viewport/weight-paint.js';
import { toSegment } from '@/playground/composition.js';
import { bonesOnScreen, colourOf, drawBody, drawBones } from '@/clips/influence-paint.js';
import { FACE_REGIONS, faceKey } from '@/clips/face-regions.js';
import { mocapLayer, setMatch, match, session } from './session.js';
import { keptWeights, weightsOf } from './match.js';

export const capturePainting = () => painting('capture');
// the layer's weights, each bone's own or its part's share
const paintNow = () => { const s = mocapLayer.value?.settings; return s ? weightsOf(s.match, s.weights) : weightsOf(match.value, {}); };
// (the stroke as it plays, else the layer's)
let stroke = null;
export const captureWeight = (key) => stroke?.[key] ?? paintNow()[key] ?? 1;

// each face region's dots in the world: on the canonical face (eye widths of EYE m) in front of the head, turned as the
// shoulders and neck have it
const EYE = 0.064, AHEAD = 0.09, UP = 0.07;
const sub = (a, b) => a.map((v, k) => v - b[k]), unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function faceDots(p) {
  const { names } = p.model.skeleton, at = (n) => p.drawn[names.indexOf(n)];
  const head = at('Head'), neck = at('Neck'), left = at('LeftShoulder'), right = at('RightShoulder');
  if (!head || !neck || !left || !right) return [];
  const up = unit(sub(head, neck)), side = unit(sub(left, right)), ahead = unit(cross(side, up));
  const centre = head.map((v, k) => v + up[k] * UP + ahead[k] * AHEAD);
  return Object.entries(FACE_REGIONS).flatMap(([id, r]) => r.at.map(([x, y]) => ({ key: faceKey(id), at: centre.map((v, k) => v + (side[k] * x + up[k] * y) * EYE) })));
}

const capture = {
  id: 'capture',
  reach(view, here) {
    const p = view.followed(), project = view.projector();
    const bones = (bonesOnScreen(view) ?? []).filter((b) => !b.behind).map((b) => ({ key: b.name, d: Math.min(...b.segments.map(([a, e]) => toSegment(here, a, e))) }));
    const dots = p?.drawn ? faceDots(p).flatMap(({ key, at }) => { const q = project(at); return q ? [{ key, d: Math.hypot(q[0] - here[0], q[1] - here[1]) }] : []; }) : [];
    return [...bones, ...dots];
  },
  weightOf: (key, painted) => painted?.get(key) ?? captureWeight(key),
  preview: (painted) => { stroke = painted ? Object.fromEntries(painted) : null; },
  keep: async (painted) => {
    stroke = null;
    try {
      if (!mocapLayer.value) await setMatch(match.value);
      const s = mocapLayer.value.settings;
      await run('data.set', { path: `${mocapLayer.value.path}.weights`, value: keptWeights(s.match, { ...paintNow(), ...Object.fromEntries(painted) }) });
    } catch (e) { session.status = e.message; }
  },
  draw(view, own) {
    const p = view.followed(); if (!p?.drawn) return;
    drawBody(own, p, captureWeight); drawBones(view, own, p, captureWeight);
    const B = window.BABYLON, dots = faceDots(p);
    if (!own.dots) {
      own.dots = dots.map(() => Object.assign(B.MeshBuilder.CreateSphere('capture face', { diameter: 0.018, segments: 6 }, view.scene), { isPickable: false, layerMask: 1, renderingGroupId: 1 }));
      own.dots.forEach((d) => { d.material = new B.StandardMaterial('capture face', view.scene); d.material.disableLighting = true; });
    }
    dots.forEach(({ key, at }, i) => { own.dots[i].position.fromArray(at); own.dots[i].material.emissiveColor = B.Color3.FromArray(colourOf(captureWeight(key)).asArray()); });
  },
  stop: (own) => { own.skin?.dispose(); own.lines?.dispose(); own.dots?.forEach((d) => { d.material.dispose(); d.dispose(); }); },
};

defineCommand({
  name: 'mocap.capture_paint', label: 'Paint Capture', effect: 'view',
  describe: "Paint what the camera takes in on the playing Character, as Blender's Weight Paint: each bone (a wrist with its fingers) and each region of the face, blue none, red all. The live Character shows it and a recording keeps it",
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on = !capturePainting() }) => {
    if (on && !session.character) throw new CommandError('no Character plays: play one to paint on');
    paintTarget(on ? capture : null);
  },
});
// (it leaves the mode once no Character plays)
watch(() => capturePainting() && session.character, (on) => { if (!on && capturePainting()) paintTarget(null); });
defineCommand({
  name: 'mocap.capture_clear', label: 'Even Out Capture Paint', effect: 'edit', describe: 'Give every bone and region of the face its part\'s mean, as Body Match shows it: the painted gradients made even',
  input: z.object({}), poll: () => Object.keys(mocapLayer.value?.settings.weights ?? {}).length > 0,
  run: () => setMatch(match.value),
});
