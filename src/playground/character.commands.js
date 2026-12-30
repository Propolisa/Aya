// Playing a Character in the 3D Viewport: its pipeline, layers and rules are the viewport's
// runtime, the project's default Character playing on load. The top bar's character picker, a script or the assistant
// choose another; the choice is kept for the project. The Properties
// editor shows the Character played.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { call, defineCommand, CommandError } from '@/core/commands.js';
import { setPath } from '@/core/builtins.js';
import { ui } from '@/ui/registry.js';
import { layoutOf } from '@/ui/panels/panel-state.js';
import { view } from '@/motions/player.js';
import { Settings } from '@/store/saving.js';
import { defaultCharacter, playCharacter, playing, keepRuntime, addCrowd, clearCrowd, sendCrowd, resetCast } from './character.js';
import { pickBody, picked, viewedBody } from './view-model.js';

defineCommand({
  name: 'character.play', label: 'Play Character', effect: 'view',
  describe: 'Play a Character in the 3D Viewport; left out, the project default (the one kept, else its first)',
  doc: "The choice is kept for the project, and plays again when the 3D Viewport opens; until one is chosen, the project's first Character plays (Default, made from its preset, in a new project). The keys, gamepad and touch stick drive it. Its edits apply while it plays; a new pipeline, detail or Body model reloads it.",
  input: z.object({ character: ref('characters', 'The Character; the project default when left out').optional() }),
  run: async ({ doc }, { character }) => {
    character ??= defaultCharacter() ?? undefined;
    if (!character) throw new CommandError('the project has no Character: make one (character.new)');
    const block = doc.get(['characters', character]); if (!block) throw new CommandError(`no characters["${character}"]`);
    keepRuntime(character);
    ui.active.characters = character; layoutOf('properties', 'main').tab = 'characters';
    const model = viewedBody(block)?.model; if (model) view.character = model;
    try { await playCharacter(character); } catch (e) { throw new CommandError(`${character} cannot play: ${e.message}`); }
    return playing.status;
  },
});

defineCommand({
  name: 'character.view_body', label: 'View As Body', effect: 'view',
  describe: 'Draw the Characters in the 3D Viewport as a Body, a choice of the view kept in this browser; empty: the project\'s default view Body',
  doc: "The Scene panel's gallery picks it. It never edits a Character: a Character's own Body is its default, used when neither this choice nor the project's default view Body (character.save_view_body) names one.",
  input: z.object({ body: z.string().default('').meta({ ref: 'bodies', description: 'The Body: each model is a built-in Body of its key, skeleton the bones alone' }) }),
  run: (_, { body }) => pickBody(body),
});

defineCommand({
  name: 'character.save_view_body', label: 'Save as Default', effect: 'edit',
  describe: "Save the Body the 3D Viewport draws Characters as as the project's default view Body (settings[\"project\"].body)",
  input: z.object({ body: z.string().optional().meta({ ref: 'bodies', description: 'The Body; the one viewed now when left out' }) }),
  run: ({ doc }, { body = picked.value }) => doc.set(['settings', 'project'], Settings.schema.parse({ id: 'project', name: 'project', ...doc.get(['settings', 'project']), body })),
});

defineCommand({
  name: 'character.ask', label: 'Ask Character', effect: 'view',
  describe: 'Ask the Character playing for a velocity, a facing, an action, styles or a place to go, in place of the keys, for some seconds',
  input: z.object({ velocity: z.tuple([z.number(), z.number()]).default([0, 0]).meta({ description: 'Ground velocity, m/s, world x and z' }),
    facing: z.number().optional().meta({ description: "Heading in radians; the velocity's when left out" }),
    action: z.string().optional().meta({ description: 'An action asked for, as a button presses it (jump, use)' }),
    actions: z.record(z.string(), z.number()).optional().meta({ description: 'Input Actions held, by id and value, as the action layer reads them ({ jump: 1 }); held for the seconds asked' }),
    style: z.record(z.string(), z.number()).optional().meta({ description: 'Styles asked, by id and amount (freerun: 1)' }),
    goal: z.tuple([z.number(), z.number()]).optional().meta({ description: 'A place to go, world x and z: the Character finds its way there, its route drawn by the Traversals overlay' }),
    seconds: z.number().positive().default(3) }),
  poll: () => !!playing.character,
  run: (_, { seconds, ...intent }) => { playing.asked = { intent, left: seconds }; },
});

