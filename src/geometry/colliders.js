// The Colliders workspace's own state: the shape picked in its Collider panel, and whether the view shows the model in
// its Rest Position (its bind pose, where the shapes are kept) as Blender's Armature does. While a shape is picked there,
// the view's keys edit it (G, R, S) rather than drive the Character, as Weight Paint takes them.
import { reactive, watchEffect } from 'vue';
import { ui } from '@/ui/registry.js';
import { ownership } from '@/input/devices.js';

export const colliderPick = reactive({ id: null });
export const colliderView = reactive({ rest: false });
export const restShown = () => (colliderView.rest && ui.workspace === 'colliders') || ui.workspace === 'body';
watchEffect(() => ownership.modes[ui.workspace === 'colliders' && colliderPick.id != null ? 'add' : 'delete']('collider edit'));

// (for scripts that check the workspace)
globalThis.aya = { ...globalThis.aya, colliderPick, colliderView };
