// The keymaps in effect: the registry's, with the person's own changes kept in localStorage aya:keymap as
// { [keymap]: { [itemId]: keys } }. An itemId is 'command {input json}'; '' unbinds an item, an itemId the keymap lacks adds one.
import { ref } from 'vue';
import { keymaps, editors, ui } from '../registry.js';
import { parseKeys, matches, keyText, isMouse } from './keys.js';
import { prefJson, setPref } from '../../store/device.js';

const STORE = 'aya:keymap';
export const overrides = ref(prefJson(STORE));

const sorted = (input = {}) => JSON.stringify(Object.fromEntries(Object.entries(input).sort(([a], [b]) => (a < b ? -1 : 1))));
export const itemId = (command, input = {}) => `${command} ${sorted(input)}`;
const fromId = (id) => { const base = id.replace(/ #\d+$/, ''), at = base.indexOf(' '); return { command: base.slice(0, at), input: JSON.parse(base.slice(at + 1)) }; };

const compiled = new WeakMap();
const compile = (name, items) => {
  const own = overrides.value[name] ?? {}, ids = new Set(), count = {};
  // a second binding of the same command and input is told apart by its number, as 'command {input} #2'
  const defaults = items.map(([keys, command, input = {}]) => {
    const base = itemId(command, input), n = (count[base] = (count[base] ?? 0) + 1), id = n > 1 ? `${base} #${n}` : base;
    ids.add(id); return { keys: own[id] ?? keys, defaults: keys, command, input, id, base };
  });
  const added = Object.entries(own).filter(([id]) => !ids.has(id)).map(([id, keys]) => ({ keys, defaults: '', ...fromId(id), id, base: id }));
  const all = [...defaults, ...added].map((item) => ({ ...item, binding: item.keys ? parseKeys(item.keys) : null }));
  return { all, bound: all.filter((item) => item.binding) };
};
const entryOf = (name) => {
  const items = keymaps.get(name) ?? [];
  let entry = compiled.get(items);
  if (entry?.overrides !== overrides.value) compiled.set(items, (entry = { overrides: overrides.value, ...compile(name, items) }));
  return entry;
};
// A keymap's items as { keys, defaults (as Aya ships them), binding, command, input, id, base (the id without its
// number) }, with the person's changes: the bound ones, or with unbound ones too (keys '', binding null).
export const keymap = (name) => entryOf(name).bound;
export const keymapItems = (name) => entryOf(name).all;

const store = (next) => {
  overrides.value = next;
  setPref(STORE, next);
};
const without = (record, key) => { const { [key]: _, ...rest } = record ?? {}; return rest; };
// An item bound to keys ('' unbinds it); its own keys again drop the change.
export function setKey(name, id, keys) {
  const item = keymapItems(name).find((i) => i.id === id);
  store({ ...overrides.value, [name]: item?.defaults === keys ? without(overrides.value[name], id) : { ...overrides.value[name], [id]: keys } });
}
export const restoreKey = (name, id) => store({ ...overrides.value, [name]: without(overrides.value[name], id) });
// a keymap's items, or every keymap's when no name is given, as Aya ships them
export const restoreKeymap = (name) => store(name ? without(overrides.value, name) : {});

// The keymaps at an element (else the pointer's place), most specific first, as Blender's handlers run them: the
// field's own (data-keymap), the editor's in its main region only, then 'Screen' and 'Window'.
const regionAt = (el) => (el ? el.closest?.('[data-region]')?.dataset.region : ui.region);
// (a key over a button in the main region, a node's row, still reaches the editor's keymaps, as in Blender; the mouse stays the button's)
const inMain = (el, key) => regionAt(el) === 'main' || (key && !!el?.closest?.('[data-region="main"]'));
export const activeKeymaps = (el, key = false) => [el?.closest?.('[data-keymap]')?.dataset.keymap,
  ...(inMain(el, key) ? editors.get(ui.editor)?.keymaps ?? [] : []), 'Screen', 'Window'].filter(Boolean);

export const bindings = (names, event) => names.flatMap((name) => keymap(name).filter((item) => matches(item.binding, event)));

const allKeymaps = () => [...new Set([...activeKeymaps(), ...keymaps.keys()])];
// The key that runs a command with this input, as menus and tooltips show it ('Ctrl Z'); a key before a mouse button.
export function keyFor(command, input = {}) {
  const id = itemId(command, input), items = allKeymaps().flatMap(keymap).filter((item) => item.base === id);
  const item = items.find((i) => !isMouse(i.binding.type)) ?? items[0];
  return item ? keyText(item.binding) : '';
}
