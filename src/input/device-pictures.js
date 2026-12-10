// Pictures of the devices for the controls overlay, as game control screens draw them: the keyboard's keys and the mouse
// as caps, each bound one lit with its actions; a pad as its picture with a callout from each bound button to its
// actions; the touch widgets where Play places them. Plain data in each picture's own units, drawn alike by the app
// (ControlsPicture.vue, as SVG) and by any engine (rects, circles, lines and labels). A pad's picture and its button
// glyphs are Kenney's Input Prompts (CC0, src/input/prompts), named by file.
import { actionNamed } from './actions.js';
import { controlsOf } from './controls-of.js';
import { controlName } from './controls.js';
import { playMaps } from './presets.js';
import { touchLayout } from './touch-layout.js';

// a TKL keyboard by rows, as keyboard-layout-editor lays one out: a key by its KeyboardEvent.code, 1 wide, or
// [code, width]; a number is a gap that wide; a row in a row is the arrow keys' place right of the main block
const KEYBOARD = [
  ['Escape', 1, 'F1', 'F2', 'F3', 'F4', 0.5, 'F5', 'F6', 'F7', 'F8', 0.5, 'F9', 'F10', 'F11', 'F12'],
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', ['Backspace', 2]],
  [['Tab', 1.5], 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', ['Backslash', 1.5]],
  [['CapsLock', 1.75], 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', ['Enter', 2.25]],
  [['ShiftLeft', 2.25], 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', ['ShiftRight', 2.75], 1.25, 'ArrowUp'],
  [['ControlLeft', 1.25], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25], ['AltRight', 1.25], ['MetaRight', 1.25], ['ContextMenu', 1.25], ['ControlRight', 1.25], 0.25, 'ArrowLeft', 'ArrowDown', 'ArrowRight'],
];
// (the function row stands half a key above the rest)
const ROW_Y = [0, 1.5, 2.5, 3.5, 4.5, 5.5];
const CAPS = { Escape: 'Esc', CapsLock: 'Caps', MetaLeft: 'Win', MetaRight: 'Win', ContextMenu: 'Menu', Backspace: '⌫', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
// the mouse right of the keyboard: its buttons and wheel, the drag on its left button
const MOUSE = { body: [20, 1.5, 3, 5], left: [20, 1.5, 1.5, 2.2], right: [21.5, 1.5, 1.5, 2.2], middle: [21.3, 2, 0.4, 1.2] };
const MOUSE_AS = { drag: 'left', delta: 'body', wheel: 'middle' };

// a pad's picture (64 units square, placed in the middle of a 160 by 64 one) and, per control, where it is on the
// picture and its glyph; a stick's click is the stick
const PAD_SIZE = [160, 64], PAD_AT = 48, LABEL_GAP = 4;
const PADS = {
  xbox: { image: 'controller_xboxseries', glyph: (g) => `xbox_${g}`, at: {
    buttonSouth: [43, 29, 'button_color_a'], buttonEast: [47, 25, 'button_color_b'], buttonWest: [39, 25, 'button_color_x'], buttonNorth: [43, 21, 'button_color_y'],
    leftShoulder: [19, 16.5, 'lb'], rightShoulder: [45, 16.5, 'rb'], leftTrigger: [17, 15, 'lt'], rightTrigger: [47, 15, 'rt'], select: [28.5, 25, 'button_view'], start: [35.5, 25, 'button_menu'],
    leftStick: [20.5, 23.5, 'stick_l'], rightStick: [36, 32, 'stick_r'], leftStickPress: [20.5, 23.5, 'stick_l_press'], rightStickPress: [36, 32, 'stick_r_press'],
    dpadUp: [25.5, 30.5, 'dpad_up'], dpadDown: [25.5, 34.5, 'dpad_down'], dpadLeft: [23.5, 32.5, 'dpad_left'], dpadRight: [27.5, 32.5, 'dpad_right'] } },
  playstation: { image: 'controller_playstation5', glyph: (g) => (g.startsWith('5') ? `playstation${g}` : `playstation_${g}`), at: {
    buttonSouth: [46.5, 29.5, 'button_color_cross'], buttonEast: [49.5, 26.5, 'button_color_circle'], buttonWest: [43.5, 26.5, 'button_color_square'], buttonNorth: [46.5, 23.5, 'button_color_triangle'],
    leftShoulder: [18, 17, 'trigger_l1'], rightShoulder: [46, 17, 'trigger_r1'], leftTrigger: [16, 15.5, 'trigger_l2'], rightTrigger: [48, 15.5, 'trigger_r2'], select: [25.5, 18.5, '5_button_create'], start: [38.5, 18.5, '5_button_options'],
    leftStick: [25, 32, 'stick_l'], rightStick: [39, 32, 'stick_r'], leftStickPress: [25, 32, 'stick_l_press'], rightStickPress: [39, 32, 'stick_r_press'],
    dpadUp: [18, 23, 'dpad_up'], dpadDown: [18, 29.5, 'dpad_down'], dpadLeft: [14.5, 26, 'dpad_left'], dpadRight: [21.5, 26, 'dpad_right'] } },
};
// the touch widgets placed on a Play area this size, or the room's own at its least scale, and the drag on the view in
// its middle
const TOUCH_SIZE = [800, 450];
// the label size in each device's units
const TEXT = { keyboard: 0.17, gamepad: 2.8, touch: 17 };
// a pad's buttons as a list under a smaller picture, a glyph and its actions per row, when its callouts would read too
// small; a label's width guessed from its letters, and a ring below as wide as its slots' labels need
const LIST_PAD = 48, LIST_ROW = 6.5, LETTER = 0.55, RING = 22;

// each bound control's actions, by control path: [{ label, icon }], a wheel's opening control as the Wheel
function boundOf(data, device) {
  const bound = new Map();
  for (const map of playMaps(data, [device])) for (const b of map.bindings) {
    const action = actionNamed(b.action, data), wheel = b.trigger.kind === 'wheel';
    const label = wheel ? 'Wheel' : action?.short || action?.label || b.action, icon = wheel ? 'circle-dot' : action?.icon ?? '';
    for (const c of wheel ? b.controls.slice(0, 1) : b.controls) {
      const list = bound.get(c) ?? bound.set(c, []).get(c);
      if (!list.some((x) => x.label === label)) list.push({ label, icon });
    }
  }
  return bound;
}
// (a shape's label sits low inside it, or under it when it is too narrow, as the mouse wheel)
const labelAt = ([x, y, w, h]) => [x + w / 2, w < h / 2 ? y + h * 2 : y + h * 0.88];
const shapeOf = (kind, rect, text, actions = []) => ({ kind, rect, text, lit: actions.length > 0, label: actions.map((a) => a.label).join(', '), icon: actions[0]?.icon ?? '', labelAt: labelAt(rect) });

// whether two segments cross
const turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const cross = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
// callouts' label places swapped while two lines cross, each swap shortening them, so none crosses
function uncross(callouts) {
  for (let swapped = true, rounds = 0; swapped && rounds < 100; rounds++) {
    swapped = false;
    for (const a of callouts) for (const b of callouts) {
      if (a === b || !a.from || !b.from || a.side !== b.side || !cross(a.from, a.to, b.from, b.to)) continue;
      [a.to, b.to] = [b.to, a.to];
      swapped = true;
    }
  }
  return callouts;
}

function keyboardPicture(bound) {
  const shapes = [];
  KEYBOARD.forEach((row, r) => {
    let x = 0;
    for (const item of row) {
      if (typeof item === 'number') { x += item; continue; }
      const [code, w] = typeof item === 'string' ? [item, 1] : item;
      shapes.push(shapeOf('key', [x, ROW_Y[r], w, 1], CAPS[code] ?? controlName(`keyboard/${code}`), bound.get(`keyboard/${code}`)));
      x += w;
    }
  });
  const mouse = (part) => Object.keys(MOUSE_AS).filter((k) => MOUSE_AS[k] === part).concat(part).flatMap((k) => bound.get(`mouse/${k}`) ?? []);
  shapes.push(shapeOf('body', MOUSE.body, '', mouse('body')));
  for (const part of ['left', 'right', 'middle']) shapes.push(shapeOf('key', MOUSE[part], '', mouse(part)));
  return { size: [23.5, 6.5], image: null, shapes, callouts: [] };
}

function padPicture(bound, layout, list) {
  const pad = PADS[layout] ?? PADS.xbox, anchors = new Map();
  for (const [path, actions] of bound) {
    const control = path.split('/')[1], at = pad.at[control];
    if (!at) continue;
    // (a stick and its click share their place: one callout names both, the click's as a press)
    const key = `${at[0]} ${at[1]}`, press = control.endsWith('Press');
    const entry = anchors.get(key) ?? anchors.set(key, { from: [PAD_AT + at[0], at[1]], glyph: pad.glyph(at[2]), text: controlName(path, layout), actions: [] }).get(key);
    if (!press) Object.assign(entry, { glyph: pad.glyph(at[2]), text: controlName(path, layout) });
    entry.actions.push(...actions.map((a) => ({ ...a, label: press ? `${a.label} (press)` : a.label })));
  }
  const callouts = [], labelOf = (a) => ({ glyph: a.glyph, text: a.text, label: a.actions.map((x) => x.label).join(', '), icon: a.actions[0]?.icon ?? '' });
  if (list) {
    const rows = [...anchors.values()].sort((a, b) => a.from[1] - b.from[1] || a.from[0] - b.from[0]).map(labelOf);
    const widest = Math.max(...rows.map((a) => 6 + a.label.length * LETTER * TEXT.gamepad)), w = Math.max(widest + 4, LIST_PAD, RING * TEXT.gamepad);
    rows.forEach((a, k) => callouts.push({ from: null, to: [(w - widest) / 2, LIST_PAD + (k + 0.5) * LIST_ROW], side: 'right', ...a }));
    return { size: [w, LIST_PAD + rows.length * LIST_ROW + 2], image: { name: pad.image, rect: [(w - LIST_PAD) / 2, 0, LIST_PAD, LIST_PAD] }, shapes: [], callouts };
  }
  for (const left of [true, false]) {
    const side = [...anchors.values()].filter((a) => (a.from[0] < PAD_AT + 32) === left).sort((a, b) => a.from[1] - b.from[1]);
    side.forEach((a, k) => callouts.push({ from: a.from, to: [left ? PAD_AT - LABEL_GAP : PAD_AT + 64 + LABEL_GAP, 6 + ((k + 0.5) * (PAD_SIZE[1] - 12)) / side.length],
      side: left ? 'left' : 'right', ...labelOf(a) }));
  }
  return { size: PAD_SIZE, image: { name: pad.image, rect: [PAD_AT, 0, 64, 64] }, shapes: [], callouts: uncross(callouts) };
}

// (a widget's name where it fits it, at its text size, a fifth of the touch picture's unit)
const fitting = (name, width) => (name.length * LETTER * 20 <= width ? name : '');

function touchPicture(bound, [w, h]) {
  const widgets = touchLayout(w, h).widgets;
  const shapes = Object.entries(widgets).filter(([name]) => bound.has(`touch/${name}`))
    .map(([name, r]) => shapeOf('round', [r.x, r.y, r.size, r.size], fitting(controlName(`touch/${name}`), r.size), bound.get(`touch/${name}`)));
  if (bound.has('touch/drag')) shapes.push(shapeOf('note', [w * 0.35, h * 0.4, w * 0.3, h * 0.12], controlName('touch/drag'), bound.get('touch/drag')));
  return { size: [w, h], image: { name: '', rect: [0, 0, w, h] }, shapes, callouts: [] };
}

// a wheel the device opens as a ring beside its picture or below it: its centre and radius, how to use it, its slots
function withWheel(picture, group, device, below) {
  if (!group) return { ...picture, wheel: null };
  const [w, h] = picture.size, side = Math.min(below ? w : h, h, RING * TEXT[device]), radius = side * 0.4;
  const slots = group.rows.map((r) => ({ angle: r.angle, label: r.label, icon: r.icon }));
  const centre = below ? [w / 2, h + side * 0.45] : [w + side / 2, h * 0.45];
  return { ...picture, size: below ? [w, h + side] : [w + side, h], wheel: { centre, radius, how: group.how[device], slots } };
}

/** A device's picture, in its own units (size [w, h]): `image` a Kenney picture by name drawn in its rect (a blank name:
 * the screen's frame); `shapes` [{ kind: key, body, round or note, rect: [x, y, w, h], text, lit, label, labelAt, icon }];
 * `callouts` [{ from: [x, y] or null in a list, to: [x, y], side: left or right, glyph (a Kenney file by name), text,
 * label, icon }], no two lines crossing; `wheel` { centre, radius, how: { open, point }, slots: [{ angle, label, icon }] }
 * or null; `text` its label size. Given the `room` it is drawn in ({ width, height } and the least `text` size there,
 * in pixels) it takes the first layout that fits it with labels that size: the wheel beside or below, a pad's
 * callouts or its list; `least` is the scale that keeps its labels that size, the room scrolling when it must. */
export function pictureOf(data, device, layout = playMaps(data, ['gamepad'])[0]?.layout ?? 'xbox', room = null) {
  const bound = boundOf(data, device), group = controlsOf(data, device).groups.find((g) => g.how[device]), text = TEXT[device];
  // (the keyboard's labels are its keys' captions, as large as its keys)
  const least = room && device !== 'keyboard' ? room.text / text : 0;
  const frame = room ? [room.width / least, Math.max(room.height / least, TOUCH_SIZE[1])] : TOUCH_SIZE;
  const drawn = (list) => (device === 'keyboard' ? keyboardPicture(bound) : device === 'gamepad' ? padPicture(bound, layout, list) : touchPicture(bound, frame));
  const ways = [[false, false], [false, true], ...(device === 'gamepad' ? [[true, true]] : [])].map(([list, below]) => withWheel(drawn(list), group, device, below));
  const fit = (p) => Math.min(room.width / p.size[0], room.height / p.size[1]);
  // (else the first as wide as the room at that scale, to scroll down, else the narrowest)
  const picture = !room ? ways[0] : ways.find((p) => fit(p) >= least) ?? ways.find((p) => p.size[0] * least <= room.width) ?? ways.toSorted((a, b) => a.size[0] - b.size[0])[0];
  return { device, ...picture, text, least };
}

// the Kenney files a picture draws, by name
export const promptFiles = (picture) => [picture.image?.name, ...picture.callouts.map((c) => c.glyph)].filter(Boolean);
