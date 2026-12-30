// The devices players have, each read once a frame as { value(path), presses(path), repeats(path) }: the keyboard and
// mouse, each gamepad by its index in navigator.getGamepads() (standard mapping), and the Play area's touch widgets.
// While Play owns the input (a Character plays), a key or touch the player's maps bind is theirs alone: the stage's page,
// which reads the same keys and widgets itself, does not hear it too.
import { reactive, watchEffect } from 'vue';
import { PAD_BUTTONS, PAD_STICKS } from './controls.js';
import { gamepadDevice, keyboardDevice, mousePath, moveMouse, padAt, padIds, pressLog, turnWheel } from './web-devices.js';

export { padAt, padIds, pressLog };

export const devices = new Map();
// owned: whether Play owns the input now; bound(path): whether the players' maps bind a control; modes: the 3D Viewport's
// modes on (Weight Paint), which take the input from Play while they are
export const ownership = { owned: false, bound: () => false, modes: new Set() };
export const owns = (path) => ownership.owned && !ownership.modes.size && ownership.bound(path);

// (keys typed into a field or a menu are theirs)
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=listbox], [role=menu], [role=dialog]';
export const heard = (e) => !e.defaultPrevented && !e.target?.closest?.(TYPING);
const inPlay = (e) => !ownership.modes.size && (document.pointerLockElement || e.target?.closest?.('#play'));
// whether the keyboard drives the Characters: the 3D Viewport has the focus, the pointer is over it, or it locks the pointer
let over = false;
export const attending = () => !!(document.pointerLockElement || over || document.activeElement?.closest?.('#play'));
// whether a key or mouse button event is Play's alone: bound by a player's map while a Character plays, and heard by
// the stage, so the editor's keymap leaves it (Blender's N is the sidebar, a player's N may sit)
export const played = (e) => {
  const path = e.code ? `keyboard/${e.code}` : e.pointerType === 'mouse' && mousePath(e.button);
  return !!path && owns(path) && heard(e) && (e.code ? attending() : !!inPlay(e));
};

// Heard on the window as events arrive, after the interface's keymap (which takes the keys it binds first)
// (as third-person games: a press on the view while one plays captures the mouse, so it turns the view past the screen's
// edge; Esc lets go)
function lockPlay(target) {
  const play = target?.id === 'view' && target.closest('#play'), driven = play && !play.dataset.free && (play.dataset.character || document.getElementById('drive')?.checked);
  if (driven && document.pointerLockElement !== target) target.requestPointerLock?.()?.catch?.(() => {});
}
function keyboardMouse() {
  const log = pressLog(), on = (name, f) => addEventListener(name, f, { capture: true });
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
    const path = mousePath(e.button), down = !!(e.buttons & (1 << [0, 2, 1, 3, 4][e.button]));
    if (!path || (down && !inPlay(e))) return;
    if (down) lockPlay(e.target);
    log[down ? 'down' : 'up'](path);
    // (a release is always heard, so a press never sticks, but taken from the interface only in play)
    if (owns(path) && inPlay(e)) e.stopPropagation();
  };
  on('pointerdown', buttons); on('pointerup', buttons); on('pointermove', buttons);
  // (a right button the players bind, aiming a bow, opens no menu in play)
  on('contextmenu', (e) => { if (inPlay(e) && owns('mouse/right')) { e.preventDefault(); e.stopPropagation(); } });
  on('mousemove', (e) => { if (inPlay(e)) moveMouse(log, e); });
  on('wheel', (e) => { if (inPlay(e)) turnWheel(log, e); });
  // (a key held as the window loses focus never sends its keyup; one held as the view loses attention is let go)
  on('blur', (e) => { if (e.target === window) log.clear(); });
  const attend = () => { const was = attending(); return () => { if (was && !attending()) log.clear(); }; };
  on('pointerover', (e) => { const after = attend(); over = !!e.target?.closest?.('#play'); after(); });
  on('focusout', () => { const after = attend(); setTimeout(after); });
  document.addEventListener('pointerlockchange', () => { if (!attending()) log.clear(); });
  document.addEventListener('visibilitychange', log.clear);
  return keyboardDevice(log);
}

// the touch widgets (input/PlayControls.vue) as one device, connected on a touch screen
export const touchLog = pressLog();
export const touchState = reactive({ stick: [0, 0], slide: [0, 0] });
const touchDevice = () => ({ id: 'touch', kind: 'touch', label: 'Touch', connected: () => !!globalThis.matchMedia?.('(pointer: coarse)').matches,
  frame: () => { touchLog.set('touch/stick', [...touchState.stick]); touchLog.set('touch/slide', [...touchState.slide]); return touchLog.frame(); } });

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
