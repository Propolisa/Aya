// The input as commands, so a button, F3, a script and the assistant change it alike: a preset for a kind of device, a
// control rebound, a device given to a player, players added and removed. The Input Maps are the project's, so undo
// walks them back; the players and their devices belong to this device, as the preferences do.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { setPath } from '@/core/builtins.js';
import { presetLink } from '@/motion/preset-library.js';
import { actions } from './actions.js';
import { DEVICES, controlName, deviceOfPath } from './controls.js';
import { deviceOf } from './devices.js';
import { InputMap } from './maps.js';
import { DEFAULT_PRESETS, INPUT_PRESETS, playMap, playMapId } from './presets.js';
export { playMap, playMapId };
import { assignDevice, joinPads, newSlot, paused, players, removePlayer } from './players.js';
import { move, nextModel, order } from './join.js';
import { MODELS } from '@/models/index.js';

defineTopic({ name: 'input', describe: 'How players play: Input Actions (move, jump, freerun...), Input Maps binding device controls to them, and player slots with their devices',
  doc: `Actions: ${[...actions.values()].map((a) => `${a.id} (${a.type})`).join(', ')}. An Input Map binds one kind of device (keyboard, gamepad, touch) for a context (play): each binding names an action, its controls (keyboard/KeyW, mouse/right, gamepad/buttonSouth, gamepad/leftStick, touch/stick), modifiers (deadzone, curve, scale, invert, wasd, camera, speed) and a trigger (held, pressed, toggle, tap, buffered). A project without a map for a device plays its preset. Each player slot has its own devices. A pad joins player 1 unless the keyboard or mouse was used lately; then, as in couch co-op games, Start or A on it joins a new player, who plays a copy of the Character beside player 1. Holding View leaves; a pad disconnecting pauses its player. input.bindings and input.players read them.` });

const Device = z.enum(Object.keys(DEVICES)).meta({ description: 'The kind of device: keyboard (keyboard and mouse), gamepad or touch' });
const Preset = z.enum(Object.keys(INPUT_PRESETS)).meta({ description: 'The preset', descriptions: Object.fromEntries(Object.entries(INPUT_PRESETS).map(([k, p]) => [k, p.name])) });
const Player = z.number().int().min(1).meta({ description: 'The player, from 1' });
const fail = (message) => { throw new CommandError(message); };

// the id of the project's Play map for a kind of device, or the one it gets
// the Play map a kind of device plays: the project's, else its default preset
// whether the project changed a linked map: rebound a control, added or removed a binding
export const changedIn = (doc, id) => Object.keys(doc.stored.inputmaps?.[id]?.override ?? {}).length > 0;
const slotOf = (player) => (players[player - 1] ? player - 1 : fail(`no player ${player}; there are ${players.length}`));

defineCommand({
  name: 'input.preset_apply', label: 'Apply Input Preset', effect: 'edit',
  describe: "Play a kind of device with an Input Map preset (Keyboard and Mouse, Xbox Controller, PlayStation Controller, Touch); applied again, it resets the project's map to it",
  doc: 'The project links the preset as its Play map for that device, so the preset\'s later changes reach it; a rebinding is kept as an override of the binding.',
  input: z.object({ device: Device, preset: Preset }),
  confirm: ({ doc }, { device }) => (changedIn(doc, playMapId(doc.data, device)) ? `Reset the ${DEVICES[device].label} bindings changed in this project?` : ''),
  run: ({ doc }, { device, preset }) => {
    if (INPUT_PRESETS[preset].device !== device) fail(`${INPUT_PRESETS[preset].name} is a ${INPUT_PRESETS[preset].device} preset, not a ${device} one`);
    const id = playMapId(doc.data, device);
    doc.set(['inputmaps', id], presetLink(InputMap, id, preset));
    return `inputmaps["${id}"]`;
  },
});

