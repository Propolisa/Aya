// The screen: each workspace's layout of areas, kept on this device (aya:layout:v1) and never in the document, so undo
// leaves it alone, as in Blender. Its changes are the screen.* commands' work; components only read it.
import { computed, reactive, shallowReactive, toRaw, watch } from 'vue';
import { CommandError } from '@/core/commands.js';
import { editors, ui, workspaces } from '@/ui/registry.js';
import { Saved, collapseToggle, instantiate, leaves, newAreaId, removeArea, repair, siblings, splitArea, swapAreas } from './layout.js';
import { prefJson, setPref } from '../../store/device.js';

const KEY = 'aya:layout:v1';
// Regions as an editor first shows them; an editor's `toolbar: { shown, size, min }` (or `sidebar`) changes them.
const REGIONS = { toolbar: { shown: true, size: 200 }, sidebar: { shown: false, size: 280 }, footer: { shown: true } };
export const REGION_MIN = { toolbar: 120, sidebar: 180 };

export const regionsOf = (id) => {
  const e = editors.get(id) ?? {};
  return Object.fromEntries(Object.entries(REGIONS).filter(([r]) => e[r])
    .map(([r, d]) => [r, { ...d, ...(r !== 'footer' && typeof e[r] === 'object' ? e[r] : {}) }]));
};

const stored = (() => { try { return Saved.parse(prefJson(KEY)); } catch { return Saved.parse({}); } })();
export const screen = reactive({ layouts: {}, owners: {}, gesture: null });
// The main region of each area showing a single-instance editor: where that editor's one instance can go.
export const hosts = shallowReactive(new Map());

export const layout = computed(() => screen.layouts[ui.workspace]);
const fresh = (id) => instantiate(workspaces.get(id).layout, regionsOf);
// a saved layout stands while its workspace's default is the one it was made from; a changed default (an editor added) wins
const defaultOf = (id) => JSON.stringify(workspaces.get(id).layout);
// editors by the ids they had before (an editor's `was`)
const renamed = () => Object.fromEntries([...editors.values()].flatMap((e) => (e.was ?? []).map((old) => [old, e.id])));
const ensure = (id) => (screen.layouts[id] ??= (stored.defaults[id] === defaultOf(id) && repair(stored.layouts[id], renamed())) || fresh(id));

// (a phone: touch first, and too small a screen for areas side by side either way up)
const onPhone = () => !!globalThis.matchMedia?.('(pointer: coarse) and (max-width: 900px), (pointer: coarse) and (max-height: 500px)').matches;

export function startScreen() {
  const params = new URLSearchParams(location.search), asked = params.get('workspace'), phone = onPhone();
  ui.workspace = [asked, phone ? 'play' : stored.workspace].find((id) => workspaces.has(id)) ?? workspaces.keys().next().value;
  if (asked) { params.delete('workspace'); history.replaceState(null, '', `?${params}`.replace(/\?$/, location.pathname)); }
  ensure(ui.workspace);
  // a phone opens playing: Play's 3D Viewport maximized, its regions hidden, however Play was asked for; Back to Previous
  // shows the rest
  const view = phone && ui.workspace === 'play' && leaves(layout.value.tree).find((id) => layout.value.areas[id]?.editor === 'view3d');
  if (view) layout.value.maximized = { area: view, full: true };
  let timer;
  watch([() => screen.layouts, () => ui.workspace], () => {
    clearTimeout(timer);
    timer = setTimeout(() => setPref(KEY, { workspace: ui.workspace, layouts: { ...stored.layouts, ...screen.layouts }, defaults: { ...stored.defaults, ...Object.fromEntries(Object.keys(screen.layouts).map((id) => [id, defaultOf(id)])) } }), 200);
  }, { deep: true });
}

const fail = (message) => { throw new CommandError(message); };
// The area a command acts on: the one named, else the one under the pointer, else the maximized one.
export const areaId = (id) => {
  const { areas, maximized } = layout.value, chosen = id ?? (areas[ui.area] ? ui.area : maximized?.area);
  return areas[chosen] ? chosen : fail(id ? `no area ${id} in this workspace` : 'no area: name one or point at one');
};
const notMaximized = () => layout.value.maximized && fail('not while an area is maximized');
const editorName = (id) => editors.get(id)?.name ?? id;
// A region's state in an area: as stored, or as its editor first shows it.
export const regionState = (area, region) => area.spaces[area.editor]?.[region] ?? regionsOf(area.editor)[region];
const stateToChange = (area, region) => {
  if (!regionsOf(area.editor)[region]) fail(`the ${editorName(area.editor)} has no ${region}`);
  return (area.spaces[area.editor] ??= {})[region] ??= regionsOf(area.editor)[region];
};

export function split(id, direction, factor) {
  notMaximized();
  const { areas, tree } = layout.value, added = newAreaId(areas);
  areas[added] = structuredClone(toRaw(areas[id]));
  layout.value.tree = splitArea(tree, id, added, direction, factor);
  return added;
}

