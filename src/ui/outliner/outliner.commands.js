// The Outliner's commands, as Blender's outliner operators: activate, select, open and close, rename, delete, copy and
// paste a data path, and switch display mode. They act on the row named, else the row under the pointer.
import { z } from 'zod';
import { defineCommand, CommandError, commands } from '../../core/commands.js';
import { newCommandFor } from '../../core/builtins.js';
import { types } from '../../core/doc.js';
import { getAt, parsePath } from '../../core/paths.js';
import { defineMenu, typeUIs } from '../registry.js';
import { contextOf } from '../props/contexts.js';
import { layoutOf } from '../panels/panel-state.js';
import { MODES, outliner, outlinerRows, blockOf, ancestorsOf } from './outliner.js';

const Path = z.string().optional().meta({ description: 'A row\'s data path, e.g. reviews["cmu/01_01.bvh"]; the row under the pointer when left out' });
const rowsNow = (ctx) => outlinerRows(ctx.doc.data);
const target = (path) => path ?? outliner.hovered ?? outliner.active;
const isBlock = (path) => !!path && parsePath(path).length === 2;
const fail = (message) => { throw new CommandError(message); };

// a row made active: its datablock becomes the active one of its kind, and the Properties editor shows that kind; a kind
// edited in an editor of its own (no Properties context) opens there
function activate(ctx, path) {
  outliner.active = outliner.scrollTo = path;
  const [collection, id] = blockOf(path);
  if (id === undefined) return;
  ctx.ui.active[collection] = id;
  layoutOf('properties', 'main').tab = collection;
  if (!contextOf(collection)) typeUIs.get(collection)?.open?.(id);
}
// every row leading to a data path opened, so it shows
function reveal(path) {
  ancestorsOf(path).forEach((p, depth) => { if ((depth === 0) === outliner.toggled.has(p)) outliner.toggled[depth === 0 ? 'delete' : 'add'](p); });
  outliner.scrollTo = path;
}
const setOpen = (row, open) => { if (row.open !== open) outliner.toggled[outliner.toggled.has(row.path) ? 'delete' : 'add'](row.path); };

const pick = {
  set: (path) => new Set([path]),
  extend: (path) => { const s = new Set(outliner.selected); if (s.has(path)) s.delete(path); else s.add(path); return s; },
  range: (path, rows) => {
    const paths = rows.map((r) => r.path), [a, b] = [paths.indexOf(outliner.active), paths.indexOf(path)].sort((x, y) => x - y);
    return new Set([...outliner.selected, ...paths.slice(Math.max(a, 0), b + 1)]);
  },
};
defineCommand({ name: 'outliner.item_activate', label: 'Select', effect: 'view',
  describe: 'Select a row of the Outliner and make its datablock the active one, which the Properties editor shows; extend toggles it, range selects up to it',
  input: z.object({ path: Path, mode: z.enum(['set', 'extend', 'range']).default('set') }),
  run: (ctx, { path, mode }) => {
    const at = path ?? outliner.hovered;
    if (!at) { if (mode === 'set') outliner.selected = new Set(); return; }
    outliner.selected = pick[mode](at, rowsNow(ctx));
    if (outliner.selected.has(at)) activate(ctx, at);
  } });

defineCommand({ name: 'outliner.select', label: 'Select Rows', describe: 'Select Outliner rows by their data paths', effect: 'view',
  input: z.object({ paths: z.array(z.string()) }), run: (_, { paths }) => { outliner.selected = new Set(paths); } });

const ALL = { select: () => true, deselect: () => false, invert: (p) => !outliner.selected.has(p) };
defineCommand({ name: 'outliner.select_all', label: 'Select All', describe: 'Select every row shown in the Outliner, none, or the inverse', effect: 'view',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert', 'toggle']).default('toggle') }),
  run: (ctx, { action }) => {
    const paths = rowsNow(ctx).filter((r) => r.kind !== 'collection').map((r) => r.path);
    const how = action === 'toggle' ? (outliner.selected.size ? 'deselect' : 'select') : action;
    outliner.selected = new Set(paths.filter(ALL[how]));
  } });

