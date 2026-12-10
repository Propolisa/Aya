// The devices players have, each read once a frame as { value(path), presses(path), repeats(path) }: the keyboard and
// mouse, each gamepad by its index in navigator.getGamepads() (standard mapping), and the Play area's touch widgets.
// While Play owns the input (a Character plays), a key or touch the player's maps bind is theirs alone: the stage's page,
// which reads the same keys and widgets itself, does not hear it too.
import { reactive, watchEffect } from 'vue';
import { MOUSE, PAD_BUTTONS, PAD_STICKS, isAxis2 } from './controls.js';

export const devices = new Map();
// owned: whether Play owns the input now; bound(path): whether the players' maps bind a control
export const ownership = { owned: false, bound: () => false };
export const owns = (path) => ownership.owned && ownership.bound(path);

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

// (keys typed into a field or a menu are theirs)
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=listbox], [role=menu], [role=dialog]';
export const heard = (e) => !e.defaultPrevented && !e.target?.closest?.(TYPING);
const inPlay = (e) => document.pointerLockElement || e.target?.closest?.('#play');
// whether the keyboard drives the Characters: the 3D Viewport has the focus, the pointer is over it, or it locks the pointer
let over = false;
export const attending = () => !!(document.pointerLockElement || over || document.activeElement?.closest?.('#play'));
// whether a key or mouse button event is Play's alone: bound by a player's map while a Character plays, and heard by
// the stage, so the editor's keymap leaves it (Blender's N is the sidebar, a player's N may sit)
export const played = (e) => {
  const mouse = e.pointerType === 'mouse' && Object.keys(MOUSE).find((k) => MOUSE[k] === e.button), path = e.code ? `keyboard/${e.code}` : mouse && `mouse/${mouse}`;
  return !!path && owns(path) && heard(e) && (e.code ? attending() : !!inPlay(e));
};

// Heard on the window as events arrive, after the interface's keymap (which takes the keys it binds first)
// (as third-person games: a press on the view while one plays captures the mouse, so it turns the view past the screen's
// edge; Esc lets go)
function lockPlay(target) {
  const driven = target?.id === 'view' && (target.closest('#play')?.dataset.character || document.getElementById('drive')?.checked);
  if (driven && document.pointerLockElement !== target) target.requestPointerLock?.()?.catch?.(() => {});
}
function keyboardMouse() {
  const log = pressLog(), on = (name, f) => addEventListener(name, f, { capture: true }), device = {};
  const key = (down) => (e) => {
    const ours = heard(e) && attending(), path = `keyboard/${e.code}`;
    if (!down) log.up(path);
    if (!ours) return;
    if (down) log.down(path, e.repeat);
    // (a key Play owns does nothing else: F1 opens no browser help)
    if (e.code === 'Space' || owns(path)) e.preventDefault();
    if (owns(path)) e.stopPropagation();
  };
  on('keydown', key(true)); on('keyup', key(false));
  // (buttons read from pointer events: a view that handles a pointerdown cancels the mouse events after it; a button
  // pressed or let go while another is held comes as a pointermove)
  const buttons = (e) => {
    if (e.pointerType !== 'mouse' || e.button < 0) return;
    const name = Object.keys(MOUSE).find((k) => MOUSE[k] === e.button), path = `mouse/${name}`, down = !!(e.buttons & (1 << [0, 2, 1, 3, 4][e.button]));
    if (!name || (down && !inPlay(e))) return;
    if (down) lockPlay(e.target);
    log[down ? 'down' : 'up'](path);
    // (a release is always heard, so a press never sticks, but taken from the interface only in play)
    if (owns(path) && inPlay(e)) e.stopPropagation();
  };
  on('pointerdown', buttons); on('pointerup', buttons); on('pointermove', buttons);
  // (a right button the players bind, aiming a bow, opens no menu in play)
  on('contextmenu', (e) => { if (inPlay(e) && owns('mouse/right')) { e.preventDefault(); e.stopPropagation(); } });
  on('mousemove', (e) => { if (inPlay(e)) { log.move('mouse/delta', [e.movementX, -e.movementY]); } });
  on('wheel', (e) => { if (inPlay(e)) log.set('mouse/wheel', -Math.sign(e.deltaY)); });
  // (a key held as the window loses focus never sends its keyup; one held as the view loses attention is let go)
  on('blur', (e) => { if (e.target === window) log.clear(); });
  const attend = () => { const was = attending(); return () => { if (was && !attending()) log.clear(); }; };
  on('pointerover', (e) => { const after = attend(); over = !!e.target?.closest?.('#play'); after(); });
  on('focusout', () => { const after = attend(); setTimeout(after); });
  document.addEventListener('pointerlockchange', () => { if (!attending()) log.clear(); });
  document.addEventListener('visibilitychange', log.clear);
  return Object.assign(device, { id: 'keyboard', kind: 'keyboard', label: 'Keyboard and Mouse', connected: () => true, frame: () => { const f = log.frame(); log.set('mouse/wheel', 0); return f; } });
}

