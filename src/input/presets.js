// The Input Map presets, linked from the presets library (motion/preset-library.js): Keyboard and Mouse, Xbox
// Controller, PlayStation Controller (the same standard mapping, named as its buttons are) and Touch. Each binds the
// controls Play has always answered, the way it answered them.
import { InputMap } from './maps.js';

const step = (kind, settings = {}) => ({ kind, settings });
const bind = (name, action, controls, modifiers = [], trigger = step('held')) => ({ name, action, controls, modifiers, trigger });
const PRESSED = step('pressed');
// a push as the asked velocity: the camera's way, a full push at `full` speed, the fastest while freerunning
const walking = (full) => [step('camera'), step('speed', { full })];
const stick = (full) => [step('deadzone', { lower: 0.15 }), ...walking(full)];

const keys = (...codes) => codes.map((c) => `keyboard/${c}`);
const KEYBOARD = [
  bind('move', 'move', keys('KeyW', 'KeyS', 'KeyA', 'KeyD'), [step('wasd'), ...walking('walk')]),
  bind('move arrows', 'move', keys('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'), [step('wasd'), ...walking('walk')]),
  bind('look', 'look', ['mouse/drag']),
  bind('jump', 'jump', keys('Space'), [], step('pressed', { repeat: true })),
  bind('up', 'up', keys('Space')),
  bind('down', 'down', keys('KeyE')),
  bind('freerun', 'freerun', keys('ShiftLeft', 'ShiftRight')),
  bind('sneak', 'sneak', keys('KeyC')),
  bind('facing', 'facing', keys('KeyQ')),
  bind('use', 'use', keys('Digit1', 'Digit2', 'Digit3', 'Digit4'), [], PRESSED),
  bind('view', 'view', keys('KeyV'), [], PRESSED),
  bind('controls', 'controls', keys('F1'), [], PRESSED),
];

const pad = (c) => [`gamepad/${c}`];
const GAMEPAD = [
  bind('move', 'move', pad('leftStick'), stick('run')),
  bind('look', 'look', pad('rightStick'), [step('deadzone', { lower: 0.15 })]),
  bind('jump', 'jump', pad('buttonSouth'), [], PRESSED),
  bind('up', 'up', pad('buttonSouth')),
  bind('down', 'down', pad('buttonEast')),
  bind('freerun', 'freerun', pad('rightTrigger'), [], step('held', { threshold: 0.5 })),
  bind('freerun click', 'freerun', pad('leftStickPress'), [], step('toggle', { off: 'gamepad/leftStick', rest: 0.15 })),
  bind('sneak', 'sneak', pad('dpadDown'), [], step('toggle')),
  bind('use first', 'use', pad('buttonWest'), [], PRESSED),
  bind('use second', 'use', pad('buttonNorth'), [], PRESSED),
  bind('facing', 'facing', pad('leftShoulder')),
  bind('view', 'view', pad('rightStickPress'), [], PRESSED),
  // (a tap: holding View reports the moment, playtest/report.commands.js)
  bind('controls', 'controls', pad('select'), [], step('tap', { time: 0.5 })),
];

const touch = (c) => [`touch/${c}`];
const TOUCH = [
  bind('move', 'move', touch('stick'), stick('run')),
  bind('look', 'look', touch('drag')),
  bind('jump', 'jump', touch('primary'), [], PRESSED),
  bind('up', 'up', touch('primary')),
  bind('down', 'down', touch('secondary')),
  // (one Down button on a touch screen: held, it sneaks on the ground and still drops at a ledge)
  bind('sneak', 'sneak', touch('secondary')),
  bind('freerun', 'freerun', touch('tertiary'), [], step('toggle')),
  bind('use', 'use', touch('use'), [], PRESSED),
  bind('view', 'view', touch('corner'), [], PRESSED),
  bind('controls', 'controls', touch('top'), [], PRESSED),
];

export const INPUT_PRESETS = {
  'keyboard-mouse': { name: 'Keyboard and Mouse', device: 'keyboard', bindings: KEYBOARD },
  xbox: { name: 'Xbox Controller', device: 'gamepad', layout: 'xbox', bindings: GAMEPAD },
  playstation: { name: 'PlayStation Controller', device: 'gamepad', layout: 'playstation', bindings: GAMEPAD },
  touch: { name: 'Touch', device: 'touch', bindings: TOUCH },
};
// the preset each kind of device plays with until the project links another
export const DEFAULT_PRESETS = { keyboard: 'keyboard-mouse', gamepad: 'xbox', touch: 'touch' };
const presets = new Map();
// the Play maps for kinds of device in contexts: the project's for each kind, with that kind's default preset where the
// project has no Play map of its own for it (a Skillset's maps stack on the Play map, never stand for it)
const skillsetMaps = (data) => new Set(Object.values(data.skillsets ?? {}).flatMap((s) => s.inputmaps ?? []));
const ownPlay = (data, kind) => { const skill = skillsetMaps(data); return Object.values(data.inputmaps ?? {}).filter((m) => m.device === kind && m.context === 'play' && !skill.has(m.id)); };
export function playMaps(data, kinds, contexts = ['play']) {
  const own = Object.values(data.inputmaps ?? {});
  return [...new Set(kinds)].flatMap((kind) => {
    const mine = own.filter((m) => m.device === kind && contexts.includes(m.context));
    const preset = contexts.includes('play') && !ownPlay(data, kind).length ? [presetMap(DEFAULT_PRESETS[kind])] : [];
    return [...mine, ...preset];
  });
}

export const presetMap = (id) => presets.get(id) ?? presets.set(id, InputMap.schema.parse({ id, ...INPUT_PRESETS[id] })).get(id);
// the map a kind of device plays with: the project's Play map for it, else its default preset
export const playMapId = (data, device) => ownPlay(data, device)[0]?.id ?? device;
export const playMap = (data, device) => data.inputmaps?.[playMapId(data, device)] ?? presetMap(DEFAULT_PRESETS[device]);