defineCommand({ name: 'outliner.item_openclose', label: 'Open/Close', describe: 'Show or hide what is inside an Outliner row', effect: 'view',
  input: z.object({ path: Path, open: z.boolean().optional().meta({ description: 'Open or close; toggles when left out' }) }),
  run: (ctx, { path, open }) => {
    const row = rowsNow(ctx).find((r) => r.path === target(path)) ?? fail('no row to open or close');
    if (row.expandable) setOpen(row, open ?? !row.open);
  } });

// Blender's select walk: Up and Down move the active row, Left closes it or goes to its parent, Right opens it
const WALK = {
  UP: (rows, i) => rows[i - 1], DOWN: (rows, i) => rows[i + 1],
  LEFT: (rows, i) => { const row = rows[i]; if (row.open) { setOpen(row, false); return row; } return rows.slice(0, i).findLast((r) => r.depth < row.depth); },
  RIGHT: (rows, i) => { const row = rows[i]; if (row.expandable && !row.open) setOpen(row, true); return row; },
};
defineCommand({ name: 'outliner.select_walk', label: 'Walk Select', describe: 'Move the active row of the Outliner up or down, or close and open it', effect: 'view',
  input: z.object({ direction: z.enum(['UP', 'DOWN', 'LEFT', 'RIGHT']) }),
  run: (ctx, { direction }) => {
    const rows = rowsNow(ctx), i = rows.findIndex((r) => r.path === outliner.active), next = i < 0 ? rows[0] : WALK[direction](rows, i);
    if (!next) return;
    outliner.selected = new Set([next.path]);
    activate(ctx, next.path);
  } });

defineCommand({ name: 'outliner.show_active', label: 'Show Active', describe: 'Open the Outliner down to the active row and scroll to it', effect: 'view',
  input: z.object({}), poll: () => !!outliner.active, run: () => reveal(outliner.active) });

defineCommand({ name: 'outliner.display_mode', label: 'Display Mode', describe: 'Show the project\'s datablocks by type, or every value by its data path (Data API)', effect: 'view',
  input: z.object({ mode: z.enum(Object.keys(MODES)) }), run: (_, { mode }) => { outliner.mode = mode; } });

defineCommand({ name: 'outliner.item_rename', label: 'Rename', describe: 'Rename a datablock in the Outliner: its name, typed in place', effect: 'view',
  input: z.object({ path: Path }), poll: () => isBlock(target()),
  run: (_, { path }) => { const at = target(path); if (!isBlock(at)) fail('only a datablock is renamed'); outliner.renaming = at; } });

// the datablocks a delete acts on: those named, else the selected ones, else the one under the pointer
const toDelete = (paths) => paths ?? [...outliner.selected].filter(isBlock).concat(outliner.selected.size ? [] : [outliner.hovered].filter(isBlock));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
defineCommand({ name: 'outliner.delete', label: 'Delete', describe: 'Delete the selected datablocks, as one step', effect: 'destructive',
  input: z.object({ paths: z.array(z.string()).optional().meta({ description: 'Datablock paths; the selected ones when left out' }) }),
  confirm: ({ doc }, { paths }) => { const gone = toDelete(paths); return `Delete ${gone.length === 1 ? doc.get(blockOf(gone[0]))?.name : plural(gone.length, 'datablock')}?`; },
  run: ({ doc }, { paths }) => {
    const gone = toDelete(paths);
    if (!gone.length) fail('nothing to delete: select datablocks first');
    for (const path of gone) {
      const [collection, id] = blockOf(path);
      if (!doc.get([collection, id])) fail(`no ${path}`);
      doc.set([collection, id], undefined);
    }
    outliner.selected = new Set([...outliner.selected].filter((p) => !gone.some((g) => p.startsWith(g))));
    return plural(gone.length, 'datablock');
  } });

