// Menus as Blender's: pull-downs below a button, context menus at the pointer and sub-menus beside their row, run by the
// pointer (a press, drag and release picks an item) or the keys (arrows, Return, accelerator letters, 1 to 9, Space to
// search the menu). A menu item names a command, so it shows the command's label and key and runs it as a key would.
import { reactive, shallowRef } from 'vue';
import { menus } from './registry.js';
import { ctx } from '@/aya.js';
import { commands } from '@/core/commands.js';
import { keyFor } from './input/keymap.js';
import { invoke, available, labelOf } from './input/invoke.js';
import { addModal, pointer, withTarget, DRAG_THRESHOLD } from './input/events.js';

// Blender's timings in ms: sub-menu opening on hover, the grace while the pointer heads for it, and a row's tooltip.
const SUBMENU_DELAY = 200, TOWARDS_TIMEOUT = 1000, TOWARDS_MARGIN = 20, TIP_DELAY = 1000, MARGIN = 8;
// A popup closes once the pointer is this far from every menu, in px.
const QUIT_DISTANCE = 80;

export const levels = reactive([]);
export const tip = shallowRef(null);
const memory = new Map();
let towards = null, removeModal = null, tipTimer = 0, uid = 0;

// a row's element in a drawn menu, by its index among the rows (separators have none)
const rowEl = (menu, index) => menu?.el?.querySelector(`[data-row="${index}"]`);
const resolveItems = (items) => (typeof items === 'string' ? menus.get(items)?.items(ctx) ?? [] : typeof items === 'function' ? items(ctx) : items);

export function rowOf(item) {
  if (item === '-') return { separator: true };
  const it = typeof item === 'string' ? { command: item } : item;
  if (it.run) return { label: it.label, checked: it.checked, run: it.run, describe: it.describe, image: it.image, disabled: !!it.disabled };
  if (it.menu || it.items) {
    const menu = menus.get(it.menu);
    return { label: it.label ?? menu?.label ?? it.menu, submenu: it.menu ?? it.items, disabled: !!it.menu && !menu };
  }
  const input = it.input ?? {}, c = commands.get(it.command);
  return { label: it.label ?? labelOf(it.command), command: it.command, input, path: it.path, checked: it.checked,
    key: it.key ?? keyFor(it.command, input), disabled: !!it.disabled || !available(it.command), describe: it.describe ?? c?.describe,
    variants: it.variants?.map((v) => ({ ...rowOf({ ...it, ...v, variants: null }), icon: v.icon })) };
}

// Blender's accelerator letters: each row takes the first letter of a word no row took before, else any free letter.
export function accelerators(rows) {
  const taken = new Set(), pick = (row, letters) => { const l = letters.find((c) => !taken.has(c)); if (l) { taken.add(l); row.accel = l; } };
  const letters = (row, starts) => [...row.label.toLowerCase().matchAll(starts ? /\b[a-z]/g : /[a-z]/g)].map((m) => m[0]);
  for (const starts of [true, false]) for (const row of rows) if (!row.separator && !row.accel && !row.disabled) pick(row, letters(row, starts));
  return rows;
}

const closeFrom = (level) => {
  for (const menu of levels.slice(level)) clearTimeout(menu.timer);
  levels.splice(level);
  clearTimeout(tipTimer); tip.value = null;
  if (!levels.length) { removeModal?.(); removeModal = null; }
};
export const closeMenus = () => closeFrom(0);

function open(items, anchor, { title, find, held, picked, parent, tabs, tab = 0 } = {}) {
  const level = parent === undefined ? 0 : parent + 1;
  if (tabs) items = tabs[tab].items;
  const target = level ? levels[0].target : pointer.target;
  closeFrom(level);
  const rows = find ? [] : withTarget(target, () => resolveItems(items).filter(Boolean).map(rowOf));
  const menu = { uid: ++uid, rows: find ? rows : accelerators(rows), source: items, anchor, title, find, picked, query: find ? '' : null, active: -1, parentRow: -1,
    held: held && { type: held, x: pointer.x, y: pointer.y }, id: typeof items === 'string' ? items : null, target, tabs, tab };
  levels.push(menu);
  if (find) search(levels[level], '');
  removeModal ??= addModal({ handle });
  return levels[level];
}

// A menu by id or items at an anchor: an element (a pull-down below it), a point (a popup there) or nothing (at the pointer).
// held: the button whose release over a row picks it, when a press opened the menu. find(query): rows for a search menu;
// picked(row) hears which row ran. tabs: [{ label, items }] shown one at a time, the first open (menuIdOrItems unused).
export function openMenu(menuIdOrItems, anchor, { title, find, held, picked, tabs } = {}) {
  const at = anchor instanceof Element ? { kind: 'pulldown', rect: anchor.getBoundingClientRect(), opener: anchor }
    : { kind: 'popup', x: anchor?.x ?? pointer.x, y: anchor?.y ?? pointer.y };
  const menu = open(menuIdOrItems, at, { title: title ?? (at.kind === 'popup' && typeof menuIdOrItems === 'string' ? menus.get(menuIdOrItems)?.label : undefined), find, held, picked, tabs });
  if (at.kind === 'popup' && !find) menu.active = Math.max(0, menu.rows.findIndex((r) => r.label === memory.get(menu.id)));
  return menu;
}

