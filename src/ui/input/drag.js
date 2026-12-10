// Dragging values as Blender's transform and number fields do: the pointer moves them (x along the first value, y along
// the second), X Y Z lock the move to one of them, typed numbers give the move exactly, Ctrl snaps it to steps of `snap`,
// Shift makes the pointer finer, Return or the left button confirms, Esc or the right button cancels.
import { addModal, pointer } from './events.js';

const AXES = ['X', 'Y', 'Z'], PRECISE = 0.1;
const DIGITS = { ZERO: 0, ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9 };
export const typedChar = (type) => (type in DIGITS ? String(DIGITS[type]) : /^NUMPAD_\d$/.test(type) ? type.at(-1) : type === 'PERIOD' || type === 'NUMPAD_PERIOD' ? '.' : null);
const round = (v, step) => Math.round(v / step) * step;
const fixed = (v) => String(+v.toFixed(4));

// value: a number or a list of them; speed: change per pixel; snap: Ctrl's step, or a function snapping a value; held:
// the button whose release confirms, when a press started the drag. change(value) as it moves, done(value) or cancel()
// at the end. hints: more keys the hint bar names (a modifier change reads from the pointer, run again as it is pressed
// or let go); toggles: options a key turns on and off, as Blender's modals do, { R: { label, on } }, read by change.
// Returns a function that stops it.
export function dragValue({ value, label = 'Move', speed = 0.01, snap = 1, held, hints = [], toggles = {}, change, done, cancel }) {
  const start = [value].flat(), n = start.length;
  let moved = [0, 0], axis = -1, typed = null, last = { x: pointer.x, y: pointer.y }, running = true;

  const number = () => (typed === null || typed === '-' || typed === '' ? null : +typed);
  // The pointer's move along each value: x and y for the first two, up for a third; one value follows x.
  const along = (i) => (n === 1 ? moved[0] : i < 2 ? moved[i] : -moved[1]);
  const offset = () => start.map((_, i) => {
    if (axis >= 0 && axis !== i) return 0;
    if (number() !== null) return number();
    return pointer.ctrl ? (typeof snap === 'function' ? snap(start[i] + along(i)) - start[i] : round(along(i), snap)) : along(i);
  });
  const current = () => { const o = offset(), v = start.map((s, i) => s + o[i]); return n === 1 ? v[0] : v; };
  // One value shows as it is now, several as the move so far, as Blender's number fields and transform do.
  const text = () => `${label}: ${typed !== null ? `[${typed}|]` : n === 1 ? fixed(current()) : offset().map(fixed).join(', ')}${axis >= 0 ? ` along ${AXES[axis]}` : ''}`;

  function follow() {
    const k = speed * (pointer.shift ? PRECISE : 1);
    moved = [moved[0] + k * (pointer.x - last.x), moved[1] + k * (pointer.y - last.y)];
    last = { x: pointer.x, y: pointer.y };
  }
  function key(e) {
    const a = AXES.indexOf(e.type), c = typedChar(e.type);
    if (toggles[e.type]) { toggles[e.type].on = !toggles[e.type].on; return; }
    if (n > 1 && a >= 0 && a < n) axis = axis === a ? -1 : a;
    else if (c) typed = (typed ?? '') + c;
    else if (e.type === 'MINUS' || e.type === 'NUMPAD_MINUS') typed = typed?.startsWith('-') ? typed.slice(1) : `-${typed ?? ''}`;
    else if (e.type === 'BACK_SPACE' && typed !== null) typed = typed.length > 1 ? typed.slice(0, -1) : null;
  }
  const confirms = (e) => (held ? e.type === held && e.value === 'RELEASE' : e.value === 'PRESS' && e.type === 'LEFTMOUSE')
    || (e.value === 'PRESS' && (e.type === 'RET' || e.type === 'NUMPAD_ENTER'));
  const cancels = (e) => e.value === 'PRESS' && (e.type === 'ESC' || e.type === 'RIGHTMOUSE');

  const remove = addModal({
    hints: () => [{ keys: '', label: text() }, { keys: held ? 'Release' : 'LMB', label: 'Confirm' }, { keys: 'RMB', label: 'Cancel' },
      ...(n > 1 ? AXES.slice(0, n).map((a) => ({ keys: a, label: `${a} Axis` })) : []), { keys: 'Ctrl', label: 'Snap' }, { keys: 'Shift', label: 'Precise' }, ...hints,
      ...Object.entries(toggles).map(([k, t]) => ({ keys: k, label: `${t.label}: ${t.on ? 'on' : 'off'}` }))],
    handle(e) {
      if (confirms(e)) finish(true);
      else if (cancels(e)) finish(false);
      else if (e.type === 'MOUSEMOVE') follow();
      else if (e.value === 'PRESS') key(e);
      if (running) change?.(current());
      return true;
    },
  });
  const stop = () => { running = false; remove(); };
  const finish = (ok) => { stop(); if (ok) done?.(current()); else cancel?.(); };
  return stop;
}
