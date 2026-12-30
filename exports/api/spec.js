// The game API's public members over the runtime's contracts (src/motion/contracts.js, game/contracts.js,
// src/input/contracts.js): generate.mjs writes each language's API from these. A type is a contract by name, a primitive
// (number, string, boolean, void, unknown), Ground ([x, z]), Vec3, Float32Array, Package, World, Devices, a class here,
// or one of those as X[], X?, Record<X> or Promise<X>. `cs` names a member as C#
// does where its JS name would mislead there; otherwise C# takes the name in PascalCase.
import { Intent, Frame, Event, Prop } from '../../src/motion/contracts.js';
import { Offer, CharacterState, Swap, ScriptError, Place, Played, PlacedProp, Arrival, GameClip } from '../../src/motion/game/contracts.js';
import { Actions, Binding, ControlRow, ControlGroup, Controls } from '../../src/input/contracts.js';

export const contracts = { Intent, Frame, Event, Prop, Offer, CharacterState, Swap, ScriptError, Place, Arrival, GameClip, Actions, Played, PlacedProp, Binding, ControlRow, ControlGroup, Controls };
// (the contracts' JSDoc typedefs, written into TypeScript as they are)
export const typedefs = ['World', 'NodeContext', 'Clock'];

const event = (name, type, describe, cs) => ({ name, type, describe, cs });

export const character = {
  name: 'GameCharacter', cs: 'Character',
  describe: 'A packaged Character played in a game: asked an Intent and stepped each frame, its place, pose and events kept for the engine to draw',
  statics: [
    { name: 'load', args: [['base', 'string', 'The package folder, a URL'], ['place', 'Place?']], returns: 'Promise<GameCharacter>', describe: 'A Character made from the package at `base`' },
  ],
  methods: [
    { name: 'update', cs: 'Step', args: [['dt', 'number', 'Seconds this step covers'], ['intent', 'Intent?'], ['world', 'World?']], returns: 'Frame', describe: 'One step of `dt` s asked `intent` in `world`: the Frame' },
    { name: 'teleport', args: [['position', 'Ground'], ['heading', 'number?', 'rad; the one it has when left out']], returns: 'void', describe: 'Stood afresh at a place, as a spawn places it' },
    { name: 'launch', args: [['position', 'Vec3', 'World place of its hips, m'], ['velocity', 'Vec3', 'm/s'], ['heading', 'number?', 'rad; the one it has when left out']], returns: 'void', describe: 'Let go in motion, as what carried it does (a dive, a vehicle, a cutscene): it goes on from there through the air, into water or at a run' },
    { name: 'offers', args: [], returns: 'Offer[]', describe: "What each button offers where it is, nearest first: a prompt's text and target" },
    { name: 'prepare', args: [], returns: 'boolean', describe: "The model's move data made now, not in the first frames; whether any is left" },
    { name: 'swap', args: [['pkg', 'Package']], returns: 'string', describe: "A newer package in place of this one, the Character playing on: how it was taken (Swap's how)" },
    { name: 'goTo', args: [['position', 'Ground?', 'World x and z, m; null stops it where it is'], ['pace', 'number?', 'm/s steered straight, 1.4 (a walk) when left out; a routed one walks, or freeruns by its Intent\'s style'], ['near', 'number?', 'm it arrives within; 0.35 when left out']], returns: 'void', describe: "Sent to a place as an AI sends it, routed where its model learned moves, until it arrives (arrived). Its Intent's velocity is set for it meanwhile" },
    { name: 'playClip', args: [['name', 'string', "The Clip's name, or its key (clips)"], ['loop', 'boolean?', 'Plays until stopped; once when left out'], ['fade', 'number?', 's it eases in and out over, 0.2 when left out'], ['speed', 'number?', '1 when left out'], ['weight', 'number?', 'How much of it applies, 0 to 1; 1 when left out']], returns: 'boolean', describe: 'A Clip played over what the Character does, on the parts the Clip moves alone: a face over a walk, a wave over a run. Whether it has that Clip' },
    { name: 'stopClip', args: [['name', 'string?', 'The Clip; every one playing when left out'], ['fade', 'number?', 's it eases out over; as it eased in when left out']], returns: 'void', describe: 'A Clip playClip plays, eased out' },
    { name: 'startRecording', args: [['level', 'string?', 'The exported level it plays on (park, town), where Aya replays it exactly']], returns: 'void', describe: 'The play from now on kept for Aya, as QA keeps a session: where it starts and each step\'s Intent' },
    { name: 'stopRecording', args: [], returns: 'string', describe: 'The play kept since startRecording, as JSON for scripts/game-recording.mjs to make a Recording Aya opens; empty when none was' },
  ],
  properties: [
    { name: 'at', cs: 'Position', type: 'Vec3', describe: 'Where it stands, m; its height unknown (null) until its first step' },
    { name: 'heading', type: 'number', describe: 'Its heading, rad' },
    { name: 'speed', type: 'number', describe: 'Its ground speed, m/s' },
    { name: 'pose', type: 'Float32Array?', describe: "Each joint's local rotation, xyzw, 4 floats a joint; null before its first step" },
    { name: 'contacts', type: 'Record<number>', describe: 'The limb ends touching now, by bone, and how firmly (0 to 1)' },
    { name: 'state', type: 'CharacterState', describe: 'What it does now' },
    { name: 'clips', type: 'GameClip[]', describe: 'The Clips playClip plays: its Game Clips in Aya and those its layers play' },
    { name: 'pkg', cs: 'Package', type: 'Package', describe: 'The package it plays' },
  ],
  // kinds on() takes: each Event kind, every Event as event, and two of the game's own
  events: [
    ...['footfall', 'liftoff', 'contact', 'commit', 'land', 'output'].map((kind) => event(kind, 'Event', `Each ${kind} Event`)),
    event('event', 'Event', 'Every Event, whatever its kind', 'AnyEvent'),
    event('swap', 'Swap', 'A newer package taken', 'Swapped'),
    event('arrived', 'Arrival', 'Arrived where goTo sent it'),
    event('clipend', 'GameClip', 'A Clip playClip played once has ended', 'ClipEnded'),
    event('script', 'ScriptError', "A Script's error", 'ScriptFailed'),
  ],
};

