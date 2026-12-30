// The browser's input devices read as Aya's control paths, with no app around them: the press log each device writes,
// the keyboard and mouse as one device, the standard gamepads, and all of them as a game page hears them
// (browserDevices). The app's devices (devices.js) add Play's ownership and focus to these.
import { MOUSE, PAD_BUTTONS, PAD_STICKS, isAxis2 } from './controls.js';

// what is held now, and the presses, repeats and motion since the last frame (a key tapped and let go within one counts)
export function pressLog() {
  const held = new Map(); let presses = new Map(), repeats = new Map(), moved = new Map();
  const bump = (m, path, by = 1) => m.set(path, (m.get(path) ?? 0) + by);
  return {
    down(path, repeat = false) { if (repeat) bump(repeats, path); else if (!held.has(path)) bump(presses, path); held.set(path, 1); },
    up: (path) => held.delete(path),
    held: (path) => held.has(path),
    set: (path, value) => held.set(path, value),
    move(path, [x, y]) { const [a, b] = moved.get(path) ?? [0, 0]; moved.set(path, [a + x, b + y]); },
    clear: () => held.clear(),
    frame() {
      const now = { held: new Map(held), presses, repeats, moved };
      presses = new Map(); repeats = new Map(); moved = new Map();
      return { value: (p) => now.moved.get(p) ?? now.held.get(p) ?? (isAxis2(p) ? [0, 0] : 0), presses: (p) => now.presses.get(p) ?? 0, repeats: (p) => now.repeats.get(p) ?? 0 };
    },
  };
}

// a mouse button's path (mouse/left), null for one Aya does not name
export const mousePath = (button) => { const name = Object.keys(MOUSE).find((k) => MOUSE[k] === button); return name ? `mouse/${name}` : null; };
export const moveMouse = (log, e) => log.move('mouse/delta', [e.movementX, -e.movementY]);
export const turnWheel = (log, e) => log.set('mouse/wheel', -Math.sign(e.deltaY));
// the keyboard and mouse as one device over its log, a wheel's turn read once
export const keyboardDevice = (log) => ({ id: 'keyboard', kind: 'keyboard', label: 'Keyboard and Mouse', connected: () => true,
  frame: () => { const f = log.frame(); log.set('mouse/wheel', 0); return f; } });

export const padAt = (index) => { const pad = globalThis.navigator?.getGamepads?.()[index]; return pad?.connected !== false && pad?.mapping === 'standard' ? pad : null; };
// the standard pads connected now, as device ids
export const padIds = () => [...(globalThis.navigator?.getGamepads?.() ?? [])].flatMap((p, i) => (padAt(i) ? [`gamepad:${i}`] : []));
export function gamepadDevice(index) {
  const value = (pad, control) => {
    const button = PAD_BUTTONS.indexOf(control), axes = PAD_STICKS[control];
    if (axes) return [pad.axes[axes[0]] ?? 0, -(pad.axes[axes[1]] ?? 0)];
    const b = pad.buttons[button];
    return b ? b.value || +b.pressed : 0;
  };
  return { id: `gamepad:${index}`, kind: 'gamepad', get label() { return `Gamepad ${index + 1}${padAt(index) ? ` (${padAt(index).id.replace(/\s*\(.*$/, '')})` : ''}`; },
    connected: () => !!padAt(index), frame: () => { const pad = padAt(index); return { value: (p) => (pad ? value(pad, p.split('/')[1]) : isAxis2(p) ? [0, 0] : 0), presses: () => 0, repeats: () => 0 }; } };
}

// a game page's devices: the keyboard, the mouse on `element` (a click locks the pointer, so it turns the view past the
// screen's edge; Esc lets go) and each standard pad. read(): those connected now, each read once for this frame
export function browserDevices(element = document.body) {
  const log = pressLog(), keyboard = keyboardDevice(log), pads = new Map(), locked = () => document.pointerLockElement === element;
  const key = (down) => (e) => { const path = `keyboard/${e.code}`; if (down) log.down(path, e.repeat); else log.up(path); };
  const button = (down) => (e) => { const path = mousePath(e.button); if (path) log[down ? 'down' : 'up'](path); };
  addEventListener('keydown', key(true));
  addEventListener('keyup', key(false));
  element.addEventListener('mousedown', (e) => { if (!locked()) element.requestPointerLock?.()?.catch?.(() => {}); button(true)(e); });
  addEventListener('mouseup', button(false));
  addEventListener('mousemove', (e) => { if (locked()) moveMouse(log, e); });
  element.addEventListener('wheel', (e) => turnWheel(log, e), { passive: true });
  element.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('blur', log.clear);
  const padOf = (id) => pads.get(id) ?? pads.set(id, gamepadDevice(+id.split(':')[1])).get(id);
  return { read: () => [keyboard, ...padIds().map(padOf)].map((d) => ({ id: d.id, kind: d.kind, frame: d.frame() })) };
}