// a menu's tab shown in its place, its rows those of that tab
export function showTab(menu, tab) {
  closeFrom(levels.indexOf(menu) + 1);
  Object.assign(menu, { tab, source: menu.tabs[tab].items, active: -1, rows: accelerators(withTarget(menu.target, () => resolveItems(menu.tabs[tab].items).filter(Boolean).map(rowOf))) });
}

// (placed beside its row once drawn, which may be after keys typed ahead opened it)
function openSubmenu(level, index, fromKeys) {
  const menu = levels[level], row = menu.rows[index];
  if (!row?.submenu || row.disabled) return;
  menu.active = index;
  if (levels[level + 1]?.parentRow === index) return;
  const sub = open(row.submenu, { kind: 'submenu', parent: level, row: index }, { parent: level });
  sub.parentRow = index;
  if (fromKeys) sub.active = sub.rows.findIndex((r2) => !r2.separator);
  towards = { x: pointer.x, y: pointer.y, time: performance.now() };
}

// variant: one of the row's variants (its icons), in its place
export function activate(level, index, fromKeys = false, variant = null) {
  const menu = levels[level], row = variant === null ? menu?.rows[index] : menu?.rows[index]?.variants?.[variant];
  if (!row || row.separator || row.disabled) return;
  if (row.submenu) return openSubmenu(level, index, fromKeys);
  for (const m of levels) if (m.id) memory.set(m.id, m.rows[m.active]?.label);
  if (menu.id) memory.set(menu.id, menu.rows[index].label);
  const { target, picked } = levels[0];
  closeMenus();
  picked?.(row);
  if (row.run) row.run();
  else withTarget(target, () => invoke(row.command, row.input, { type: 'MENU', value: 'NOTHING', x: pointer.x, y: pointer.y, target }));
}

// Blender's mouse_motion_towards_check: rows crossed while heading for the open sub-menu do not take over.
function headingToSubmenu(level) {
  const sub = levels[level + 1]?.el;
  if (!sub || !towards) return false;
  if (Math.hypot(pointer.x - towards.x, pointer.y - towards.y) < 4) return true;
  if (performance.now() - towards.time <= TOWARDS_TIMEOUT) {
    const r = sub.getBoundingClientRect(), m = TOWARDS_MARGIN, o = [towards.x, towards.y], p = [pointer.x, pointer.y];
    const corners = [[r.left - m, r.bottom + m], [r.right + m, r.bottom + m], [r.right + m, r.top - m], [r.left - m, r.top - m]];
    if (corners.some((c, i) => inTriangle(p, o, c, corners[(i + 1) % 4]))) { towards = { ...towards, x: pointer.x, y: pointer.y }; return true; }
  }
  towards = null;
  return false;
}
const inTriangle = ([x, y], a, b, c) => {
  const side = (p, q) => (x - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (y - q[1]);
  const d = [side(a, b), side(b, c), side(c, a)];
  return !(d.some((v) => v < 0) && d.some((v) => v > 0));
};

// the pointer off a row's tip: it goes, or does not come
export const hideTip = () => { clearTimeout(tipTimer); tip.value = null; };

export function hover(level, index) {
  const menu = levels[level];
  if (!menu || menu.active === index || headingToSubmenu(level)) return;
  clearTimeout(menu.timer); clearTimeout(tipTimer); tip.value = null;
  closeFrom(level + 1);
  menu.active = index;
  const row = menu.rows[index];
  if (row?.submenu) menu.timer = setTimeout(() => openSubmenu(level, index), SUBMENU_DELAY);
  else if (row?.describe) tipTimer = setTimeout(() => { tip.value = { row, rect: rowEl(menu, index)?.getBoundingClientRect() }; }, TIP_DELAY);
}

const step = (menu, dir) => {
  const n = menu.rows.length;
  for (let k = 1; k <= n; k++) {
    const i = (((menu.active < 0 ? (dir > 0 ? -1 : 0) : menu.active) + dir * k) % n + n) % n;
    if (!menu.rows[i].separator) { menu.active = i; return; }
  }
};

// Blender's menu search: every row of the menu and its sub-menus whose path and label hold each word typed.
const flatten = (items, path = []) => resolveItems(items).filter(Boolean).map(rowOf).flatMap((row) => (row.separator ? []
  : row.submenu ? flatten(row.submenu, [...path, row.label]) : [{ ...row, path }]));
export const searchRows = (rows, query) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), text = (r) => `${r.path?.join(' ') ?? ''} ${r.label} ${r.command ?? ''} ${r.describe ?? ''} ${r.key ?? ''}`.toLowerCase();
  return rows.filter((r) => words.every((w) => text(r).includes(w)))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || !a.label.toLowerCase().startsWith(words[0] ?? '') - !b.label.toLowerCase().startsWith(words[0] ?? '') || a.disabled - b.disabled);
};