export function join(keep, close) {
  notMaximized();
  if (!siblings(layout.value.tree, keep, close)) fail(`${keep} and ${close} do not share a whole edge`);
  remove(close);
}

export function close(id) {
  notMaximized();
  if (leaves(layout.value.tree).length < 2) fail('the last area cannot close');
  remove(id);
}

const remove = (id) => { layout.value.tree = removeArea(layout.value.tree, id); delete layout.value.areas[id]; };

export const collapse = (id) => { layout.value.tree = collapseToggle(layout.value.tree, id); };
export function swap(a, b) {
  notMaximized();
  if (a === b) fail('an area cannot swap with itself');
  layout.value.tree = swapAreas(layout.value.tree, a, b);
}

export function setEditor(id, editor) {
  if (!editors.has(editor)) fail(`no editor ${editor}; editors: ${[...editors.keys()].join(', ')}`);
  const area = layout.value.areas[id];
  area.editor = editor;
  if (singleIn(area)) screen.owners[editor] = id;
}
// an area's own setting of its editor's (`fallback` until set), and setting it
export const areaSetting = (id, key, fallback) => { const area = layout.value.areas[id]; return area?.settings?.[area.editor]?.[key] ?? fallback; };
export function setAreaSetting(id, key, value) {
  const area = layout.value.areas[id];
  ((area.settings ??= {})[area.editor] ??= {})[key] = value;
}
// whether an area's editor is the one instance there is (an editor's `single`, or single(settings) as this area's
// settings make it, as a 3D Viewport is for Play but not for a Clip)
export const singleIn = (area) => { const single = editors.get(area?.editor)?.single; return typeof single === 'function' ? single(area.settings?.[area.editor] ?? {}) : !!single; };

export function toggleRegion(id, region) {
  const r = stateToChange(layout.value.areas[id], region);
  return (r.shown = !r.shown);
}

export const resizeRegion = (id, region, size) => Object.assign(stateToChange(layout.value.areas[id], region), { size, shown: true });
export const setCategory = (id, region, category) => { stateToChange(layout.value.areas[id], region).category = category; };
export const showRegion = (id, region, category) => Object.assign(stateToChange(layout.value.areas[id], region), { shown: true }, category ? { category } : {});
export const hideRegion = (id, region) => { stateToChange(layout.value.areas[id], region).shown = false; };

export function maximize(id, full) {
  const m = layout.value.maximized;
  if (m?.area === id && m.full === full) backToPrevious(); else layout.value.maximized = { area: id, full };
}

// whether an area in view shows the editor
export const inView = (editor) => {
  const { tree, areas, maximized } = layout.value;
  return (maximized ? [maximized.area] : leaves(tree)).some((id) => areas[id]?.editor === editor);
};

// An area outside the layout's tree, shown maximized for a while: Blender's temporary editors set to Maximized Area.
const temporary = (id) => !leaves(layout.value.tree).includes(id);
export function showTemporary(editor) {
  const { areas, maximized } = layout.value, id = maximized && temporary(maximized.area) ? maximized.area : newAreaId(areas);
  areas[id] = { editor, spaces: areas[id]?.spaces ?? {} };
  layout.value.maximized = { area: id, full: false };
}
// The layout again after a maximized area; a temporary one closes.
export function backToPrevious() {
  const m = layout.value.maximized;
  if (m && temporary(m.area)) delete layout.value.areas[m.area];
  layout.value.maximized = null;
}

export function setWorkspace(id) {
  if (!workspaces.has(id)) fail(`no workspace ${id}; workspaces: ${[...workspaces.keys()].join(', ')}`);
  ensure(id); ui.workspace = id; ui.area = null;
}

// The editor shown: as it is when an area in view shows it, else in the first workspace whose layout has it
export function showEditor(editor) {
  if (inView(editor)) return;
  const has = (id) => Object.values(ensure(id).areas).some((a) => a.editor === editor);
  const id = [...workspaces.keys()].find(has);
  if (id) setWorkspace(id); else showTemporary(editor);
}

export const cycleWorkspace = (step) => {
  const ids = [...workspaces.keys()];
  setWorkspace(ids[(ids.indexOf(ui.workspace) + step + ids.length) % ids.length]);
};

export const resetWorkspace = () => { screen.layouts[ui.workspace] = fresh(ui.workspace); };

// The area a single-instance editor shows in: the last to ask for it while it still shows it, else the first showing it.
export const ownerOf = (editor) => {
  const showing = [...hosts.keys()].filter((id) => layout.value.areas[id]?.editor === editor && singleIn(layout.value.areas[id]));
  return showing.includes(screen.owners[editor]) ? screen.owners[editor] : showing[0] ?? null;
};

// an area header's height in px as laid out, at the resolution scale and density set
let headerProbe = null;
export function headerHeight() {
  headerProbe ??= document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position: fixed; visibility: hidden; height: var(--header-h)' }));
  return headerProbe.getBoundingClientRect().height;
}
