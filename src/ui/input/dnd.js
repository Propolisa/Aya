// Drag and drop, as Blender's window manager does it. A drag carries items, each { type, value, label }, and editors
// register drop boxes: the item type they take, the editor (or any), an optional poll on the drag and the place under
// the pointer, and what a drop does: a command run with an input made from the items and the place (one input, or a
// list run in turn), or a function. While dragging, the box that would take the drop names itself by the pointer and
// its area is outlined; Esc or the right button cancels.
//
// Drags start where the pointer drags from: an element with v-drag (its getter gives the items), or an item of a
// selectable list whose selection says how its keys drag (defineSelection's drag). Files dragged in from the system
// arrive as items of type 'file' ({ value: File, mime, name }), the same boxes taking them; while held over the page a
// browser tells only their kind, so the label names that.
import { reactive } from 'vue';
import { run } from '@/aya.js';
import { NeedsLocalCopy } from '@/core/library.js';
import { toast } from '@/ui/toast.js';
import { layout } from '@/ui/screen/screen.js';
import { addModal, dragStarters, pointer } from './events.js';
import { selectionAt } from './select.commands.js';

/** @typedef {{ type: string, value: unknown, label?: string, mime?: string }} DragItem */
/** @typedef {{ el: Element, x: number, y: number, area: string, editor: string }} DropPlace */
/** @typedef {{ id: string, type: string, editor?: string, label: (items: DragItem[], at: DropPlace) => string, poll?: (items: DragItem[], at: DropPlace) => boolean,
 *   command?: string, input?: (items: DragItem[], at: DropPlace) => object|object[], drop?: (items: DragItem[], at: DropPlace) => unknown }} DropBox */
export const dropBoxes = new Map();
/** @param {DropBox} box */
export const defineDropBox = (box) => (dropBoxes.set(box.id, box), box);

// the drag in progress: its items, where it is, the box that would take it and the rect of that box's area (for the overlay)
export const dragging = reactive({ items: null, x: 0, y: 0, box: null, label: '', rect: null, from: '' });

export const placeAt = (el, x = pointer.x, y = pointer.y) => {
  const area = el?.closest?.('[data-area]'), id = area?.dataset.area ?? '';
  return { el, x, y, area: id, editor: layout.value.areas[id]?.editor ?? '', rect: area?.getBoundingClientRect() ?? null };
};
// the box that takes these items here, with the items of its type
export function boxFor(items, at) {
  for (const box of dropBoxes.values()) {
    const mine = items.filter((i) => i.type === box.type);
    if (mine.length && (!box.editor || box.editor === at.editor) && (box.poll?.(mine, at) ?? true)) return { box, items: mine };
  }
  return null;
}
// (a drop that fails says why; a linked datablock's own dialog asks for a local copy)
export async function dropOn(items, at) {
  const found = boxFor(items, at); if (!found) return false;
  const { box, items: mine } = found;
  try {
    if (box.drop) await box.drop(mine, at);
    else for (const input of [box.input?.(mine, at) ?? {}].flat()) await run(box.command, input);
    return true;
  } catch (e) { if (!(e instanceof NeedsLocalCopy)) toast(`${box.label(mine, at)}: ${e.message}`); return false; }
}
const describe = (items) => (items.length === 1 ? items[0].label ?? String(items[0].value) : `${items.length} items`);
function hover(x, y, el = document.elementFromPoint(x, y)) {
  const at = placeAt(el, x, y), found = boxFor(dragging.items, at);
  Object.assign(dragging, { x, y, box: found?.box.id ?? null, rect: found ? at.rect : null, label: found ? found.box.label(found.items, at) : `${describe(dragging.items)}: nothing here takes it` });
}

// A drag of items from a press (its button's release drops them); resolves true when they were dropped
export function startDrag(items, { button = 'LEFTMOUSE', from = '' } = {}) {
  if (!items?.length) return null;
  Object.assign(dragging, { items, from }); hover(pointer.x, pointer.y);
  return new Promise((resolve) => {
    const end = () => { stop(); Object.assign(dragging, { items: null, box: null, rect: null, label: '' }); };
    const stop = addModal({
      hints: () => [{ keys: 'Release', label: dragging.box ? dragging.label : 'Cancel' }, { keys: 'Esc', label: 'Cancel' }],
      handle(e) {
        if (e.type === 'MOUSEMOVE') hover(e.x, e.y);
        else if (e.type === button && e.value === 'RELEASE') { end(); dropOn(items, placeAt(document.elementFromPoint(e.x, e.y), e.x, e.y)).then(resolve); }
        else if (e.type === 'ESC' || (e.type === 'RIGHTMOUSE' && e.value === 'PRESS')) { end(); resolve(false); }
        return true;
      },
    });
  });
}

// ---- where drags start: v-drag elements, then items of a selectable list that drags its keys
const getters = new WeakMap();
export const vDrag = {
  mounted: (el, { value }) => { getters.set(el, value); el.dataset.drag = ''; },
  updated: (el, { value }) => getters.set(el, value),
};
function itemsAt(target) {
  const own = target?.closest?.('[data-drag]'); if (own) return getters.get(own)?.() ?? null;
  const selection = selectionAt(target), key = target?.closest?.('[data-key]')?.dataset.key;
  if (!selection?.drag || !key) return null;
  const selected = selection.selected();
  return selection.drag(selected.includes(key) ? selected : [key]);
}
dragStarters.push((event) => event.type === 'LEFTMOUSE' && !!startDrag(itemsAt(event.target), { from: placeAt(event.target).editor }));

// ---- files from the system: dragged over, the box that would take them is shown; dropped, they go to it
const fileItems = (dt, real) => (real ? [...dt.files].map((f) => ({ type: 'file', value: f, mime: f.type, name: f.name, label: f.name }))
  : [...dt.items].filter((i) => i.kind === 'file').map((i) => ({ type: 'file', value: null, mime: i.type, label: `the ${['video', 'image', 'audio'].find((k) => i.type.startsWith(k)) ?? 'file'}` })));
function systemDrag(e) {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  if (e.type === 'dragleave') { if (!e.relatedTarget) Object.assign(dragging, { items: null, box: null, rect: null }); return; }
  if (e.type === 'dragover') { dragging.items = fileItems(e.dataTransfer, false); hover(e.clientX, e.clientY, e.target); e.dataTransfer.dropEffect = dragging.box ? 'copy' : 'none'; return; }
  const items = fileItems(e.dataTransfer, true);
  Object.assign(dragging, { items: null, box: null, rect: null });
  dropOn(items, placeAt(e.target, e.clientX, e.clientY));
}
export function listenSystemDrops() { for (const name of ['dragover', 'dragleave', 'drop']) addEventListener(name, systemDrag); }
