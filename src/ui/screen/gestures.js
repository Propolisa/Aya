// Area actions by pointer, as Blender's action zones: a corner dragged into its own area splits it, into a neighbour
// joins the two (the neighbour closes), and with Ctrl held swaps them. Esc or a right click cancels. Each ends in a
// screen command, so a drag does exactly what the menu, a key or the assistant would.
import { watch } from 'vue';
import { ui } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { siblings } from './layout.js';
import { layout, screen } from './screen.js';

const START = 8;
const HINTS = { split: 'Split', join: 'Join', swap: 'Swap', place: 'Split' };
const boxOf = (el) => { const { left, top, width, height } = el.getBoundingClientRect(); return { left, top, width, height }; };
const areaAt = (x, y) => document.elementsFromPoint(x, y).map((el) => el.closest('[data-area]')).find(Boolean);
const clamp = (f) => Math.min(0.95, Math.max(0.05, f));
const centre = (b) => [b.left + b.width / 2, b.top + b.height / 2];
// The way from one box to another: where a joined area grows.
const toward = (from, to) => {
  const [[x0, y0], [x1, y1]] = [centre(from), centre(to)];
  return Math.abs(x1 - x0) > Math.abs(y1 - y0) ? (x1 > x0 ? 'right' : 'left') : (y1 > y0 ? 'down' : 'up');
};

const splitAt = (el, direction, { clientX: x, clientY: y }) => {
  const box = boxOf(el.querySelector('[data-region=main]') ?? el);
  return { area: el.dataset.area, direction, box, factor: clamp(direction === 'vertical' ? (x - box.left) / box.width : (y - box.top) / box.height) };
};

function cornerGesture(area, start, e) {
  const el = areaAt(e.clientX, e.clientY), target = el?.dataset.area;
  if (!target) return null;
  if (target !== area) {
    const kind = e.ctrlKey ? 'swap' : 'join', box = boxOf(el);
    return { kind, area, target, box, toward: toward(boxOf(document.querySelector(`[data-area="${area}"]`)), box), ok: kind === 'swap' || siblings(layout.value.tree, area, target) };
  }
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  if (Math.hypot(dx, dy) < START) return null;
  return { kind: 'split', ok: true, ...splitAt(el, Math.abs(dx) > Math.abs(dy) ? 'vertical' : 'horizontal', e) };
}

const splitThere = ({ area, direction, factor }) => run('screen.area_split', { area, direction, factor });
const COMMIT = {
  split: splitThere,
  place: splitThere,
  join: ({ area, target }) => run('screen.area_join', { area, target }),
  swap: ({ area, target }) => run('screen.area_swap', { area, target }),
};
const commit = (g) => g?.ok && COMMIT[g.kind](g).catch(() => {});

// The status bar's hints while a gesture runs, as Blender shows a modal operator's keys.
let saved = null;
const hint = (g) => {
  if (!g) return;
  saved ??= ui.hints;
  ui.hints = [{ keys: 'LMB', label: HINTS[g.kind] ?? 'Confirm' }, { keys: 'Esc', label: 'Cancel' }, ...(g.kind === 'place' ? [] : [{ keys: 'Ctrl', label: 'Swap' }])];
};
const unhint = () => { ui.hints = saved ?? []; saved = null; };

// Pointer moves until a confirm (on `confirm`: 'up' or 'down') or a cancel (Esc, a right click, or a touch the browser
// takes back to scroll) ends it.
function modal({ move, confirm }) {
  const listeners = {
    pointermove: (e) => { screen.gesture = move(e) ?? (screen.gesture?.kind === 'place' ? screen.gesture : null); hint(screen.gesture); },
    keydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } },
    pointerdown: (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.button === 2) { addEventListener('contextmenu', (c) => c.preventDefault(), { capture: true, once: true }); end(); } else if (confirm === 'down') end(true);
    },
    pointerup: (e) => { if (confirm === 'up' && e.button === 0) end(true); },
    pointercancel: () => end(),
  };
  const end = (confirmed) => {
    const g = screen.gesture;
    for (const [type, fn] of Object.entries(listeners)) removeEventListener(type, fn, true);
    document.documentElement.classList.remove('select-none'); unhint(); screen.gesture = null;
    if (confirmed) commit(g);
  };
  for (const [type, fn] of Object.entries(listeners)) addEventListener(type, fn, true);
  document.documentElement.classList.add('select-none');
}

export function dragCorner(event, area) {
  if (event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  const start = { x: event.clientX, y: event.clientY };
  hint({ kind: 'split' });
  modal({ move: (e) => cornerGesture(area, start, e), confirm: 'up' });
}

// screen.area_split with interactive set: the edge follows the pointer over any area until a click places it.
export const watchPlacing = () => watch(() => screen.gesture?.kind === 'place' && !screen.gesture.area, (placing) => {
  if (!placing) return;
  const { direction } = screen.gesture;
  hint(screen.gesture);
  modal({ move: (e) => { const el = areaAt(e.clientX, e.clientY); return el && { kind: 'place', ok: true, ...splitAt(el, direction, e) }; }, confirm: 'down' });
});
