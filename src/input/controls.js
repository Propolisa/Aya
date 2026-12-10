// Device controls by path, as Unity names them: keyboard/KeyW (the key's place, KeyboardEvent.code, whatever the
// layout prints on it), mouse/right, gamepad/buttonSouth (the standard mapping's button that is A on an Xbox pad and
// Cross on a PlayStation one), gamepad/leftStick, touch/stick (the Play area's touch widgets). An Input Map binds the
// controls of one kind of device; a gamepad map's layout names its buttons.
export const DEVICES = {
  keyboard: { label: 'Keyboard and Mouse', prefixes: ['keyboard', 'mouse'] },
  gamepad: { label: 'Gamepad', prefixes: ['gamepad'] },
  touch: { label: 'Touch', prefixes: ['touch'] },
};
export const deviceOfPath = (path) => Object.keys(DEVICES).find((d) => DEVICES[d].prefixes.includes(path.split('/')[0]));

// the standard mapping (w3c.github.io/gamepad): its buttons in index order, and each stick's two axes
export const PAD_BUTTONS = ['buttonSouth', 'buttonEast', 'buttonWest', 'buttonNorth', 'leftShoulder', 'rightShoulder', 'leftTrigger', 'rightTrigger',
  'select', 'start', 'leftStickPress', 'rightStickPress', 'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'home'];
export const PAD_STICKS = { leftStick: [0, 1], rightStick: [2, 3] };
export const LAYOUTS = {
  xbox: { label: 'Xbox', names: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-pad Up', 'D-pad Down', 'D-pad Left', 'D-pad Right', 'Xbox'] },
  playstation: { label: 'PlayStation', names: ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad Up', 'D-pad Down', 'D-pad Left', 'D-pad Right', 'PS'] },
};
export const MOUSE = { left: 0, middle: 1, right: 2, back: 3, forward: 4 };
// (the 3D Viewport's camera turns with a drag on the view itself: bound to Look, a drag reads as at rest, so Play does
// not turn the camera twice)
export const CAMERA_DRAGS = { 'mouse/drag': 'Left Drag', 'touch/drag': 'Drag' };
// the touch widgets, each kept in its place on the Play area (touch-layout.js) and named by it; the Use Button shows only
// while the character is offered something to use
export const TOUCH = { stick: 'Stick', primary: 'Big Button', secondary: 'Side Button', tertiary: 'Upper Button', use: 'Use Button', extra: 'Extra Button', corner: 'Corner Button', top: 'Top Button' };

const KEYS = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  ArrowUp: 'Up Arrow', ArrowDown: 'Down Arrow', ArrowLeft: 'Left Arrow', ArrowRight: 'Right Arrow', Escape: 'Esc', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
const keyName = (code) => KEYS[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad(.)/, 'Numpad $1').replace(/([a-z])([A-Z])/g, '$1 $2');
const titled = (s) => s[0].toUpperCase() + s.slice(1);

// a control as a person reads it: W, Left Shift, A or Cross (by the pad's layout), Left Stick, Big Button
export function controlName(path, layout = 'xbox') {
  const [device, control] = path.split('/');
  if (CAMERA_DRAGS[path]) return CAMERA_DRAGS[path];
  if (path === 'touch/slide') return 'Slide';
  if (device === 'keyboard') return keyName(control);
  if (device === 'mouse') return `${titled(control)} Mouse`;
  if (device === 'touch') return TOUCH[control] ?? control;
  const button = PAD_BUTTONS.indexOf(control);
  return button >= 0 ? LAYOUTS[layout].names[button] : control.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());
}

// the value a control gives: a number for a key or button (0 to 1), [x, y] for a stick (y up) or the mouse's motion
export const isAxis2 = (path) => /\/(leftStick|rightStick|stick|delta|drag|slide)$/.test(path);
