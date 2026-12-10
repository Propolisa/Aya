// Box, circle and lasso gestures as Blender's (WM_gesture_*): modal handlers drawn by the overlay, in client pixels.
// Each reports through its callbacks and ends on Esc or the right button (cancel) or as Blender's modal maps say.
import { shallowRef } from 'vue';
import { addModal, pointer } from './events.js';

// What the overlay draws: { kind: 'box', x0, y0, x1, y1 } | { kind: 'circle', x, y, radius } | { kind: 'lasso', points }
// | { kind: 'cross', x, y } (a box waiting for its press); `subtract` draws it as a deselect.
export const gesture = shallowRef(null);

const isCancel = (e) => e.value === 'PRESS' && (e.type === 'ESC' || e.type === 'RIGHTMOUSE');
const CANCEL = { keys: 'Esc', label: 'Cancel' };

function run({ handle, hints, end }) {
  const remove = addModal({ handle: (e) => (isCancel(e) ? (stop(), end?.(false), true) : handle(e)), hints: [...hints, CANCEL] });
  const stop = () => { remove(); gesture.value = null; };
  return stop;
}

const rectOf = (a, b) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

// A box from a drag's press, or, waiting (B), from the next press: the left button adds, the middle or Shift left subtracts.
// change(rect, mode) as it grows, done(rect, mode) on release, cancel() when given up.
export function boxGesture({ from, mode = 'set', change, done, cancel }) {
  let start = from ? { x: from.x, y: from.y } : null;
  const draw = () => { gesture.value = start ? { kind: 'box', ...rectOf(start, pointer), subtract: mode === 'subtract' } : { kind: 'cross', x: pointer.x, y: pointer.y }; };
  const stop = run({
    hints: from ? [] : [{ keys: 'LMB Drag', label: 'Select' }, { keys: 'MMB Drag', label: 'Deselect' }],
    end: () => cancel?.(),
    handle(e) {
      if (e.type === 'MOUSEMOVE') { draw(); if (start) change?.(rectOf(start, pointer), mode); return true; }
      if (!start && e.value === 'PRESS' && (e.type === 'LEFTMOUSE' || e.type === 'MIDDLEMOUSE')) {
        mode = e.type === 'MIDDLEMOUSE' || e.shift ? 'subtract' : 'add'; start = { x: e.x, y: e.y }; draw(); return true;
      }
      if (start && e.value === 'RELEASE' && /MOUSE$/.test(e.type)) { stop(); done(rectOf(start, pointer), mode); return true; }
      return true;
    },
  });
  draw();
  return stop;
}

// A circle at the pointer: while the left button is held it selects what it passes over, the middle or Shift left
// deselects; the wheel or Numpad +/- resizes it; Return, Esc or the right button ends it. paint(circle, mode) for each move.
// From a drag's press (a tool's) it paints in `mode` at once and ends when that button is released.
export function circleGesture({ radius = 25, from, mode: dragMode = 'add', paint, done }) {
  let mode = from ? dragMode : null;
  const draw = () => { gesture.value = { kind: 'circle', x: pointer.x, y: pointer.y, radius, subtract: mode === 'subtract' }; };
  const apply = () => { draw(); if (mode) paint({ x: pointer.x, y: pointer.y, radius }, mode); };
  const resize = (sign) => { radius = Math.max(1, radius + sign * (2 + radius / 10)); apply(); };
  const stop = run({
    hints: [{ keys: 'LMB', label: 'Select' }, { keys: 'MMB', label: 'Deselect' }, { keys: 'Wheel', label: 'Resize' }, { keys: 'Return', label: 'Confirm' }],
    end: () => done?.(radius),
    handle(e) {
      if (e.type === 'MOUSEMOVE') { apply(); return true; }
      if (e.value === 'PRESS' && (e.type === 'RET' || e.type === 'NUMPAD_ENTER')) { stop(); done?.(radius); return true; }
      if (e.value === 'PRESS' && (e.type === 'LEFTMOUSE' || e.type === 'MIDDLEMOUSE')) { mode = e.type === 'MIDDLEMOUSE' || e.shift ? 'subtract' : 'add'; apply(); return true; }
      if (e.value === 'RELEASE' && (e.type === 'LEFTMOUSE' || e.type === 'MIDDLEMOUSE')) { mode = null; if (from) { stop(); done?.(radius); } return true; }
      if (e.type === 'WHEELUPMOUSE' || e.type === 'NUMPAD_MINUS') resize(-1);
      if (e.type === 'WHEELDOWNMOUSE' || e.type === 'NUMPAD_PLUS') resize(1);
      return true;
    },
  });
  apply();
  return stop;
}

// A lasso from a drag's press, growing with the pointer; done(points, mode) on release.
export function lassoGesture({ from, mode = 'add', done }) {
  const points = [[from.x, from.y]];
  const draw = () => { gesture.value = { kind: 'lasso', points: points.slice(), subtract: mode === 'subtract' }; };
  const stop = run({
    hints: [],
    handle(e) {
      if (e.type === 'MOUSEMOVE') { points.push([pointer.x, pointer.y]); draw(); return true; }
      if (e.value === 'RELEASE' && /MOUSE$/.test(e.type)) { stop(); if (points.length > 2) done(points, mode); return true; }
      return true;
    },
  });
  draw();
  return stop;
}

// Hit tests of an element's box against each gesture.
export const inRect = (r, b) => b.left < r.x1 && b.right > r.x0 && b.top < r.y1 && b.bottom > r.y0;
export const inCircle = (c, b) => Math.hypot(Math.max(b.left - c.x, 0, c.x - b.right), Math.max(b.top - c.y, 0, c.y - b.bottom)) <= c.radius;
export function inLasso(points, b) {
  const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