export function search(menu, query) {
  menu.query = query;
  menu.find ??= ((all) => (q) => searchRows(all, q))(withTarget(menu.target, () => flatten(menu.source)));
  menu.rows = withTarget(menu.target, () => menu.find(query));
  menu.active = menu.rows.findIndex((r) => !r.disabled);
  closeFrom(levels.indexOf(menu) + 1);
}

const DIGITS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
function key(menu, event) {
  const level = levels.indexOf(menu), searching = menu.query !== null;
  switch (event.type) {
    case 'ESC': closeMenus(); return true;
    case 'UP_ARROW': case 'DOWN_ARROW': step(menu, event.type === 'DOWN_ARROW' ? 1 : -1); return true;
    case 'HOME': case 'END': menu.active = -1; step(menu, event.type === 'HOME' ? 1 : -1); return true;
    case 'RET': case 'NUMPAD_ENTER': activate(level, menu.active, true); return true;
    case 'LEFT_ARROW': if (searching) return false; if (level > 0) closeFrom(level); return true;
    case 'RIGHT_ARROW': if (searching) return false; if (menu.rows[menu.active]?.submenu) activate(level, menu.active, true); return true;
    case 'SPACE': if (searching) return false; search(menu, ''); return true;
  }
  if (searching || event.ctrl || event.alt) return false;
  const digit = DIGITS.indexOf(event.type), items = menu.rows.flatMap((r, i) => (r.separator ? [] : [i]));
  const index = digit >= 0 ? items[digit] ?? -1 : menu.rows.findIndex((r) => r.accel && r.accel.toUpperCase() === event.type);
  if (index >= 0) activate(level, index, true);
  return index >= 0 || /^[A-Z]$/.test(event.type);
}

const inMenus = (target) => !!target?.closest?.('[data-menu]');
const distance = (el) => { const r = el.getBoundingClientRect(); return Math.hypot(Math.max(r.left - pointer.x, 0, pointer.x - r.right), Math.max(r.top - pointer.y, 0, pointer.y - r.bottom)); };

function handle(event) {
  const menu = levels.at(-1);
  if (!menu) return false;
  if (event.type === 'MOUSEMOVE') {
    if (levels[0].anchor.kind === 'popup' && !levels[0].held && levels.every((m) => m.el && distance(m.el) > QUIT_DISTANCE)) closeMenus();
    return false;
  }
  if (/MOUSE$/.test(event.type) && event.value === 'PRESS') {
    if (inMenus(event.target) || levels[0].anchor.opener?.contains(event.target)) return false;
    closeMenus(); return true;
  }
  if (event.value === 'RELEASE' && event.type === levels[0].held?.type) return released(event);
  return event.value === 'PRESS' && key(menu, event);
}

// The button that opened the menu released over a row, away from where it was pressed: Blender's press, drag and release.
function released(event) {
  const { x, y } = levels[0].held, el = event.target?.closest?.('[data-row]');
  levels[0].held = null;
  if (!el || Math.hypot(pointer.x - x, pointer.y - y) < 2 * DRAG_THRESHOLD) return false;
  const variant = event.target.closest('[data-variant]')?.dataset.variant;
  activate(+el.closest('[data-menu]').dataset.menu, +el.dataset.row, false, variant === undefined ? null : +variant);
  return true;
}

// Where a menu goes, as Blender's popup_block_position: a pull-down below its button, a sub-menu right of its row, a
// popup with the pointer on its remembered row; each flips to the other side only when it lacks room.
export function place(menu, el) {
  const w = el.offsetWidth, h = el.offsetHeight, { anchor } = menu, W = innerWidth, H = innerHeight;
  let x, y;
  if (menu.find) {
    x = anchor.x - w / 2; y = anchor.y - el.querySelector('input').offsetTop - 12;
  } else if (anchor.kind === 'popup') {
    const row = rowEl(menu, Math.max(menu.active, 0));
    x = anchor.x - 0.8 * w; y = anchor.y - (row ? row.offsetTop + row.offsetHeight / 2 : 0);
  } else if (anchor.kind === 'submenu') {
    const parent = levels[anchor.parent], frame = parent.el.getBoundingClientRect(), r = rowEl(parent, anchor.row)?.getBoundingClientRect() ?? frame;
    x = frame.right + w < W ? frame.right - 1 : frame.left - w + 1; y = r.top - 4;
  } else {
    const r = anchor.rect;
    x = r.left; y = r.bottom + h < H || r.top - h < 0 ? r.bottom : r.top - h;
  }
  x = Math.max(MARGIN, Math.min(x, W - MARGIN - w)); y = Math.max(MARGIN, Math.min(y, H - MARGIN - h));
  return { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, maxHeight: `${H - 2 * MARGIN}px` };
}
