// The controls overlay's data on Hello and Action Pack: every bound action listed (src/input/controls-of.js), the device in
// hand first, the wheel's slots a group of their own, the same each time; and each device's picture
// (device-pictures.js) labels every bound control, each pad glyph a file in src/input/prompts.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { controlsOf } from '../src/input/controls-of.js';
import { actionNamed, InputAction } from '../src/input/actions.js';
import { playMaps } from '../src/input/presets.js';
import { pictureOf } from '../src/input/device-pictures.js';
import { exampleData } from './controls-data.mjs';

const KINDS = ['keyboard', 'gamepad', 'touch'];
assert.deepEqual([InputAction.schema.parse({ id: 'a', name: 'a' }), InputAction.schema.parse({ id: 'a', name: 'a', group: 'Combat', icon: 'sword' })].map(({ group, icon }) => [group, icon]), [['Actions', ''], ['Combat', 'sword']], 'an Input Action keeps its group and icon');
for (const name of ['hello', 'action-pack']) {
  const data = await exampleData(name), rows = (c) => c.groups.flatMap((g) => g.rows);
  assert.deepEqual([data.inputactions.attack.group, data.inputactions.attack.icon], ['Combat', 'hand-fist'], `${name}: Attack's group and icon, linked from Hello's`);
  for (const active of KINDS) {
    const c = controlsOf(data, active);
    assert.equal(c.devices[0], active, `${name}: ${active} comes first`);
    assert.deepEqual(controlsOf(data, active), c, `${name}: the same each time`);
    const labels = new Set(rows(c).map((r) => r.label));
    for (const m of playMaps(data, KINDS)) for (const b of m.bindings) {
      const label = b.trigger.kind === 'wheel' ? b.name : actionNamed(b.action, data)?.label || b.action;
      assert.ok(labels.has(label), `${name}: ${m.device} binds ${b.name}, not listed`);
    }
    assert.ok(rows(c).every((r) => Object.keys(r.bindings).join() === c.devices.join()), `${name}: each row's devices in order`);
  }
  const wheel = controlsOf(data, 'gamepad').groups.find((g) => g.label === 'Wheel');
  const slots = playMaps(data, ['gamepad']).flatMap((m) => m.bindings).filter((b) => b.trigger.kind === 'wheel');
  assert.deepEqual(wheel?.rows.map((r) => r.label) ?? [], slots.sort((a, b) => a.trigger.settings.slot - b.trigger.settings.slot).map((b) => b.name), `${name}: the wheel's slots, in order`);
  assert.deepEqual(rows(controlsOf(data, 'gamepad')).find((r) => r.label === 'Controls').bindings.gamepad, [{ axis: false, glyphs: ['pad.select'], names: ['View'] }], `${name}: View opens the controls`);
  assert.deepEqual(rows(controlsOf(data)).find((r) => r.action === 'move').bindings.keyboard[0], { axis: true, glyphs: ['key.W', 'key.A', 'key.S', 'key.D'], names: ['W', 'A', 'S', 'D'] }, `${name}: WASD as one cluster, up, left, down, right`);
  if (wheel) assert.deepEqual(['gamepad', 'touch'].map((d) => [wheel.how[d].open.glyphs, wheel.how[d].point.glyphs]), [[['pad.dpad.right'], ['pad.right.stick']], [['touch.extra'], ['touch.slide']]], `${name}: how the wheel is used`);
  // (wide, and a phone's room at 12 px labels)
  for (const room of [null, { width: 360, height: 720, text: 12 }]) for (const [device, layout] of [['keyboard'], ['gamepad', 'xbox'], ['gamepad', 'playstation'], ['touch']]) {
    const p = pictureOf(data, device, layout, room), shown = [...p.shapes.filter((s) => s.lit), ...p.callouts].map((s) => s.label).join(', ');
    const named = playMaps(data, [device]).flatMap((m) => m.bindings).filter((b) => b.trigger.kind !== 'wheel' && b.controls.some((c) => !c.startsWith('mouse/delta')));
    for (const b of named) assert.ok(shown.includes(actionNamed(b.action, data)?.short || actionNamed(b.action, data)?.label || b.action), `${name}: ${device} ${layout ?? ''} picture lacks ${b.name}`);
    for (const c of p.callouts) assert.ok(existsSync(new URL(`../src/input/prompts/${c.glyph}.svg`, import.meta.url)), `${name}: no glyph ${c.glyph}`);
    const turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const lines = p.callouts.filter((c) => c.from);
    assert.ok(lines.every((a) => lines.every((b) => turn(a.from, a.to, b.from) * turn(a.from, a.to, b.to) >= 0 || turn(b.from, b.to, a.from) * turn(b.from, b.to, a.to) >= 0)), `${name}: ${layout} callouts cross`);
    assert.equal(!!p.wheel, device !== 'keyboard' && !!wheel, `${name}: ${device} draws its wheel`);
    if (room && device !== 'keyboard') assert.ok(p.size[0] * p.least <= room.width, `${name}: ${device} ${layout ?? ''} reads at 12 px in a phone's width`);
    if (p.image?.name) assert.ok(existsSync(new URL(`../src/input/prompts/${p.image.name}.svg`, import.meta.url)), `${name}: no picture ${p.image.name}`);
  }
  console.log(`${name}: ${rows(controlsOf(data)).length} rows in ${controlsOf(data).groups.map((g) => g.label).join(', ')}`);
}