defineCommand({
  name: 'character.go_to', label: 'Go To', effect: 'view',
  describe: 'Send the playing Character to a place: it plans its way there, its route drawn by the Traversals overlay, the keys held (freerun) still counting',
  doc: 'The Go To tool runs it with the point clicked in the 3D Viewport.',
  input: z.object({ at: z.tuple([z.number(), z.number()]).meta({ description: 'The place, world x and z, m' }) }),
  poll: () => !!playing.character,
  run: (_, { at }) => { playing.goal = at; sendCrowd(at); },
});

defineCommand({
  name: 'character.crowd', label: 'Add Crowd', effect: 'view',
  describe: "Add copies of the playing Character behind it that no player drives, as a game's extras: Go To sends them too, each to a place of its own about where it is sent, and they keep out of each other's way (motion/crowd.js)",
  input: z.object({ count: z.number().int().min(1).max(60).default(10).meta({ description: 'How many to add' }) }),
  poll: () => !!playing.character,
  run: (_, { count }) => addCrowd(count),
});

defineCommand({
  name: 'character.crowd_clear', label: 'Clear Crowd', effect: 'view',
  describe: 'Take away the copies Add Crowd made',
  poll: () => playing.crowd > 0,
  run: () => clearCrowd(),
});

defineCommand({
  name: 'character.reach_to', label: 'Reach To', effect: 'edit',
  describe: "Set where the playing Character reaches to, in the world: its last reach layer's target, or a new reach layer's",
  doc: 'The IK Target tool runs it with the point clicked in the 3D Viewport.',
  input: z.object({ at: z.tuple([z.number(), z.number(), z.number()]).meta({ description: 'The target in the world, m' }) }),
  poll: () => !!playing.character,
  run: (ctx, { at }) => {
    const path = `characters["${playing.character}"].layers`, layers = ctx.doc.get(['characters', playing.character, 'layers']), i = layers.findLastIndex((l) => l.kind === 'reach');
    if (i < 0) return call(ctx, 'layer.add', { path, kind: 'reach', settings: { space: 'world', target: at } });
    setPath(ctx, { path: `${path}[${i}].settings`, value: { ...layers[i].settings, space: 'world', target: at } });
  },
});

defineCommand({
  name: 'character.reset', label: 'Reset', effect: 'view',
  describe: "Put every playing Character back at the world's start, standing as loaded, its motion, retarget and cloth started afresh",
  input: z.object({}),
  poll: () => !!playing.character,
  run: () => resetCast(),
});

defineCommand({
  name: 'character.follow', label: 'Follow Player', effect: 'view',
  describe: "Have the Timeline and the quality checks follow a player's Character (player 1 by default)",
  doc: "The Timeline's history starts afresh on that Character; the other players' Characters are kept beside it, so a Recording keeps each one's track.",
  input: z.object({ player: z.number().int().min(1).meta({ description: 'The player, from 1' }) }),
  run: (_, { player }) => {
    if (!playing.cast.some((c) => c.player === player)) throw new CommandError(`player ${player} plays no Character; players playing: ${playing.cast.map((c) => c.player).join(', ') || 'none'}`);
    playing.follows = player - 1;
  },
});

defineCommand({
  name: 'driver.set_var', label: 'Set Gameplay Value', effect: 'view',
  describe: 'Set a gameplay value, by name (stamina), that drivers of the playing Character read, as a game sets it each frame',
  input: z.object({ name: z.string().regex(/^[A-Za-z_]\w*$/), value: z.number() }),
  run: (_, { name, value }) => { playing.vars = { ...playing.vars, [name]: value }; },
});
