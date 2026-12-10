// The Clip shown in the Clip editor, played in a Clip viewport's runtime of its own (clip-view.js), or on the Character in
// the 3D Viewport while `character` asks: a clip layer added to its stack for as long, never saved, its clock the editor's
// playhead. With a base, it plays an ephemeral Clip of two
// tracks: the base looping under, the Clip shown over it, adding or replacing as its influence says. A Clip made to
// carry another replaces, so what it carries plays as its own influence says.
import { layerOf } from '../motion/stack.js';
import { ClipBody } from './clip.js';
import { defineClipSource } from './library.js';

// clip: the path shown ('' when none); shown(): that Clip; base: a Clip's key it plays over;
// facing: whose facing the hips keep (the Character's, or the Clip's own); pose: body parts held over the whole Clip
// shown, { parts, values, length } (pose mode's live pose: never kept, gone once the playhead moves)
// character: whether it plays on the Character in the 3D Viewport, over its motion, rather than in a Clip viewport
// corrections: whether the Character's corrections (CORRECTIONS) act on it
export const preview = { clip: '', shown: () => null, base: '', facing: 'character', root: 'origin', corrections: true, speed: 1, loop: true, pose: null, inputs: {}, character: false };
// (the layer kinds that correct a pose after it is played, and the balance, which keeps its centre over its feet)
export const CORRECTIONS = ['foot-placement', 'feet-clear', 'limbs-clear', 'push-out', 'balance'];
export const isOnCharacter = () => preview.character;
export const PREVIEW = 'preview/shown';
// (a base that is no Clip: the rest pose, the Character's own motion muted)
export const REST = '#rest';
const CARRIES = { blend: 'replace' };

// the Clip shown with the live pose laid over it, made again only when either changes
let posed = null;
function withPose(shown) {
  if (!shown || !preview.pose) return shown;
  if (posed?.shown !== shown || posed.pose !== preview.pose) {
    const { parts, values, length } = preview.pose, strip = { clip: { influence: CARRIES, data: { body: { fps: 1 / length, parts, values } } } };
    posed = { shown, pose: preview.pose, clip: Object.freeze(ClipBody.parse({ influence: CARRIES, tracks: [{ name: 'Clip', strips: [{ clip: shown }] }, { name: 'Pose', strips: [strip] }] })) };
  }
  return posed.clip;
}

let made = null;
function composed() {
  const shown = withPose(preview.shown()); if (!shown || !preview.base || preview.base === REST) return shown ?? undefined;
  if (made?.shown !== shown || made.base !== preview.base) {
    made = { shown, base: preview.base, clip: Object.freeze(ClipBody.parse({ influence: CARRIES, tracks: [{ name: 'Base', strips: [{ clip: preview.base, repeat: 1e4 }] }, { name: 'Shown', strips: [{ clip: shown }] }] })) };
  }
  return made.clip;
}
defineClipSource({ owns: (key) => key === PREVIEW, get: composed });

const LAYER = 'Clip Preview';
export const previewLayers = () => (preview.clip ? [{ ...layerOf('clip', { clip: PREVIEW, follow: true, rest: preview.base === REST, root: preview.root, facing: preview.facing, speed: preview.speed, loop: preview.loop, inputs: preview.inputs }, LAYER), blend: { time: 0.2, curve: 'smooth' } }] : []);
// (played over the Rest Pose, its layer is isolated: no other node, as Foot Placement, acts on it; on the Character, in
// the view nodes/view.js asks of it, and in a Clip viewport's runtime, as its own)
// (on the Character, or in a Clip viewport's runtime: `onCharacter` says which asks)
export const previewMuted = (onCharacter = true) => (preview.character === onCharacter && preview.clip && !preview.corrections ? CORRECTIONS : []);
export const previewIsolated = (onCharacter = true) => (preview.character === onCharacter && preview.clip && preview.base === REST ? [`/${LAYER}`] : []);
