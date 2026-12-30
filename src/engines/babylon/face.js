// A packaged Character's face on a game's Babylon model, as the app plays it: its Frames' face on the Body's face cage
// (motion/engines/babylon-face.js) with its Procedural Eyes, Mouth and Lashes (geometry/), its shapes on the model's own
// morph targets. A Body with no cage kept plays the shapes alone.
import { cageInside, loadGnmHead, lookOf, meshFor } from '../../clips/gnm-head.js';
import { faceRig } from '../../motion/engines/babylon-face.js';
import { stepGeometry, takeOff } from '../../geometry/geometry.js';
import { GNM_HEAD } from '../../motion/game/package.js';
import { applyShapes } from './index.js';
import '../../geometry/eyes.js';
import '../../geometry/mouth.js';
import '../../geometry/lashes.js';

const DRAWN = new Set(['eyes', 'mouth', 'lashes']);
const pointsOf = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => flat.slice(3 * i, 3 * i + 3));

/** The face on `bound` (index.js bindSkeleton): step(frame) once its bones are posed. Made before the Character's Body,
 * which draws what this leaves of the model's meshes */
export async function babylonFace(character, bound) {
  const { data, manifest, base } = character.pkg, { cage = [], inside, reach = 0.3, intensity = 1 } = data.body?.face ?? {};
  if (cage.length && manifest?.files?.[GNM_HEAD]) await loadGnmHead(new URL(GNM_HEAD, base).href);
  const points = pointsOf(cage), mesh = cage.length ? meshFor(points) : null;
  if (!mesh) return { step: (frame) => applyShapes(bound, frame.shapes), dispose() {} };
  const edits = (data.body.geometry ?? []).filter((e) => DRAWN.has(e.kind)), rig = faceRig(bound), into = {};
  if (inside?.length) cageInside.set(cage, inside);
  rig.bind(points, reach, mesh);
  const step = (frame) => {
    const raw = frame.face ?? null, look = { ...lookOf(raw, intensity, into), shapes: frame.shapes ?? {} };
    const face = edits.length ? stepGeometry(bound, edits, cage, look, data.body.model) : look.face;
    if (face || rig.playing) rig.play(face, look.components, look.shut, look.gaze);
    applyShapes(bound, frame.shapes);
  };
  step({});
  return { step, dispose() { rig.play(null); takeOff(bound); } };
}
