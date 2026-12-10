// The browser's input as Blender's events, routed as Blender's window manager routes them: modal handlers first (the
// newest on top), then the keymaps of the editor under the pointer, then 'Screen', then 'Window'. A press nothing took
// becomes a CLICK on release, or a CLICK_DRAG once the pointer moves 3 px; a second press soon after is a DOUBLE_CLICK
// (a PRESS when nothing takes it). Text fields keep their keys and controls their clicks. An event's target is the
// element under the pointer, a key's too, as Blender's events carry the pointer's place; `native` is the DOM event.
import { reactive, ref } from 'vue';
import { keyType, isModifierKey, isMouse } from './keys.js';
import { activeKeymaps, bindings, keymap } from './keymap.js';
import { invoke } from './invoke.js';
import { buttonOf, emulatedKey, emulatedMiddle } from './emulate.js';
import { played } from '@/input/devices.js';

export const DRAG_THRESHOLD = 3, DOUBLE_CLICK_TIME = 350;

// Where the pointer is, what it is over and the modifiers held, for commands that act on what is under the pointer.
export const pointer = reactive({ x: 0, y: 0, target: null, shift: false, ctrl: false, alt: false });

// The element commands act at: the one under the pointer, or, for a command run from a menu, where the menu opened.
let anchored = null;
export const contextTarget = () => anchored ?? pointer.target;
export function withTarget(el, fn) {
  const before = anchored; anchored = el;
  try { return fn(); } finally { anchored = before; }
}

// A modal handler: { handle(event) => true when it used the event, passthrough?: events it leaves go on to the keymaps,
// hints?: [{ keys, label }] or a function giving them, for the status bar }.
export const modals = reactive([]);
// What a press that becomes a drag may start before the keymaps see it (a drag and drop: dnd.js): each takes the
// CLICK_DRAG event and returns true when it started one.
export const dragStarters = [];
// Counts the events modal handlers get, so what shows their state (the status bar) follows it.
export const modalEvents = ref(0);
export function addModal(handler) {
  modals.unshift(handler);
  return () => { const i = modals.indexOf(handler); if (i >= 0) modals.splice(i, 1); };
}

const TEXT = 'input:not([type=checkbox],[type=radio],[type=button],[type=range],[type=color]), textarea, select, [contenteditable]:not([contenteditable=false])';
// (data-own-pointer: an element that handles its own pointer, as a floating card does, never reaching the keymaps under it)
const CONTROLS = `button, a[href], label, summary, [role=button], [role=tab], [role=slider], [role=checkbox], [role=switch], [data-text], [data-own-pointer], ${TEXT}`;
// A dialog or popover of the page (not one of ours, data-dialog) holds the keys while it is open: only 'Window' runs.
const OVERLAY = '[role=dialog]:not([data-dialog]), [role=alertdialog]';
export const isTextField = (el) => !!el?.closest?.(TEXT);
const isControl = (el) => !!el?.closest?.(CONTROLS);
// (a control keeps its own press and scroll, as a field takes the focus for typing, unless a modal holds every press)
const ownsPointer = (el) => modals.every((m) => m.passthrough) && isControl(el);
const overlayOpen = () => !!document.querySelector(OVERLAY);

// Modal handlers, then the keymaps: true when one used the event, 'blocked' when a modal kept it from the keymaps.
export function dispatch(event, { keymaps = true } = {}) {
  if (modals.length) modalEvents.value++;
  for (const modal of [...modals]) {
    if (modal.handle(event)) return true;
    if (!modal.passthrough) return 'blocked';
  }
  return keymaps && bindings(keymapsAt(event.target, !isMouse(event.type)), event).some((item) => invoke(item.command, item.input, event));
}
const keymapsAt = (el, key) => (overlayOpen() ? ['Window'] : activeKeymaps(el, key));
// The editor under the pointer takes this button (a click, a drag), so the page's own text selection and focus wait.
const takesButton = (type, el) => keymapsAt(el).some((name) => keymap(name).some((item) => item.binding.type === type));

const held = new Map();
let last = null, swallowClick = false, rightTaken = false;

const modifiers = (e) => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
const eventOf = (e, type, value, extra) => ({ type, value, ...modifiers(e), ...(emulatedMiddle(e, type) && { alt: false }), x: pointer.x, y: pointer.y, target: e.target, native: e, repeat: false, ...extra });
const track = (e) => Object.assign(pointer, modifiers(e), e.clientX === undefined ? {} : { x: e.clientX, y: e.clientY, target: e.target });

const isDouble = (type, e) => last?.type === type && e.timeStamp - last.time < DOUBLE_CLICK_TIME
  && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DRAG_THRESHOLD * 2;

