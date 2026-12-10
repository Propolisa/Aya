// 2D views as Blender's View2D: an element with data-view2d naming a view defined here pans and zooms under the pointer.
// A point p of the view's own space shows at p * zoom + offset in the element.
import { reactive } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { addModal, contextTarget, pointer } from './events.js';

const ZOOM_STEP = 1.2, MIN_ZOOM = 0.05, MAX_ZOOM = 50, PINCH = 100, FRAME_MARGIN = 0.1;
const views = new Map();

// A view: bounds() of everything and selected() of the selection, as { x0, y0, x1, y1 } in its own space (or null).
// axis 'x' keeps the view to its x axis, as a timeline's (Blender's V2D_LOCKZOOM_Y): it zooms, pans and frames along x only.
// zoomRange: the least and most zoom, when its space's unit needs others. corner(): an overlay's [width, height] in px in
// the bottom right that framing keeps clear, beside it or above it as fits more.
/** @param {string} name @param {{ bounds: () => object|null, selected?: () => object|null, axis?: 'x', zoomRange?: number[], corner?: () => number[]|null }} frames */
export function defineView2D(name, frames) {
  const view = reactive({ x: 0, y: 0, zoom: 1, ...frames });
  views.set(name, view);
  return view;
}

const elementAt = (target) => target?.closest?.('[data-view2d]') ?? target?.closest?.('[data-editor], [data-area]')?.querySelector('[data-view2d]');
function viewAt(target = contextTarget()) {
  const el = elementAt(target), view = views.get(el?.dataset.view2d);
  if (!view) throw new CommandError('no 2D view under the pointer');
  return { el, view };
}
const hovered = () => views.has(elementAt(contextTarget())?.dataset.view2d);

const clampZoom = (view, zoom) => { const [least, most] = view.zoomRange ?? [MIN_ZOOM, MAX_ZOOM]; return Math.min(most, Math.max(least, zoom)); };

function zoomAt({ el, view }, factor) {
  const r = el.getBoundingClientRect(), px = pointer.x - r.left, py = pointer.y - r.top;
  const zoom = clampZoom(view, view.zoom * factor), k = zoom / view.zoom;
  Object.assign(view, { zoom, x: px - (px - view.x) * k, y: view.axis === 'x' ? view.y : py - (py - view.y) * k });
}

export function frame({ el, view }, box) {
  if (!box) return;
  const r = el.getBoundingClientRect(), w = Math.max(box.x1 - box.x0, 1e-6), h = Math.max(box.y1 - box.y0, 1e-6), [cw, ch] = view.corner?.() ?? [0, 0];
  const fit = (width, height) => clampZoom(view, (1 - 2 * FRAME_MARGIN) * (view.axis === 'x' ? width / w : Math.min(width / w, height / h)));
  const [width, height] = fit(r.width - cw, r.height) > fit(r.width, r.height - ch) ? [r.width - cw, r.height] : [r.width, r.height - ch], zoom = fit(width, height);
  Object.assign(view, { zoom, x: width / 2 - ((box.x0 + box.x1) / 2) * zoom, y: view.axis === 'x' ? view.y : height / 2 - ((box.y0 + box.y1) / 2) * zoom });
}

// Pans with the pointer until the button that started it is released; a trackpad pans by its own deltas.
function pan(_, __, event) {
  const { view } = viewAt(event?.target);
  const alongY = view.axis !== 'x';
  if (event?.type === 'TRACKPADPAN') { view.x -= event.dx; if (alongY) view.y -= event.dy; return; }
  let last = { x: pointer.x, y: pointer.y };
  const button = event?.type ?? 'MIDDLEMOUSE';
  const stop = addModal({
    hints: [{ keys: 'Release', label: 'Confirm' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') { view.x += pointer.x - last.x; if (alongY) view.y += pointer.y - last.y; last = { x: pointer.x, y: pointer.y }; }
      if ((e.type === button && e.value === 'RELEASE') || e.type === 'ESC') stop();
      return true;
    },
  });
}

const interactive = { effect: 'view', poll: hovered };
defineCommand({ name: 'view2d.pan', label: 'Pan View', describe: 'Move the 2D view under the pointer', ...interactive,
  input: z.object({ dx: z.number().default(0), dy: z.number().default(0) }),
  run: (_, { dx, dy }) => { const { view } = viewAt(); view.x += dx; view.y += dy; }, invoke: pan });

const zoom = (_, { delta }, event) => zoomAt(viewAt(event?.target), ZOOM_STEP ** (delta ?? event?.dy / PINCH));
defineCommand({ name: 'view2d.zoom', label: 'Zoom View', describe: 'Zoom the 2D view under the pointer in (above 0) or out (below 0) by steps', ...interactive,
  input: z.object({ delta: z.number() }), run: zoom, invoke: zoom });

defineCommand({ name: 'view2d.view_all', label: 'Frame All', describe: 'Fit everything in the 2D view under the pointer', ...interactive,
  input: z.object({}), run: () => { const at = viewAt(); frame(at, at.view.bounds()); } });
defineCommand({ name: 'view2d.view_selected', label: 'Frame Selected', describe: 'Fit the selection in the 2D view under the pointer', ...interactive,
  input: z.object({}), run: () => { const at = viewAt(); frame(at, at.view.selected?.()); } });
