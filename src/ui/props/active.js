// The active datablock of each collection (ui.active), as Blender's context: the one the Properties editor shows. The
// one datablock a change adds or edits becomes the active one, as what an operator works on does in Blender.
import { formatPath, getAt, parsePath } from '@/core/paths.js';
import { types } from '@/core/doc.js';
import { ui } from '@/ui/registry.js';
import { doc, state } from '@/aya.js';

// the kinds another links by a field, as [its collection, the field]: their active one is the active one's, as
// Blender's Data tab shows the active object's data, and choosing another links it (a Character's Body, a Body's Skeleton)
export const LINKED = { bodies: ['characters', 'body.id'], pipelines: ['characters', 'pipeline'], parkour: ['characters', 'parkour'], skeletons: ['bodies', 'skeleton'] };
const linkedId = (collection) => { const [by, field] = LINKED[collection] ?? []; return by && getAt(state.value[by]?.[activeId(by)], parsePath(field)); };

export function activeId(collection) {
  const blocks = state.value[collection] ?? {}, id = linkedId(collection) || ui.active[collection];
  return Object.hasOwn(blocks, id ?? '') ? id : Object.keys(blocks)[0];
}
export const activePath = (collection) => { const id = activeId(collection); return id && formatPath([collection, id]); };

let following = false;
export function followChanges() {
  if (following) return;
  following = true;
  let before = doc.data;
  doc.subscribe((now) => {
    if (doc.editing) return;
    for (const collection of types.keys()) {
      const changed = Object.keys(now[collection] ?? {}).filter((id) => now[collection][id] !== before[collection]?.[id]);
      if (changed.length === 1) ui.active[collection] = changed[0];
    }
    before = now;
  });
}
