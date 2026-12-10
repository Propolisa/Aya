// The controls overlay's data, as a game's controls screen lists them: a project's Input Actions in groups, each with
// the controls every kind of device binds to it, a wheel's slots a group of their own, the device in hand first. Plain
// data, drawn by the app (ControlsOverlay.vue) and by a game in any engine. A glyph names a control the same in every
// engine (key.Space, mouse.left, pad.dpad.right, touch.extra), and each engine draws it as its own picture or by its name.
import { actionNamed } from './actions.js';
import { DEVICES, controlName } from './controls.js';
import { settingsOf } from './evaluate.js';
import { playMaps } from './presets.js';
import { triggers } from './triggers.js';

const ORDER = ['Movement', 'Combat', 'Actions', 'Wheel', 'Camera', 'Menu'];
const PREFIX = { keyboard: 'key', gamepad: 'pad' };
const rank = (group) => (ORDER.includes(group) ? ORDER.indexOf(group) : ORDER.indexOf('Wheel') - 0.5);

// keyboard/KeyW is key.W, keyboard/Space key.Space, gamepad/dpadRight pad.dpad.right, mouse/left mouse.left
export function glyphOf(path) {
  const [device, control] = path.split('/');
  const name = device === 'keyboard' ? control.replace(/^(Key|Digit)(.)$/, '$2') : control.replace(/([a-z])([A-Z])/g, '$1.$2').toLowerCase();
  return `${PREFIX[device] ?? device}.${name}`;
}

// a binding's controls; four keys read as a stick (wasd) are an axis cluster, in the order up, left, down, right
function entryOf(binding, layout) {
  const axis = binding.controls.length === 4 && binding.modifiers.some((m) => m.kind === 'wasd');
  const controls = axis ? [0, 2, 1, 3].map((k) => binding.controls[k]) : binding.controls;
  return { axis, glyphs: controls.map(glyphOf), names: controls.map((c) => controlName(c, layout)) };
}
const pointer = (path, layout) => ({ axis: false, glyphs: [glyphOf(path)], names: [controlName(path, layout)] });

/** A wheel's slots are rows with their slot and angle (degrees clockwise from straight up); its group's `how` says per
 * device how to use it: hold `open`, point `point`.
 * @returns {{ devices: string[], layout: string, groups: { label: string, how: Record<string, { open: Entry, point: Entry }>, rows: { action: string, label: string, icon: string, slot: number, angle: number, bindings: Record<string, Entry[]> }[] }[] }}
 * @typedef {{ axis: boolean, glyphs: string[], names: string[] }} Entry */
export function controlsOf(data, active = 'keyboard') {
  const devices = [active, ...Object.keys(DEVICES).filter((d) => d !== active)], maps = playMaps(data, devices);
  const groups = new Map(), rows = new Map();
  const groupOf = (label) => groups.get(label) ?? groups.set(label, { label, how: {}, rows: [] }).get(label);
  const rowOf = (key, action, group, label, icon, slot = -1, angle = 0) => {
    if (rows.has(key)) return rows.get(key);
    const row = { action, label, icon, slot, angle, bindings: Object.fromEntries(devices.map((d) => [d, []])) };
    groupOf(group).rows.push(row);
    rows.set(key, row);
    return row;
  };
  for (const map of [...maps].sort((a, b) => Object.keys(DEVICES).indexOf(a.device) - Object.keys(DEVICES).indexOf(b.device))) {
    for (const b of map.bindings) {
      const wheel = b.trigger.kind === 'wheel' && settingsOf(triggers, b.trigger), action = actionNamed(b.action, data);
      const row = wheel ? rowOf(`wheel ${b.name}`, b.action, 'Wheel', b.name, wheel.icon, wheel.slot, (360 * wheel.slot) / wheel.slots)
        : rowOf(b.action, b.action, action?.group || 'Actions', action?.label || b.action, action?.icon ?? '');
      row.bindings[map.device].push(entryOf(b, map.layout));
      if (wheel && !groupOf('Wheel').how[map.device]) groupOf('Wheel').how[map.device] = { open: entryOf(b, map.layout), point: pointer(wheel.stick, map.layout) };
    }
  }
  groups.get('Wheel')?.rows.sort((a, b) => a.slot - b.slot);
  return { devices, layout: maps.find((m) => m.device === 'gamepad')?.layout ?? 'xbox', groups: [...groups.values()].sort((a, b) => rank(a.label) - rank(b.label)) };
}
