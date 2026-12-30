// What the interface is made of, registered where each feature lives, as Blender registers its spaces, panels, menus and
// keymaps. The screen, panels, menus and input map are built from these and nothing else.
import { reactive, shallowReactive } from 'vue';
import { defineRefs } from '../core/refs.js';
import { DEV_SERVER } from '../core/dev-server.js';

// Editors (Blender's space types): `main` fills the area; header, toolbar (T), sidebar (N) and footer are optional regions.
// keymaps: the keymap names active while the pointer is over the editor, most specific first. menus: its header's menus,
// by id. toolbar and sidebar may give { shown, size } as first shown. single: one instance, made when first shown and moved
// between areas. group: its heading in the editor type menu. was: the ids it had before, so saved layouts still show it.
export const editors = shallowReactive(new Map());
/** @param {{ id: string, name: string, icon: object, main: object, header?: object, toolbar?: boolean|object, sidebar?: boolean|object,
 *            footer?: object, keymaps?: string[], menus?: string[], single?: boolean, group?: string, was?: string[] }} e */
export const defineEditor = (e) => (editors.set(e.id, e), e);
defineRefs('editors', () => [...editors.values()].map(({ id, name, icon }) => ({ id, name, icon })));

// Panels, in an editor's region; in the sidebar `category` is the tab. A panel with `parent` is a sub-panel of it.
// hideHeader: drawn as its content alone, as Blender's HIDE_HEADER (a toolbar's tools). menu(ctx): its header's right-click
// menu items, as defineMenu's. order: where it stands among its region's panels, and its tab among the tabs, lowest first,
// as Blender's bl_order (0 by default; equal ones in the order they were defined).
export const panels = shallowReactive(new Map());
/** @param {{ id: string, editor: string, region: 'toolbar'|'sidebar'|'main', label: string, category?: string, parent?: string,
 *            closed?: boolean, hideHeader?: boolean, order?: number, poll?: (ctx: object) => boolean, menu?: (ctx: object) => Array<string|object>, component: object }} p */
export const definePanel = (p) => (panels.set(p.id, p), p);

// Menus list commands by name, so a menu, the F3 search, a key and the assistant all reach the same thing.
// An item: 'command.name' | { command, input?, label?, checked?, disabled? } | { menu: id } | '-' (a separator); a dropdown's choice
// that is no command is { label, checked?, run }.
export const menus = new Map();
/** @param {{ id: string, label: string, items: (ctx: object) => Array<string|object> }} m */
export const defineMenu = (m) => (menus.set(m.id, m), m);

// Keymaps as Blender's: an item is [keys, command, input?], keys as 'ctrl Z', 'shift A', 'F3', 'LEFTMOUSE double'.
// The keymaps of the editor under the pointer come first, then 'Screen', then 'Window'.
export const keymaps = new Map();
export const defineKeymap = (name, items) => (keymaps.set(name, items), name);

// Tools, as Blender's toolbar: what the pointer does in an editor's main region, one active per editor (ui.tools).
// group: tools of a group sit together. placeholder: shown as coming, not yet chosen.
export const tools = shallowReactive(new Map());
/** @param {{ id: string, editor: string, label: string, icon: object, describe: string, group?: string, placeholder?: boolean }} t */
export const defineTool = (t) => (tools.set(t.id, t), t);
defineRefs('tools', () => [...tools.values()].map(({ id, label, describe, icon }) => ({ id, name: label, describe, icon })));

// How a datablock type shows in the Outliner, Properties and pickers, by collection: its icon, detail(block), a few words
// beside a datablock's name, image(block), a small preview, preview(data, refs, at), one drawn live
// from several by weight ([[id, weight]]) at a share of their length (a Clip's pose), and context, the Properties context it stands in (Blender's
// bl_context: object, modifier, data...; ui/props/contexts.js), open(id), which shows one in its own editor (the
// Outliner opens a kind with no context so), label, its tab's name when not the type's, and single: one per project, its
// tab without the header that browses, renames and deletes. A type with none gets a plain icon.
export const typeUIs = new Map();
/** @param {string} collection @param {{ icon: object, context?: string, open?: (id: string) => void, label?: string, single?: boolean, detail?: (block: object) => string, image?: (block: object) => string }} t */
export const defineTypeUI = (collection, t) => (typeUIs.set(collection, t), t);

// Workspaces: a named layout of areas, each an editor id; `layout` is the area tree the screen splits.
export const workspaces = shallowReactive(new Map());
/** @param {{ id: string, name: string, layout: object }} w */
// (devServer: a workspace for what only the dev server has, left out of a static Aya)
export const defineWorkspace = (w) => ((!w.devServer || DEV_SERVER) && workspaces.set(w.id, w), w);
defineRefs('workspaces', () => [...workspaces.values()].map(({ id, name }) => ({ id, name })));

// The interface's part of every command's context: the workspace shown and the area, editor and region under the pointer.
// active: the active datablock id of each collection ({ actions: 'mantle' }); button: the property field last hovered;
// tools: the active tool's id by editor.
export const ui = reactive({ workspace: null, area: null, editor: null, region: null, hints: [], active: {}, button: null, tools: {} });