function pointerdown(e) {
  if (played(e)) return;
  track(e); swallowClick = false;
  const type = buttonOf(e, held);
  if (ownsPointer(e.target)) return;
  if (isTextField(document.activeElement) && !isTextField(e.target)) document.activeElement.blur();
  const double = isDouble(type, e), event = eventOf(e, type, double ? 'DOUBLE_CLICK' : 'PRESS');
  let used = dispatch(event);
  if (!used && double) used = dispatch({ ...event, value: 'PRESS' });
  last = double ? null : { type, x: e.clientX, y: e.clientY, time: e.timeStamp };
  held.set(type, { x: e.clientX, y: e.clientY, target: e.target, native: e, used: !!used, dragged: false });
  if (used === true && modals.length) swallowClick = true;
  const taken = used === true || (!used && takesButton(type, e.target));
  if (taken) e.preventDefault();
  rightTaken = type === 'RIGHTMOUSE' && taken;
}

function pointermove(e) {
  track(e);
  if (modals.length) dispatch(eventOf(e, 'MOUSEMOVE', 'NOTHING'), { keymaps: false });
  for (const [type, press] of held) {
    if (press.used || press.dragged || !press.native || Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD) continue;
    press.dragged = true;
    const event = eventOf(press.native, type, 'CLICK_DRAG', { x: press.x, y: press.y, target: press.target });
    press.used = (!modals.length && dragStarters.some((start) => start(event))) || !!dispatch(event);
  }
}

function pointerup(e) {
  track(e);
  const type = buttonOf(e, held), press = held.get(type);
  held.delete(type);
  if (!press && !modals.length) return;
  if (dispatch(eventOf(e, type, 'RELEASE', { press })) === true && modals.length) swallowClick = true;
  if (press && !press.used && !press.dragged) dispatch(eventOf(press.native, type, 'CLICK', { x: press.x, y: press.y, target: press.target, press }));
}

function wheel(e) {
  track(e);
  if (ownsPointer(e.target)) return;
  const event = trackpad(e) ?? eventOf(e, e.deltaY < 0 ? 'WHEELUPMOUSE' : 'WHEELDOWNMOUSE', 'PRESS');
  if (dispatch(event) === true) e.preventDefault();
}
// A touchpad's two-finger scroll and pinch arrive as wheel events in pixels; a mouse wheel's in whole steps of 50 or more
// (whole but for the float error a display's scaling leaves).
const whole = (v) => Math.abs(v - Math.round(v)) < 1e-3;
function trackpad(e) {
  if (e.deltaMode !== 0) return null;
  if (e.ctrlKey && !whole(e.deltaY)) return eventOf(e, 'TRACKPADZOOM', 'NOTHING', { ctrl: false, dx: 0, dy: -e.deltaY });
  if (e.deltaX === 0 && whole(e.deltaY) && Math.abs(e.deltaY) >= 50) return null;
  return eventOf(e, 'TRACKPADPAN', 'NOTHING', { dx: e.deltaX, dy: e.deltaY });
}

function keydown(e) {
  if (played(e)) return;
  track(e);
  const type = emulatedKey(keyType(e)), text = isTextField(e.target);
  if (text && !modals.length) return;
  const used = dispatch(eventOf(e, type, 'PRESS', { repeat: e.repeat, text: e.key.length === 1 ? e.key : '', target: pointer.target }), { keymaps: !text });
  if (used === true) { e.preventDefault(); e.stopPropagation(); }
  if (!e.repeat && !isModifierKey(type)) held.set(type, { used: !!used });
}

function keyup(e) {
  track(e);
  const type = emulatedKey(keyType(e)), press = held.get(type);
  held.delete(type);
  if (isTextField(e.target) && !modals.length) return;
  dispatch(eventOf(e, type, 'RELEASE', { target: pointer.target }), { keymaps: !!press });
  if (press && !press.used && !isTextField(e.target)) dispatch(eventOf(e, type, 'CLICK', { target: pointer.target }));
}

const click = (e) => { if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); } };
const contextmenu = (e) => { if (rightTaken || modals.length) e.preventDefault(); rightTaken = false; };
// Only the window losing focus drops what is held: a button losing focus to a press (heard here, in capture) must not.
const blur = (e) => { if (e.type === 'blur' && e.target !== window) return; held.clear(); Object.assign(pointer, { shift: false, ctrl: false, alt: false }); };
// Middle-button autoscroll starts on mousedown, which a handled pointerdown does not cancel.
const mousedown = (e) => { if (e.button === 1 && held.get('MIDDLEMOUSE')?.used) e.preventDefault(); };

const LISTENERS = { pointerdown, pointermove, pointerup, pointercancel: blur, wheel, keydown, keyup, click, contextmenu, mousedown, blur };
// (the keys a browser keeps for its tabs with Ctrl, which Blender's keymap uses: Ctrl Numpad 1 for the back view)
const TAB_KEYS = [...'123456789'].flatMap((d) => [`Digit${d}`, `Numpad${d}`]);
const lockTabKeys = () => document.fullscreenElement && navigator.keyboard?.lock?.(TAB_KEYS).catch(() => {});
// Listens on the window, before anything else on the page; in fullscreen it takes the tab keys from the browser.
export function listen() {
  for (const [name, fn] of Object.entries(LISTENERS)) addEventListener(name, fn, { capture: true, passive: name === 'pointermove' });
  document.addEventListener('fullscreenchange', lockTabKeys);
}
