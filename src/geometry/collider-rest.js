// The Rest Position in the Colliders workspace: the followed Character's skinned meshes drawn by copies on a skeleton of
// their own at rest, unlinked from the bones it plays, the meshes themselves hidden and untouched, so the Body's geometry
// stack still reads them (the parts it draws from them follow their visibility). The rest skin is read off a copy as the
// playing one is (skinOf), so the collider sits on the model exactly as it does in play.
import { watch } from 'vue';
import { viewHere } from '@/viewport/instances.js';
import { skinOf } from './cloth/babylon.js';
import { restShown } from './colliders.js';

let shown = null;
function showRest(p) {
  const meshes = p.bound.model.meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0);
  const skeleton = meshes[0].skeleton.clone(`${meshes[0].skeleton.name} (rest)`);
  skeleton.bones.forEach((b) => b.linkTransformNode(null));
  skeleton.returnToRest();
  const copies = meshes.map((m) => Object.assign(m.clone(`${m.name} (rest)`, m.parent, true), { skeleton }));
  const hidden = p.bound.model.meshes.filter((m) => m.isVisible);
  hidden.forEach((m) => { m.isVisible = false; });
  return { p, bound: p.bound, skeleton, copies, hidden, skin: null };
}
function hideRest() {
  if (!shown) return;
  shown.copies.forEach((c) => c.dispose(false, false));
  shown.skeleton.dispose();
  shown.hidden.forEach((m) => { m.isVisible = true; });
  shown = null;
}
// (made again when the Character is bound anew, as a changed Body binds it)
function sync() {
  const p = restShown() ? viewHere()?.followed() : null;
  if (shown && (shown.p !== p || shown.bound !== p?.bound)) hideRest();
  if (p?.bound && !shown) shown = showRest(p);
}
watch(restShown, sync);
setInterval(() => { if (restShown() || shown) sync(); }, 250);

/** the model as drawn at rest, none when it is not */
export const restCopies = () => shown?.copies ?? NONE;
const NONE = [];
/** the skin of the Rest Position as shown (every joint's bind pose into the world), or null when it is not */
export function restSkin() {
  if (!shown) return null; shown.skin = skinOf(shown.copies[0], shown.skin ?? undefined); const lower = lowerBy(); for (let i = 13; lower && i < shown.skin.length; i += 16) shown.skin[i] -= lower; return shown.skin;
}
let lowerBy = () => 0;
/** `by()` answers how much lower it stands than the model does, metres: by its shoes' soles, while a body is seen without them */
export const standsLower = (by) => { lowerBy = by; };