const clipboard = () => globalThis.navigator?.clipboard;
defineCommand({ name: 'outliner.copy_path', label: 'Copy Data Path', describe: 'Copy the data path of an Outliner row', effect: 'view',
  input: z.object({ path: Path }),
  run: (_, { path }) => { const at = target(path) ?? fail('no row to copy'); clipboard()?.writeText(at); return at; } });

defineCommand({ name: 'outliner.paste_path', label: 'Paste Data Path', describe: 'Show the value at a data path in the Outliner: opened down to it, selected and active', effect: 'view',
  input: z.object({ path: z.string().optional().meta({ description: 'A data path; the clipboard\'s when left out' }) }),
  run: async (ctx, { path }) => {
    const at = (path ?? await clipboard()?.readText() ?? '').trim();
    if (!at || getAt(ctx.doc.data, parsePath(at)) === undefined) fail(`nothing at ${at || 'an empty path'}`);
    if (parsePath(at).length > 2) outliner.mode = 'data_api';
    reveal(at);
    outliner.selected = new Set([at]);
    activate(ctx, at);
    return at;
  } });

// a datablock shown in its own editor (its type's open: the Node Editor for a Behaviour, the Timeline for a Recording)
const openerOf = (path) => { const [collection, id] = blockOf(path ?? ''); return id !== undefined && typeUIs.get(collection)?.open && (() => typeUIs.get(collection).open(id)); };
defineCommand({ name: 'outliner.item_open', label: 'Open in Editor', describe: 'Show a datablock in its own editor: a Behaviour or Group in the Node Editor, a Recording on the Timeline, a Script in the Text Editor', effect: 'view',
  input: z.object({ path: Path }), poll: () => !!openerOf(target()),
  run: (ctx, { path }) => { const at = target(path), open = openerOf(at); if (!open) fail(`${at ?? 'that'} has no editor of its own`); activate(ctx, at); open(); } });

const newItem = (type) => ({ ...newCommandFor(type), label: `New ${type.name}` });
// (a type with presets, <type>.preset, offers them beside New)
const presetItems = (type) => { const own = `${type.name.toLowerCase()}.preset`; return commands.has(own) ? [{ command: own, label: `New ${type.name} from Preset` }] : []; };
// the right-click menu, by what is under the pointer: a datablock, a collection, a value, or nothing
const hoveredRow = (ctx) => outliner.hovered && rowsNow(ctx).find((r) => r.path === outliner.hovered);
const SELECT = [{ command: 'outliner.select_all', input: { action: 'select' }, label: 'Select All' }, { command: 'outliner.select_all', input: { action: 'deselect' }, label: 'Deselect All' }];
const ROW_ITEMS = {
  block: (row) => [...(openerOf(row.path) ? [{ command: 'outliner.item_open', input: { path: row.path } }, '-'] : []), 'outliner.item_rename', 'outliner.delete', ...(row.link ? [{ command: 'data.make_local', input: { path: row.path } }] : []), '-', 'outliner.copy_path', 'outliner.paste_path'],
  collection: (row) => [newItem(types.get(row.collection)), ...presetItems(types.get(row.collection)), '-', 'outliner.copy_path'],
  field: () => ['outliner.copy_path', 'outliner.paste_path'],
};
defineMenu({ id: 'OUTLINER_MT_context_menu', label: 'Outliner', items: (ctx) => {
  const row = hoveredRow(ctx);
  return [...(row ? [...ROW_ITEMS[row.kind](row), '-'] : ['outliner.paste_path', '-']), ...SELECT, '-', 'outliner.show_active',
    { label: 'Display Mode', items: () => Object.entries(MODES).map(([mode, label]) => ({ command: 'outliner.display_mode', input: { mode }, label, checked: outliner.mode === mode })) }];
} });
