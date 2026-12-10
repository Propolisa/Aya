// F3, as Blender's menu search: every menu entry under the path a person knows ('Edit > Undo History'), then the commands
// no menu holds under the editor whose keys run them, then the project's datablocks and the clips. Menus of editors other
// than the one under the pointer and commands only the mouse runs (click select, lasso) are left out. With nothing typed
// it lists what was picked last, then the menus.
import { call, commands } from '@/core/commands.js';
import { types } from '@/core/doc.js';
import { ctx } from '@/aya.js';
import { editors, keymaps, menus, ui } from './registry.js';
import { itemId, keymap } from './input/keymap.js';
import { isMouse } from './input/keys.js';
import { rowOf, searchRows } from './menu.js';
import { prefJson, setPref } from '../store/device.js';

const LIMIT = 50, CLIPS = 12, RECENT = 'aya:recent', KEEP = 10;
const [MENU, COMMAND, DATA, CLIP] = [0, 1, 2, 3];

const bound = (test) => [...keymaps.keys()].filter((name) => keymap(name).some(test));
const editorOf = (test) => bound(test).map((name) => [...editors.values()].find((e) => e.keymaps?.includes(name))?.name).find(Boolean);
const mouseOnly = (command) => {
  const items = [...keymaps.keys()].flatMap((name) => keymap(name).filter((i) => i.command === command));
  return items.length > 0 && items.every((i) => isMouse(i.binding.type));
};

// Menus no other menu opens: the top bar's first, context menus last and named after the editor they belong to.
const ORDER = (id) => (id.startsWith('TOPBAR_') ? 0 : id.endsWith('_context_menu') ? 2 : 1);
const calledBy = (id) => (i) => i.command === 'wm.call_menu' && i.input.name === id;
const here = (m) => ![...editors.values()].some((e) => e.id !== ui.editor && (e.menus?.includes(m.id) || e.keymaps?.some((k) => keymap(k).some(calledBy(m.id)))));
function menuRows(shown = here) {
  const all = [...menus.values()], opened = new Set(all.flatMap((m) => m.items(ctx).map((i) => i?.menu).filter(Boolean))), rows = new Map();
  const walk = (items, path) => {
    for (const item of items) {
      if (!item || item === '-') continue;
      if (item.menu) { walk(menus.get(item.menu)?.items(ctx) ?? [], [...path, item.label ?? menus.get(item.menu)?.label]); continue; }
      const row = rowOf(item), id = itemId(row.command, row.input);
      if (!rows.has(id)) rows.set(id, { ...row, path, rank: MENU });
    }
  };
  for (const m of all.filter((m) => !opened.has(m.id) && shown(m)).sort((a, b) => ORDER(a.id) - ORDER(b.id))) {
    walk(m.items(ctx), [editorOf(calledBy(m.id)) ?? m.label]);
  }
  return [...rows.values()];
}

const commandRows = (inMenus) => [...commands.values()].filter((c) => !inMenus.has(c.name) && !mouseOnly(c.name))
  .map((c) => ({ ...rowOf({ command: c.name, path: [editorOf((i) => i.command === c.name)].filter(Boolean) }), rank: COMMAND }));
const datablockRows = () => [...types.values()].flatMap((t) => Object.values(ctx.doc.get([t.collection]) ?? {}).map((b) => {
  const path = `${t.collection}["${b.id}"]`;
  return { ...rowOf({ command: 'data.get', input: { path }, label: b.name, path: [t.name], describe: path }), rank: DATA };
}));
function clipRows(query) {
  if (query.trim().length < 2 || !commands.has('motions.find')) return [];
  try {
    return call(ctx, 'motions.find', { q: query.trim(), limit: CLIPS })
      .map((c) => ({ ...rowOf({ command: 'motions.open', input: { clip: c.key }, label: c.name, path: ['Clip', c.set], describe: c.key }), rank: CLIP }));
  } catch { return []; }
}

const recentIds = () => prefJson(RECENT, []);
const idOf = (row) => itemId(row.command, row.input);
export const remember = (row) => {
  setPref(RECENT, [idOf(row), ...recentIds().filter((id) => id !== idOf(row))].slice(0, KEEP));
};

export function find(query) {
  const fromMenus = menuRows(), inMenus = new Set(menuRows(() => true).map((r) => r.command));
  const rows = [...fromMenus, ...commandRows(inMenus), ...datablockRows()];
  if (query.trim()) return [...searchRows(rows, query), ...clipRows(query)].slice(0, LIMIT);
  const recent = recentIds().map((id) => rows.find((r) => idOf(r) === id)).filter(Boolean);
  return [...recent, ...rows.filter((r) => !recent.includes(r) && !r.disabled && r.rank === MENU)].slice(0, LIMIT);
}