defineCommand({
  name: 'input.binding_set', label: 'Rebind', effect: 'edit',
  describe: 'Bind one of a binding\'s controls to another: a key, a mouse or gamepad button, a stick, a touch widget',
  doc: 'binding: its name in the map, as input.bindings lists it (jump, move, freerun click). control: which of its controls, from 0 (move\'s are up, down, left and right). to: a control path of the same device, keyboard/KeyF, mouse/right, gamepad/buttonEast, gamepad/rightStick, touch/secondary. A project still playing the preset links it first.',
  input: z.object({ device: Device, binding: z.string(), control: z.number().int().min(0).default(0), to: z.string().regex(/^\w+\/\w+$/).meta({ description: 'A control path, e.g. keyboard/KeyF' }) }),
  run: (ctx, { device, binding, control, to }) => {
    if (deviceOfPath(to) !== device) fail(`${to} is not a ${DEVICES[device].label} control`);
    const id = playMapId(ctx.doc.data, device);
    if (!ctx.doc.get(['inputmaps', id])) ctx.doc.set(['inputmaps', id], presetLink(InputMap, id, DEFAULT_PRESETS[device]));
    const bindings = ctx.doc.get(['inputmaps', id, 'bindings']), i = bindings.findIndex((b) => b.name === binding);
    if (i < 0) fail(`no binding ${binding}; bindings: ${bindings.map((b) => b.name).join(', ')}`);
    if (control >= bindings[i].controls.length) fail(`${binding} has ${bindings[i].controls.length} controls`);
    setPath(ctx, { path: `inputmaps["${id}"].bindings[${i}].controls[${control}]`, value: to });
  },
});

defineCommand({
  name: 'input.bindings', label: 'Input Bindings', effect: 'read',
  describe: "List each kind of device's Play bindings: the action, the controls by path and name, the trigger and modifiers",
  input: z.object({ device: Device.optional() }),
  run: ({ doc }, { device }) => (device ? [device] : Object.keys(DEVICES)).map((d) => {
    const map = playMap(doc.data, d);
    return { device: d, map: map.id, preset: map.link?.id ?? (doc.get(['inputmaps', map.id]) ? null : map.id), layout: map.layout,
      bindings: map.bindings.map((b) => ({ name: b.name, action: b.action, controls: b.controls.map((path) => ({ path, name: controlName(path, map.layout) })), trigger: b.trigger.kind, modifiers: b.modifiers.map((m) => m.kind) })) };
  }),
});

defineCommand({
  name: 'input.players', label: 'Players', effect: 'read', describe: 'List the players, their devices and the Character each drives',
  input: z.object({}),
  run: () => { joinPads(); return players.map((p, i) => ({ player: i + 1, character: p.character || null, paused: paused(p), devices: p.devices.map((id) => ({ id, label: deviceOf(id).label, connected: deviceOf(id).connected() })) })); },
});

defineCommand({
  name: 'input.device_assign', label: 'Assign Device', effect: 'view',
  describe: 'Give a device to a player: keyboard, touch, or a gamepad by its index (gamepad:0); it leaves the player it had',
  input: z.object({ device: z.string().regex(/^(keyboard|touch|gamepad:\d+)$/).meta({ description: 'keyboard, touch or gamepad:<index>' }), player: Player }),
  run: (_, { device, player }) => assignDevice(device, slotOf(player)),
});

defineCommand({ name: 'input.player_add', label: 'Add Player', effect: 'view', describe: 'Add a player slot drawn as a model; give it devices with input.device_assign, or press a button on a new pad and choose New Player',
  input: z.object({ model: z.enum(Object.keys(MODELS)).optional().meta({ description: 'The model it is drawn as; the next in the order new players are drawn in that no one plays as when left out' }) }),
  run: (_, { model = nextModel() }) => { players.push(newSlot([], model)); return players.length; } });

defineCommand({ name: 'input.player_model', label: 'Drawn As', effect: 'view', describe: 'Choose the model a player is drawn as; none: as the view draws Characters',
  input: z.object({ player: Player, model: z.enum(['', ...Object.keys(MODELS)]).default('') }),
  run: (_, { player, model }) => { players[slotOf(player)].model = model; } });

defineCommand({ name: 'input.model_order', label: 'Order Player Models', effect: 'view', describe: 'Move a model in the order new players are drawn in',
  input: z.object({ model: z.enum(Object.keys(MODELS)), by: z.number().int().meta({ description: 'Places, below 0 earlier' }) }),
  run: (_, { model, by }) => { move(model, by); return [...order]; } });

defineCommand({ name: 'input.player_remove', label: 'Remove Player', effect: 'view', describe: 'A player leaves: its keyboard and touch go to player 1, its pads ask again when pressed',
  input: z.object({ player: Player }), run: (_, { player }) => { if (player === 1) fail('player 1 stays'); removePlayer(slotOf(player)); } });

defineCommand({ name: 'input.player_drive', label: 'Drive Character', effect: 'view', describe: 'Choose the Character a player drives; none: the one playing',
  input: z.object({ player: Player, character: ref('characters', 'The Character it drives; none for the one playing').default('') }),
  run: ({ doc }, { player, character }) => { if (character && !doc.get(['characters', character])) fail(`no characters["${character}"]`); players[slotOf(player)].character = character; } });
