// Button prompts, as a game's: an action any device performs (its key, its pad button, a click or tap), shown with the
// glyph of the device in hand (devices.js used). Menus push a layer of actions while they are open; the newest layer
// hears the keys (through the keymap's modal handlers, so a key it binds does nothing else) and every pad's presses.
import { computed, reactive, ref, shallowRef, triggerRef } from 'vue';
import { chirp } from '@/ui/sounds.js';
import { PAD_BUTTONS, LAYOUTS } from './controls.js';
import { padListeners, padTicks, sticks, used } from './devices.js';
import { mapsOf, players } from './players.js';
import { state } from '@/aya.js';
import { addModal, isTextField } from '@/ui/input/events.js';

export const padLayout = () => mapsOf(state.value, players[0]).find((m) => m.device === 'gamepad')?.layout ?? 'xbox';

// a key as a keycap reads it, from the keymap's event types (C, RET, ESC, TAB, LEFT_ARROW)
const SYMBOLS = { dpadUp: '▲', dpadDown: '▼', dpadLeft: '◀', dpadRight: '▶', start: '≡', select: '⧉', leftStick: 'L', rightStick: 'R' };
const STICK_NAMES = { leftStick: 'Left Stick', rightStick: 'Right Stick' };
const KEYCAPS = { RET: 'Enter', ESC: 'Esc', TAB: 'Tab', SPACE: 'Space', LEFT_ARROW: '←', RIGHT_ARROW: '→', UP_ARROW: '↑', DOWN_ARROW: '↓' };
export const keycap = (type) => KEYCAPS[type] ?? type;
// a pad button's glyph: its name on the pad, and for a face button its place (south, east, west, north) for its colour
export function padGlyph(button, layout = padLayout()) {
  const i = PAD_BUTTONS.indexOf(button), face = ['buttonSouth', 'buttonEast', 'buttonWest', 'buttonNorth'].indexOf(button);
  const PS = ['✕', '○', '□', '△'];
  return { name: LAYOUTS[layout].names[i] ?? STICK_NAMES[button] ?? button, text: face < 0 ? SYMBOLS[button] ?? LAYOUTS[layout].names[i] : layout === 'playstation' ? PS[face] : LAYOUTS.xbox.names[face], face: face < 0 ? null : ['south', 'east', 'west', 'north'][face], layout };
}

// ---- action layers: [{ id, label, key (a chord of the keymap's event types: C, Alt C, Shift Alt LEFT_ARROW), pad (a
// button), typing (heard in a text field too), repeat (a held pad button repeats, as a key does), run(), hold(down),
// hidden (a second control for the same thing), back (it goes back: its chirp falls), lead (focused first), nav: false
// (not a button to move to) }]. The newest layer hears the keys and every pad, and gives the status bar its hints. A
// layer pushed with nav has a focused button, as a console menu does: the D-pad, the left stick or the arrow keys move
// it, A or Return runs it; each button's own control still runs it directly.
const layers = [], open = ref(0), top = shallowRef(null);
export const flashed = reactive({ id: null });
const flash = (id) => { flashed.id = id; setTimeout(() => flashed.id === id && (flashed.id = null), 140); };
const fire = (a) => { flash(a.id); chirp(a.back ? 'back' : a.repeat ? 'move' : 'select'); a.run?.(); };
const MODS = ['Shift', 'Ctrl', 'Alt'];
const chord = (key) => { const parts = key.split(' '); return { type: parts.at(-1), mods: MODS.filter((m) => parts.includes(m)) }; };
const matches = (key, e) => { const { type, mods } = chord(key); return type === e.type && MODS.every((m) => mods.includes(m) === !!e[m.toLowerCase()]); };
export const keycaps = (key) => { const { type, mods } = chord(key); return [...mods, keycap(type)].join(' '); };

// ---- the focused button of the newest layer that has one
const navigable = (layer) => (layer?.nav ? layer.actions().filter((a) => a.label && !a.hidden && a.nav !== false) : []);
export const focused = computed(() => { const nav = navigable(top.value); return (nav.find((a) => a.id === top.value.focus) ?? nav.find((a) => a.lead) ?? nav[0])?.id ?? null; });
export function focusOn(id) {
  const layer = top.value; if (!navigable(layer).some((a) => a.id === id) || focused.value === id) return;
  layer.focus = id; triggerRef(top); chirp('move');
}
function moveFocus(by) {
  const nav = navigable(top.value); if (!nav.length) return;
  focusOn(nav[(nav.findIndex((a) => a.id === focused.value) + by + nav.length) % nav.length].id);
}
const runFocused = () => { const a = navigable(top.value).find((x) => x.id === focused.value); if (a) fire(a); return !!a; };
const ARROWS = { UP_ARROW: -1, DOWN_ARROW: 1 };

export function pushActions(actions, { nav = false } = {}) {
  const layer = { actions, nav, focus: null };
  const handle = (e) => {
    // (a key that opened the menu is not one of its choices too)
    if (e.native?.opened) return true;
    if (layers.at(-1) !== layer || e.type.endsWith('MOUSE') || e.value !== 'PRESS') return false;
    used.kind = 'keyboard';
    const typing = isTextField(e.native?.target), a = actions().find((x) => x.key && matches(x.key, e) && (!typing || x.typing));
    if (nav && !typing && !a && ARROWS[e.type] && !e.ctrl && !e.alt) { moveFocus(ARROWS[e.type]); return true; }
    if (nav && !typing && e.type === 'RET' && !e.shift && runFocused()) return true;
    if (!a) return false;
    fire(a); return true;
  };
  const hints = () => actions().filter((a) => a.label && !a.hidden).map((a) => ({ keys: a.key ? keycaps(a.key) : '', pad: a.pad ?? null, label: a.label }));
  layers.push(layer); open.value = layers.length; top.value = layer;
  chirp('open');
  const stop = addModal({ handle, passthrough: true, hints });
  return () => { stop(); layers.splice(layers.indexOf(layer), 1); open.value = layers.length; top.value = layers.at(-1) ?? null; };
}
// (a menu opens over play, not over another menu)
export const layered = () => open.value > 0;
// what a pad player can do from where they are, while no menu is open (PadLegend.vue): [{ id, pad, label, when() }]
export const legend = reactive([{ id: 'menu', pad: 'start', label: 'Menu' }]);
const action = (button) => layers.at(-1)?.actions().find((x) => x.pad === button);

// ---- the newest layer hears every pad's presses; a held button it marks repeat steps as a key repeats (after DELAY, every
// EVERY ms)
const repeats = new Map(), DELAY = 300, EVERY = 60;
const NAV = { dpadUp: -1, dpadDown: 1 };
padListeners.add((c, down, id, now) => {
  const a = action(c);
  if (down && !a && top.value?.nav) {
    if (NAV[c]) return moveFocus(NAV[c]);
    if (c === 'leftStick' && Math.abs(sticks.leftStick[1]) > Math.abs(sticks.leftStick[0])) return moveFocus(sticks.leftStick[1] > 0 ? -1 : 1);
  }
  if (down && c === 'buttonSouth' && top.value?.nav && runFocused()) return;
  if (a?.hold) a.hold(down);
  else if (a && down) { fire(a); if (a.repeat) repeats.set(`${id} ${c}`, now + DELAY); }
});
padTicks.add((id, down, now) => {
  for (const [held, next] of repeats) {
    const [from, c] = held.split(' ');
    if (from !== id) continue;
    if (!down[c] || !action(c)?.repeat) repeats.delete(held);
    else if (now >= next) { fire(action(c)); repeats.set(held, next + EVERY); }
  }
});