// the Character played from a player's devices on a model: what the engine components (Godot AyaCharacter3D, Unity
// AyaCharacter) run each frame
export const player = {
  name: 'Player', make: 'createPlayer',
  describe: "A Character played from a player's devices through its package's Input Maps, posed on a model and followed by its camera",
  methods: [
    { name: 'step', args: [['dt', 'number', 'Seconds this step covers'], ['devices', 'Devices'], ['world', 'World']], returns: 'Played', describe: 'One step played from the devices: the Intent their Input Actions make, stepped' },
    { name: 'drive', args: [['dt', 'number', 'Seconds this step covers'], ['intent', 'Intent'], ['world', 'World']], returns: 'Played', describe: 'One step played from an Intent given: a scripted run, a cutscene, an AI' },
    { name: 'input', args: [['dt', 'number', 'Seconds since the last read'], ['devices', 'Devices']], returns: 'Actions', describe: 'The Input Actions alone, as a paused game reads them for its menu' },
    { name: 'turn', args: [['alpha', 'number', 'rad about up'], ['beta', 'number', 'rad up and down']], returns: 'void', describe: "The view turned by the engine's own camera control, as a mouse drag turns an orbit camera" },
    { name: 'controls', args: [['device', 'string', 'The device kind in hand: keyboard, gamepad or touch']], returns: 'Controls', describe: 'The controls overlay: every Input Action and its bindings, the device in hand first' },
    { name: 'bone', args: [['name', 'Part', "An Aya part (RightWrist) or the model's own bone name"]], returns: 'string?', describe: "The model's bone that plays it, null when it has none: where a held thing goes" },
    { name: 'picture', args: [['device', 'string', 'The device kind'], ['layout', 'unknown', "A pad's button names, or undefined"], ['room', 'unknown', 'The pixels it is drawn in and its least label size']], returns: 'unknown', describe: "A device's picture with its bound controls labelled (src/input/device-pictures.js)" },
  ],
  properties: [
    { name: 'names', type: 'string[]', describe: "The model's bones, in the order of a Played's local turns" },
    { name: 'hips', type: 'string', describe: "The model's hips bone" },
    { name: 'placed', type: 'string[]', describe: "The bones that sit elsewhere than the model's file has them, as a Skeleton's Shoulder Breadth moves its arms: to be placed once, as the model is loaded" },
    { name: 'places', type: 'Float32Array', describe: "Where each of those sits in its parent's space, three numbers a bone, as a Played's hips are told" },
  ],
};

export const functions = [
  { name: 'readPackage', args: [['base', 'string', 'The package folder, a URL']], returns: 'Promise<Package>', describe: "A package's files read" },
];
