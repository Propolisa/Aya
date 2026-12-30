// G, R and S on the Collider shape picked in the Colliders workspace, as Blender's: the SDF package's tool moves it in
// the bind pose, seen through its bone as posed this frame (or in the Rest Position, as the mesh places it), so the shape follows the pointer where it is drawn. While it
// runs only the drawn collider changes; confirming writes the scene once, so it undoes as one step.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { typedChar } from '@/ui/input/drag.js';
import { activePath } from '@/ui/props/active.js';
import { parsePath } from '@/core/paths.js';
import { viewHere } from '@/viewport/instances.js';
import { startTool } from '@propolisa/sdf';
import { authoredPart, bodyCollider } from './collider.js';
import { colliderPick } from './colliders.js';
import { restSkin } from './collider-rest.js';
import { modelOf } from './colliders.commands.js';

const B = () => globalThis.BABYLON;
const AXES = { X: 'x', Y: 'y', Z: 'z' };
const LABELS = { grab: 'Move', rotate: 'Rotate', scale: 'Scale' };

// the Body edited in Properties, its Collider entry and that entry's settings path
function edited() {
  const body = activePath('bodies') && parsePath(activePath('bodies'))[1], edits = state.value.bodies?.[body]?.geometry ?? [];
  const at = edits.findIndex((e) => e.kind === 'collider' && e.enabled);
  return at < 0 ? null : { entry: edits[at], path: `bodies["${body}"].geometry[${at}].settings` };
}
const ready = () => ui.workspace === 'colliders' && colliderPick.id != null && !!edited();

// the followed Character's Collider as it plays: the entry's state, with the skin that places it each step
const liveOf = (p) => p?.bound?.geometry?.applied.find((a) => a.state?.colliders && a.state.skin)?.state ?? null;

// the view seen in a bone's bind pose: its skin matrix this frame carries the bind pose to the view's world
export function boneView(view, skin, joint) {
  const M = B().Matrix.FromArray(skin, 16 * joint), inverse = M.clone().invert(), V = B().Vector3, project = view.projector(true);
  return {
    toScreen: (p) => project(V.TransformCoordinates(V.FromArray(p), M).asArray()),
    ray: (x, y) => { const r = view.rayAt([x, y]); return { origin: V.TransformCoordinates(r.origin, inverse).asArray(), dir: V.TransformNormal(r.direction, inverse).asArray() }; },
  };
}

// the scene shown while the tool runs: the Body's collider with the authored part (its first) made from it
function previewer(live, settings, jointOf) {
  const was = live.colliders;
  return (scene) => { live.colliders = bodyCollider([authoredPart({ ...settings, scene }, jointOf, was.parts[0].mirror), ...was.parts.slice(1)]) ?? was; };
}

function transform(mode) {
  const { entry, path } = edited(), view = viewHere(), p = view?.followed(), live = liveOf(p), names = modelOf(p)?.skeleton.names;
  const joint = names?.indexOf(entry.settings.bones[colliderPick.id]);
  if (!live || !(joint >= 0)) return false;
  const jointOf = (name) => (name == null ? null : names.indexOf(name)), was = live.colliders, show = previewer(live, entry.settings, jointOf);
  const store = {
    read: () => entry.settings.scene,
    write: (scene, _, { preview } = {}) => (preview ? show(scene) : run('data.set', { path: `${path}.scene`, value: scene }).catch(() => {})),
  };
  const at = () => view.toCanvas(pointer.x, pointer.y);
  const skin = restSkin() ?? live.skin;
  const tool = startTool({ store, view: boneView(view, skin, joint), id: colliderPick.id, mode, pointer: at() });
  if (!tool) return false;
  const end = (keep) => { stop(); if (keep) tool.confirm(); else { tool.cancel(); live.colliders = was; } };
  const stop = addModal({
    hints: () => [{ keys: '', label: `${LABELS[mode]}${tool.typed() ? ` [${tool.typed()}|]` : ''}${tool.locked() ? ` along ${tool.locked().toUpperCase()}` : ''}` },
      { keys: 'LMB', label: 'Confirm' }, { keys: 'RMB', label: 'Cancel' }, { keys: 'X Y Z', label: 'Axis' }],
    handle(e) {
      const press = e.value === 'PRESS', c = press && typedChar(e.type);
      if (e.type === 'MOUSEMOVE') tool.pointer(...at());
      else if (press && (e.type === 'LEFTMOUSE' || e.type === 'RET' || e.type === 'NUMPAD_ENTER')) end(true);
      else if (press && (e.type === 'ESC' || e.type === 'RIGHTMOUSE')) end(false);
      else if (press && AXES[e.type]) tool.axis(AXES[e.type]);
      else if (c) tool.type(c);
      else if (press && ['MINUS', 'NUMPAD_MINUS'].includes(e.type)) tool.type('-');
      else if (press && e.type === 'BACK_SPACE') tool.type('Backspace');
      return true;
    },
  });
  return true;
}

defineCommand({
  name: 'collider.transform', label: 'Transform Collider Shape', effect: 'view',
  describe: 'Move, rotate or scale the Collider shape picked in the Colliders workspace with the pointer, as Blender does: X, Y or Z keeps it to an axis of its bone, a typed number gives it exactly',
  input: z.object({ mode: z.enum(['grab', 'rotate', 'scale']).default('grab') }),
  poll: ready,
  run: () => {},
  invoke: (_, { mode }) => transform(mode),
});