// the touch widgets (input/PlayControls.vue) as one device, connected on a touch screen
export const touchLog = pressLog();
export const touchState = reactive({ stick: [0, 0], slide: [0, 0] });
const touchDevice = () => ({ id: 'touch', kind: 'touch', label: 'Touch', connected: () => !!globalThis.matchMedia?.('(pointer: coarse)').matches,
  frame: () => { touchLog.set('touch/stick', [...touchState.stick]); touchLog.set('touch/slide', [...touchState.slide]); return touchLog.frame(); } });

export const padAt = (index) => { const pad = globalThis.navigator?.getGamepads?.()[index]; return pad?.connected !== false && pad?.mapping === 'standard' ? pad : null; };
// the standard pads connected now, as device ids
export const padIds = () => [...(globalThis.navigator?.getGamepads?.() ?? [])].flatMap((p, i) => (padAt(i) ? [`gamepad:${i}`] : []));
function gamepadDevice(index) {
  const value = (pad, control) => {
    const button = PAD_BUTTONS.indexOf(control), axes = PAD_STICKS[control];
    if (axes) return [pad.axes[axes[0]] ?? 0, -(pad.axes[axes[1]] ?? 0)];
    const b = pad.buttons[button];
    return b ? b.value || +b.pressed : 0;
  };
  return { id: `gamepad:${index}`, kind: 'gamepad', get label() { return `Gamepad ${index + 1}${padAt(index) ? ` (${padAt(index).id.replace(/\s*\(.*$/, '')})` : ''}`; },
    connected: () => !!padAt(index), frame: () => { const pad = padAt(index); return { value: (p) => (pad ? value(pad, p.split('/')[1]) : isAxis2(p) ? [0, 0] : 0), presses: () => 0, repeats: () => 0 }; } };
}

// a device by id, made the first time it is asked for: the keyboard is listened to from then on
export function deviceOf(id) {
  if (!devices.has(id)) devices.set(id, id === 'keyboard' ? keyboardMouse() : id === 'touch' ? touchDevice() : gamepadDevice(+id.split(':')[1]));
  return devices.get(id);
}
export const kindOf = (id) => id.split(':')[0];

// ---- the device in hand, and every pad read once a frame for anything that follows the player's hands
// kind: keyboard (and mouse), gamepad or touch, as the device used last: prompts show its controls, the pointer hides
// while a pad is in hand and comes back when the mouse moves, as in games
export const used = reactive({ kind: 'keyboard', pad: '' });
// the button names of the pad in hand, by its maker (a Sony pad's Cross, Circle...), else the map's own
export const padNames = (fallback) => (/054c|dualsense|dualshock|playstation/i.test(used.pad) ? 'playstation' : fallback);
// listeners hear each change of a pad's button, or of a stick pushed past STICK or let back: (control, down, pad id, ms);
// ticks hear every pad each frame: (pad id, { control: down }, ms). padHeld: what is held, on any pad.
export const padListeners = new Set(), padTicks = new Set();
export const padHeld = reactive({});
// the sticks of the pad used last, [x, y] with up positive
export const sticks = { leftStick: [0, 0], rightStick: [0, 0] };
const STICK = 0.5, MOVED = 4, was = new Map();
let inHand = null;
function readPads(now) {
  for (const id of padIds()) {
    const pad = padAt(+id.split(':')[1]), before = was.get(id) ?? {};
    const down = Object.fromEntries([...PAD_BUTTONS.map((c, i) => [c, (pad.buttons[i]?.value || +!!pad.buttons[i]?.pressed) > 0.5]),
      ...Object.entries(PAD_STICKS).map(([c, [x, y]]) => [c, Math.hypot(pad.axes[x] ?? 0, pad.axes[y] ?? 0) > STICK])]);
    const changed = Object.keys(down).filter((c) => down[c] !== !!before[c]);
    if (changed.some((c) => down[c])) { used.kind = 'gamepad'; used.pad = pad.id; inHand = id; }
    if (id === inHand) for (const [c, [x, y]] of Object.entries(PAD_STICKS)) sticks[c] = [pad.axes[x] ?? 0, -(pad.axes[y] ?? 0)];
    for (const c of changed) {
      padHeld[c] = down[c];
      for (const f of padListeners) f(c, down[c], id, now);
    }
    for (const f of padTicks) f(id, down, now);
    was.set(id, down);
  }
  requestAnimationFrame(readPads);
}
// a short rumble on every pad, as a game confirms a choice
export const rumble = () => padIds().forEach((id) => padAt(+id.split(':')[1])?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 140, strongMagnitude: 0.7, weakMagnitude: 0.4 })?.catch(() => {}));
if (globalThis.requestAnimationFrame) {
  requestAnimationFrame(readPads);
  addEventListener('keydown', () => { used.kind = 'keyboard'; }, { capture: true });
  addEventListener('pointerdown', (e) => { used.kind = e.pointerType === 'touch' ? 'touch' : 'keyboard'; }, { capture: true });
  addEventListener('pointermove', (e) => { if (used.kind === 'gamepad' && e.pointerType === 'mouse' && Math.hypot(e.movementX, e.movementY) > MOVED) used.kind = 'keyboard'; }, { capture: true });
  watchEffect(() => { document.documentElement.dataset.input = used.kind; });
}
