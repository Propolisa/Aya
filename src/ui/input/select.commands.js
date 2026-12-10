// Selecting with the pointer in any editor that lists selectable items: elements with data-key inside an element whose
// data-select names a selection defined here. The commands work where the pointer is, as Blender's select operators do.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { contextTarget, pointer } from './events.js';
import { boxGesture, circleGesture, lassoGesture, inRect, inCircle, inLasso } from './gestures.js';

const selections = new Map();
// A selection: selected() gives the selected keys, select(keys) sets them (through the editor's own command). One drawn
// on a canvas finds its items itself: hits(test) the keys of the items whose client box passes test, keyAt(x, y) the
// key under a point. One whose items can be dragged and dropped says how: drag(keys) the items (ui/input/dnd.js) the keys
// are as a drag; a drag from an item then drags the selection, or that item alone, as Blender's File Browser does.
/** @param {string} name @param {{ selected: () => string[], select: (keys: string[]) => unknown, drag?: (keys: string[]) => object[],
 *            hits?: (test: (box: object) => boolean) => string[], keyAt?: (x: number, y: number) => string|undefined }} s */
export const defineSelection = (name, s) => (selections.set(name, s), s);

// The selectable list under the element, or the one in the editor it is in (a header menu acts on its editor's list).
const scopeAt = (el) => el?.closest?.('[data-select]') ?? el?.closest?.('[data-editor], [data-area]')?.querySelector('[data-select]');
export const selectionAt = (el) => selections.get(scopeAt(el)?.dataset.select);
const items = (scope) => [...scope.querySelectorAll('[data-key]')].map((el) => ({ key: el.dataset.key, rect: el.getBoundingClientRect() }));
const here = (event) => event?.target ?? contextTarget();
const hovered = () => !!selectionAt(contextTarget());
const keyAt = (target, selection, event) => (selection.keyAt ? selection.keyAt(event?.x ?? pointer.x, event?.y ?? pointer.y) : target.closest('[data-key]')?.dataset.key);

function at(event) {
  const target = here(event), scope = scopeAt(target), selection = selectionAt(target);
  if (!selection) throw new CommandError('no selectable items under the pointer');
  return { scope, selection, item: keyAt(target, selection, event) };
}
// The key of the item under the pointer, in any selectable list or canvas (for a command that opens it).
export const keyUnder = (event) => { const target = here(event), selection = selectionAt(target); return selection && keyAt(target, selection, event); };

// The selection a gesture makes from the one it started with.
const combine = (start, hits, mode) => (mode === 'set' ? hits : mode === 'add' ? [...new Set([...start, ...hits])] : start.filter((k) => !hits.includes(k)));
const hitsOf = (scope, selection, test) => selection.hits?.(test) ?? [...new Set(items(scope).filter((item) => test(item.rect)).map((item) => item.key))];

// Sets the selection only when it changes, so a gesture redraws the editor no more than it must.
const changes = (selection) => { let last = null; return (keys) => { const id = JSON.stringify(keys); if (id !== last) { last = id; selection.select(keys); } }; };

const anchors = new WeakMap();
function pick({ scope, selection, item }, mode) {
  const selected = selection.selected();
  if (!item) return mode === 'set' && selection.select([]);
  if (mode === 'range' && anchors.has(scope)) {
    const keys = items(scope).map((i) => i.key), [a, b] = [keys.indexOf(anchors.get(scope)), keys.indexOf(item)].sort((x, y) => x - y);
    return selection.select(combine(selected, keys.slice(Math.max(a, 0), b + 1), 'add'));
  }
  anchors.set(scope, item);
  const picked = { set: () => [item], extend: () => combine(selected, [item], 'add'), toggle: () => (selected.includes(item) ? selected.filter((k) => k !== item) : [...selected, item]) };
  selection.select(picked[mode]());
}

const Mode = z.enum(['set', 'add', 'subtract']);
const interactive = { effect: 'view', poll: hovered };

defineCommand({ name: 'ui.select_pick', label: 'Select', describe: 'Select the item under the pointer; extend adds it, toggle adds or removes it, range selects up to it from the last one picked',
  ...interactive, input: z.object({ mode: z.enum(['set', 'extend', 'toggle', 'range']).default('set') }),
  run: (_, { mode }) => pick(at(), mode), invoke: (_, { mode = 'set' }, event) => pick(at(event), mode) });

// From a drag the box starts at its press; from a key or a menu it waits for one.
const box = (_, { mode = 'set' }, event) => {
  const { scope, selection } = at(event), start = selection.selected(), set = changes(selection);
  const apply = (rect, m) => set(combine(start, hitsOf(scope, selection, (b) => inRect(rect, b)), m));
  boxGesture({ from: event?.value === 'CLICK_DRAG' ? event : null, mode, change: apply, done: apply, cancel: () => selection.select(start) });
};
defineCommand({ name: 'ui.select_box', label: 'Box Select', describe: 'Select the items in a box drawn with the pointer', ...interactive,
  input: z.object({ mode: Mode.default('set') }), run: box, invoke: box });

// From a key or a menu it waits for presses; from a drag (a tool's) it paints from its press, set first clearing the selection.
const circle = (_, { mode = 'set' }, event) => {
  const { scope, selection } = at(event), set = changes(selection), from = event?.value === 'CLICK_DRAG' ? event : null;
  if (from && mode === 'set') selection.select([]);
  circleGesture({ from, mode: mode === 'set' ? 'add' : mode, paint: (c, m) => set(combine(selection.selected(), hitsOf(scope, selection, (b) => inCircle(c, b)), m)) });
};
defineCommand({ name: 'ui.select_circle', label: 'Circle Select', describe: 'Select the items a circle passes over while the button is held', ...interactive,
  input: z.object({ mode: Mode.default('set') }), run: circle, invoke: circle });

const lasso = (_, { mode = 'add' }, event) => {
  if (event?.value !== 'CLICK_DRAG') return false;
  const { scope, selection } = at(event), start = selection.selected();
  lassoGesture({ from: event, mode, done: (points, m) => selection.select(combine(start, hitsOf(scope, selection, (b) => inLasso(points, b)), m)) });
};
defineCommand({ name: 'ui.select_lasso', label: 'Lasso Select', describe: 'Select the items inside a lasso drawn with the pointer', ...interactive,
  input: z.object({ mode: Mode.default('add') }), run: () => { throw new CommandError('lasso select is drawn with Ctrl and the right button'); }, invoke: lasso });
