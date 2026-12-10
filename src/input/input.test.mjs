// node src/input/input.test.mjs: modifiers, triggers, the presets as Play answered its devices before, preset links
// round-tripped through a stored project, players' devices (couch co-op joining, leaving, pausing, assignment) and two
// players on two pads
import assert from 'node:assert/strict';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import { defineLibrary } from '../core/library.js';
import '../core/builtins.js';
import { modifiers } from './modifiers.js';
import { triggers } from './triggers.js';
import { combine, evaluate, settingsOf } from './evaluate.js';
import { INPUT_PRESETS } from './presets.js';
import { intentOf } from './intent.js';
import { addPlayer, assignDevice, boundControls, driverOf, joinPads, mapsOf, newSlot, paused, players, playerInput, presetMap, removePlayer } from './players.js';
import { toasts } from '../ui/toast.js';
import { devices } from './devices.js';
import { touchLayout } from './touch-layout.js';

const near = (a, b, what) => assert.ok(JSON.stringify(a).length && [a].flat().every((x, i) => Math.abs(x - [b].flat()[i]) < 1e-9), `${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const apply = (kind, value, settings = {}, ctx = {}) => modifiers.get(kind).apply(value, settingsOf(modifiers, { kind, settings }), ctx);

// modifiers
near(apply('deadzone', [0.1, 0]), [0, 0], 'a push inside the dead zone');
near(apply('deadzone', [0.6, 0.8]), [0.6, 0.8], 'a full push stays full');
near(apply('deadzone', [0, 0.575]), [0, 0.5], 'between, rescaled');
near(apply('deadzone', [0.1, 0.9], { radial: false }), [0, (0.9 - 0.15) / 0.85], 'axial: each axis on its own');
near(apply('curve', [0, 0.5]), [0, 0.25], 'a curve of 2 squares the push');
near(apply('scale', [1, 1], { x: 2, y: 3 }), [2, 3], 'scale per axis');
near(apply('invert', [1, 1]), [1, -1], 'invert flips y by default');
near(apply('wasd', [1, 0, 0, 1]), [Math.SQRT1_2, Math.SQRT1_2], 'up and right: a diagonal as long as a straight push');
near(apply('wasd', [1, 1, 0, 0]), [0, 0], 'opposite keys cancel');
const camera = { ahead: [0, 1], right: [1, 0] };
near(apply('camera', [1, 0], {}, { camera: { ahead: [1, 0], right: [0, -1] } }), [0, -1], "right is the camera's right");
const speeds = { walk: 1.2, run: 3.5, fastest: 6 };
near(apply('speed', [0, 1], { full: 'walk' }, { speeds, held: () => false }), [0, 1.2], 'a full push at the full speed');
near(apply('speed', [0, 0.5], {}, { speeds, held: (a) => a === 'freerun' }), [0, 3], 'the chorded speed while freerun is held');
assert.deepEqual(combine([[0, 1], [0, 1]], [0, 0]), [0, 1], 'two bindings asking one way ask it once');
near(combine([[0, 1], [1, 0]], [0, 0]), [Math.SQRT1_2, Math.SQRT1_2], 'two ways at once, summed, no longer than the longest');

// triggers, stepped frame by frame: [actuation, presses] in, outputs out
const run = (kind, settings, frames) => {
  const state = {}, t = triggers.get(kind), s = settingsOf(triggers, { kind, settings });
  return frames.map(([a, presses = 0, repeats = 0, rest = false]) => t.step(state, { value: a, actuation: a, presses, repeats, dt: 0.1, rest: () => rest }, s));
};
assert.deepEqual(run('held', { threshold: 0.5 }, [[0.4], [0.6], [0]]), [0, 0.6, 0], 'held passes the value past the threshold');
assert.deepEqual(run('pressed', {}, [[1, 1], [1], [0], [1]]), [1, 0, 0, 1], 'pressed on the frame it goes down');
assert.deepEqual(run('pressed', {}, [[0, 1]]), [1], 'a tap between two frames still presses');
assert.deepEqual(run('pressed', { repeat: true }, [[1, 1], [1, 0, 1], [1]]), [1, 1, 0], "a key's repeat presses again where asked");
assert.deepEqual(run('toggle', {}, [[1], [0], [1], [0]]), [1, 1, 0, 0], 'each press toggles');
assert.deepEqual(run('toggle', { off: 'gamepad/leftStick' }, [[1, 0, 0, false], [0, 0, 0, false], [0, 0, 0, true]]), [1, 1, 0], 'off once the stick rests');
assert.deepEqual(run('tap', {}, [[1], [0], [1], [1], [1], [0]]), [0, 1, 0, 0, 0, 0], 'a tap is a short hold, on its release');
assert.deepEqual(run('buffered', { time: 0.25 }, [[1, 1], [0], [0], [0]]), [1, 1, 1, 0], 'a buffered press stays on for its time');

// a device of fixed values for each frame: { value: {path: v}, presses: {path: n} }
const fake = (id, kind, frames) => { let at = 0; return { id, kind, label: id, connected: () => true, frame: () => { const f = frames[Math.min(at++, frames.length - 1)]; return { value: (p) => f.value?.[p] ?? (/stick|delta/i.test(p) ? [0, 0] : 0), presses: (p) => f.presses?.[p] ?? 0, repeats: (p) => f.repeats?.[p] ?? 0 }; } }; };
const preset = (id) => presetMap(id);
const actionsOf = (presetId, frames, ctx = {}) => { const d = fake('d', preset(presetId).device, frames), state = new Map(); return frames.map(() => evaluate([preset(presetId)], [{ ...d, frame: d.frame() }], state, { dt: 1 / 60, speeds, camera, ...ctx })); };
const intents = (presetId, frames) => actionsOf(presetId, frames).map((a) => intentOf(a, camera));

// the keyboard as Play answered it: WASD at the walk speed, Shift freeruns at the fastest, Space jumps, 1 to 4 use, Q faces the view
const keys = (...codes) => Object.fromEntries(codes.map((c) => [`keyboard/${c}`, 1]));
let [i] = intents('keyboard-mouse', [{ value: keys('KeyW', 'KeyD') }]);
near(i.velocity, [1.2 * Math.SQRT1_2, 1.2 * Math.SQRT1_2], 'W and D walk diagonally at the walk speed');
assert.deepEqual(i.style, {});
[i] = intents('keyboard-mouse', [{ value: keys('KeyW', 'ShiftLeft') }]);
near(i.velocity, [0, 6], 'Shift freeruns at the fastest'); assert.deepEqual(i.style, { freerun: 1 });
[i] = intents('keyboard-mouse', [{ value: keys('ArrowUp', 'KeyW') }]);
near(i.velocity, [0, 1.2], 'W and the up arrow walk once');
const jumps = intents('keyboard-mouse', [{ value: keys('Space'), presses: { 'keyboard/Space': 1 } }, { value: keys('Space') }, { value: keys('Space'), repeats: { 'keyboard/Space': 1 } }]);
assert.deepEqual(jumps.map((x) => x.action ?? null), ['jump', null, 'jump'], 'Space jumps on its press and, as before, on its repeats');
assert.equal(intents('keyboard-mouse', [{ value: keys('KeyC') }])[0].style.sneak, 1, 'C sneaks');
assert.equal(intents('keyboard-mouse', [{ value: keys('Digit2'), presses: { 'keyboard/Digit2': 1 } }])[0].action, 'use', 'a digit uses');
assert.equal(intents('keyboard-mouse', [{ value: keys('KeyQ') }])[0].facing, 0, "Q faces the camera's heading");
assert.equal(actionsOf('keyboard-mouse', [{ value: keys('KeyE') }])[0].down, 1, 'E is parkour down');

// a gamepad: the stick's push up to the run speed past its dead zone, RT or a click of the stick freeruns, A jumps
const pad = (value) => ({ value: Object.fromEntries(Object.entries(value).map(([k, v]) => [`gamepad/${k}`, v])) });
[i] = intents('xbox', [pad({ leftStick: [0, 0.575] })]);
near(i.velocity, [0, 3.5 * 0.5], 'half way past the dead zone: half the run speed');
[i] = intents('xbox', [pad({ leftStick: [0, 1], rightTrigger: 0.6 })]);
near(i.velocity, [0, 6], 'RT freeruns'); assert.deepEqual(i.style, { freerun: 1 });
assert.deepEqual(intents('xbox', [pad({ leftStick: [0, 1], rightTrigger: 0.5 })])[0].style, {}, 'RT counts past half way');
const sprint = intents('xbox', [pad({ leftStick: [0, 1], leftStickPress: 1 }), pad({ leftStick: [0, 1] }), pad({ leftStick: [0, 0.1] }), pad({ leftStick: [0, 1] })]);
assert.deepEqual(sprint.map((x) => x.style.freerun ?? 0), [1, 1, 0, 0], 'a click of the stick sprints until the stick is let go');
assert.deepEqual(intents('xbox', [pad({ buttonSouth: 1 }), pad({ buttonSouth: 1 })]).map((x) => x.action ?? null), ['jump', null], 'A jumps once a press');
assert.deepEqual(intents('xbox', [pad({ dpadDown: 1 }), pad({}), pad({ dpadDown: 1 })]).map((x) => x.style.sneak ?? 0), [1, 1, 0], 'the d-pad down toggles sneak');
assert.equal(intents('xbox', [pad({ buttonNorth: 1 })])[0].action, 'use', 'Y uses');
assert.deepEqual(INPUT_PRESETS.playstation.bindings, INPUT_PRESETS.xbox.bindings, 'a PlayStation pad binds as an Xbox one');

// touch: the stick as the pad's, Freerun toggles, the big button jumps
const touch = (value, presses = {}) => ({ value: Object.fromEntries(Object.entries(value).map(([k, v]) => [`touch/${k}`, v])), presses: Object.fromEntries(Object.entries(presses).map(([k, v]) => [`touch/${k}`, v])) });
const taps = intents('touch', [touch({ stick: [0, 1], tertiary: 1 }, { tertiary: 1 }), touch({ stick: [0, 1] }), touch({ primary: 1 }, { primary: 1 })]);
near(taps[0].velocity, [0, 6], 'freerun toggled on: the stick asks the fastest');
assert.deepEqual(taps.map((x) => [x.style.freerun ?? 0, x.action ?? null]), [[1, null], [1, null], [1, 'jump']], 'it stays on; the big button jumps');
const held = intents('touch', [touch({ secondary: 1 }, { secondary: 1 }), touch({ secondary: 1 }), touch({})]);
assert.deepEqual(held.map((x) => x.style.sneak ?? 0), [1, 1, 0], 'Down held sneaks, let go it stands');

// a context stacked above Play takes the controls it binds
const seat = { ...preset('keyboard-mouse'), id: 'seat', context: 'seat', priority: 1, bindings: [{ name: 'stand', action: 'use', controls: ['keyboard/Space'], modifiers: [], trigger: { kind: 'pressed', settings: {} } }] };
const kb = fake('keyboard', 'keyboard', [{ value: keys('Space'), presses: { 'keyboard/Space': 1 } }]);
const both = evaluate([preset('keyboard-mouse'), seat], [{ ...kb, frame: kb.frame() }], new Map(), { dt: 0.016, speeds, camera });
assert.deepEqual([both.use, both.jump, both.up], [1, 0, 0], "the seat's Space uses, so Play's does not jump");

// presets linked into a project, stored and loaded again; a rebinding kept as the binding's override
defineLibrary({ name: 'presets', label: 'Presets', block: (c, id) => (c === 'inputmaps' ? INPUT_PRESETS[id] : undefined), ids: () => Object.keys(INPUT_PRESETS) });
const doc = createDoc(), ctx = { doc, selection: [] };
call(ctx, 'data.link', { collection: 'inputmaps', from: 'xbox', id: 'gamepad' });
assert.deepEqual({ ...doc.stored.inputmaps.gamepad, link: { ...doc.stored.inputmaps.gamepad.link, base: undefined } }, { id: 'gamepad', link: { library: 'presets', id: 'xbox', base: undefined }, override: {} }, 'a fresh link stores no bindings, only those it took in');
assert.equal(doc.data.inputmaps.gamepad.bindings.length, INPUT_PRESETS.xbox.bindings.length);
const jump = INPUT_PRESETS.xbox.bindings.findIndex((b) => b.name === 'jump');
call(ctx, 'data.set', { path: `inputmaps["gamepad"].bindings[${jump}].controls[0]`, value: 'gamepad/buttonEast' });
const stored = JSON.parse(JSON.stringify(doc.stored));
assert.deepEqual(stored.inputmaps.gamepad.override, { 'bindings["jump"].controls': { added: [{ after: null, item: 'gamepad/buttonEast' }], removed: ['gamepad/buttonSouth'] } }, 'a rebinding is one override, its controls changed item by item');
const again = createDoc(); assert.deepEqual(again.load(stored), []);
assert.equal(again.data.inputmaps.gamepad.bindings.find((b) => b.name === 'jump').controls[0], 'gamepad/buttonEast', 'it reads back after a reload');
assert.equal(again.data.inputmaps.gamepad.layout, 'xbox');
assert.deepEqual(again.load({ inputmaps: { mine: { device: 'touch', bindings: [{ name: 'go', action: 'move', controls: ['touch/stick'] }] } } }), []);
assert.deepEqual(again.data.inputmaps.mine.bindings[0].trigger, { kind: 'held', settings: {} }, 'a stored map gets its defaults back');

// players, as couch co-op games join them: a new pad joins no one by itself (join.js asks which player it is for); one
// given a player does not jump on the press that gave it; holding View leaves; a pad disconnecting pauses its player
const padNow = (id, value = {}) => devices.set(id, fake(id, 'gamepad', [pad(value)]));
const said = () => toasts.map((t) => t.text).at(-1);
const T = 1e6;
for (const id of ['keyboard', 'touch']) devices.set(id, fake(id, id, [{}]));
['gamepad:0', 'gamepad:1'].forEach((id) => padNow(id));
players.splice(0, players.length, newSlot(['keyboard', 'touch']));
padNow('gamepad:0', { buttonSouth: 1 }); joinPads(['gamepad:0'], T);
assert.deepEqual(players.map((p) => p.devices), [['keyboard', 'touch']], 'a new pad waits to be asked');
assert.equal(addPlayer('gamepad:0', 'ybot'), 2, 'chosen as a new player, it joins as player 2');
assert.deepEqual([players[1].devices, players[1].model], [['gamepad:0'], 'ybot'], 'drawn as the model chosen');
joinPads(['gamepad:0'], T);
assert.equal(playerInput(1, {}, { dt: 0.016, speeds, camera }).actions.jump, 0, 'the A that joined does not jump');
padNow('gamepad:0'); joinPads(['gamepad:0'], T);
devices.get('gamepad:0').connected = () => false; joinPads([], T);
assert.deepEqual([paused(players[1]), paused(players[0]), said()], [true, false, 'Player 2 paused: Gamepad disconnected'], 'its pad disconnecting pauses player 2');
padNow('gamepad:0'); joinPads(['gamepad:0'], T);
assert.deepEqual([paused(players[1]), said()], [false, 'Player 2 resumes (Gamepad reconnected)'], 'reconnected, it resumes');
padNow('gamepad:0'); devices.get('gamepad:0').connected = () => false; joinPads([], T); padNow('gamepad:1'); joinPads(['gamepad:1'], T);
assert.deepEqual([players[1].devices, said()], [['gamepad:1'], 'Player 2 resumes (Gamepad)'], 'another pad plugged in takes the paused player on');
padNow('gamepad:1', { select: 1 }); joinPads(['gamepad:1'], T); joinPads(['gamepad:1'], T + 1000);
assert.equal(players.length, 2, 'View held a moment is not leaving');
joinPads(['gamepad:1'], T + 1600);
assert.deepEqual([players.map((p) => p.devices), said()], [[['keyboard', 'touch']], 'Player 2 left'], 'View held 1.5 s leaves; player 1 keeps the keyboard');
padNow('gamepad:1'); joinPads(['gamepad:1'], T);
assert.equal(players.length, 1, 'a pad that left joins again only when asked');
assignDevice('gamepad:1', 0);
assert.deepEqual(players[0].devices, ['keyboard', 'touch', 'gamepad:1'], 'chosen for player 1, it plays player 1');
joinPads(['gamepad:1'], T);

players.splice(0, players.length, newSlot(['keyboard', 'touch', 'gamepad:0']), newSlot(['gamepad:1']));
assignDevice('gamepad:2', 1);
players[1].character = 'scout';
assert.deepEqual([driverOf('scout'), driverOf('runner')], [1, 0], 'a player drives the Character it names; the first the others');
assert.deepEqual(mapsOf({}, players[1]).map((m) => m.id), ['xbox'], "a project with no maps plays the presets");
devices.set('gamepad:0', fake('gamepad:0', 'gamepad', [pad({ leftStick: [0, 1] })]));
devices.set('gamepad:1', fake('gamepad:1', 'gamepad', [pad({ leftStick: [1, 0], buttonSouth: 1 })]));
devices.set('gamepad:2', fake('gamepad:2', 'gamepad', [pad({})]));
for (const id of ['keyboard', 'touch']) devices.set(id, fake(id, id, [{}]));
const one = playerInput(0, {}, { dt: 0.016, speeds, camera }).actions, two = playerInput(1, {}, { dt: 0.016, speeds, camera }).actions;
near(one.move, [0, 3.5], "player 1 runs on its pad"); near(two.move, [3.5, 0], 'player 2 runs its own way on its own');
assert.deepEqual([one.jump, two.jump], [0, 1], "player 2's A jumps player 2 alone");

// Use's offers by the control's place: keys 1 to 4, X and Y, the touch Use Button
assert.deepEqual(['keyboard-mouse', 'xbox', 'touch'].map((id) => boundControls([preset(id)], preset(id).device, 'use')), [Object.keys(keys('Digit1', 'Digit2', 'Digit3', 'Digit4')), ['gamepad/buttonWest', 'gamepad/buttonNorth'], ['touch/use']]);
devices.set('keyboard', fake('keyboard', 'keyboard', [{ value: keys('Digit2'), presses: { 'keyboard/Digit2': 1 } }]));
const keyed = playerInput(0, {}, { dt: 0.016, speeds, camera });
assert.deepEqual([keyed.device, keyed.which('use'), intentOf(keyed.actions, camera, 'sit')], ['keyboard', 1, { velocity: [0, 3.5], style: {}, actions: { move: 3.5, use: 1 }, action: 'use', offer: 'sit' }], 'key 2 takes the second offer; the keyboard is the device in use');
devices.set('keyboard', fake('keyboard', 'keyboard', [{}]));
assert.equal(playerInput(0, {}, { dt: 0.016, speeds, camera }).device, 'gamepad', 'a stick pushed makes the pad the device in use');
assert.equal(intentOf({ ...keyed.actions, jump: 1 }, camera, 'sit').offer, undefined, 'a jump takes no offer');
removePlayer(1);
assert.deepEqual(players.map((p) => p.devices), [['keyboard', 'touch', 'gamepad:0']], "a player leaving does not give player 1 its pads");

// the touch widgets apart and inside any Play area of 120 by 200 px or more: phones portrait and landscape, the area
// beside the sidebar, maximized
const overlaps = (a, b) => !(a.x + a.size <= b.x || b.x + b.size <= a.x || a.y + a.size <= b.y || b.y + b.size <= a.y);
for (let w = 120; w <= 1400; w += 20) for (let h = 200; h <= 1400; h += 20) {
  const { widgets, text } = touchLayout(w, h), all = Object.values(widgets);
  assert.ok(all.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.size <= w && r.y + r.size <= h), `${w}x${h}: a widget leaves the area`);
  assert.ok(all.every((r, k) => all.slice(k + 1).every((o) => !overlaps(r, o))), `${w}x${h}: widgets overlap`);
  assert.ok(all.every((r) => r.y >= text.h || r.x >= text.w), `${w}x${h}: a widget covers the overlay text`);
}
assert.ok(touchLayout(400, 800).widgets.stick.size >= 120, 'a phone in portrait gets a thumb-sized stick');
console.log('input: all passed');
