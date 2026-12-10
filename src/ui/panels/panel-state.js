// Panel layout per editor and region, kept across reloads: which panels are open, their order and the sidebar's tab.
// View state, so never undone. Header clicks follow Blender: a click toggles a panel, Ctrl click opens it alone among
// its siblings, and dragging on across other headers sets them the same.
import { reactive, watch } from 'vue';
import { prefJson, setPref } from '../../store/device.js';

const KEY = 'aya:panels:v1';
const layouts = reactive(prefJson(KEY));
watch(layouts, (all) => setPref(KEY, all), { deep: true });

export function layoutOf(editor, region) {
  const key = `${editor}:${region}`;
  layouts[key] ??= { open: {}, order: [], tab: null };
  return layouts[key];
}
export const isOpen = (layout, panel) => layout.open[panel.id] ?? !panel.closed;

let collapsing = null;
export function pressHeader(e, layout, panel, siblings) {
  if (e.ctrlKey || e.metaKey) { for (const p of siblings) layout.open[p.id] = p.id === panel.id; return; }
  collapsing = { layout, open: !isOpen(layout, panel) };
  layout.open[panel.id] = collapsing.open;
  addEventListener('pointerup', () => { collapsing = null; }, { once: true });
}
export function crossHeader(layout, panel) {
  if (collapsing?.layout === layout) layout.open[panel.id] = collapsing.open;
}

// A region's panels in their saved order; ones never ordered keep their registration order after them.
export function ordered(layout, panels) {
  const rank = (p, i) => { const at = layout.order.indexOf(p.id); return at < 0 ? layout.order.length + i : at; };
  return panels.map((p, i) => [rank(p, i), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
}
export function reorder(layout, ids, from, to) {
  const moved = [...ids];
  moved.splice(to, 0, ...moved.splice(from, 1));
  layout.order = [...moved, ...layout.order.filter((id) => !moved.includes(id))];
}
