// The game API's own contracts (exports/api): what a game's Character answers beside its Frames. Read by the API's
// generators only, so the runtime never makes them.
import { z } from 'zod';
import { Frame, Prop } from '../contracts.js';
import { Actions } from '../../input/contracts.js';

const Vec2 = z.tuple([z.number(), z.number()]), Vec3 = z.tuple([z.number(), z.number(), z.number()]), Vec4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
// where one of a Character's props is this frame (motion/props-placed.js), in Aya's axes
export const PlacedProp = z.object({ key: z.union([z.string(), z.number()]).meta({ description: 'Its own, kept while it is given: its id, else its place among the props' }), prop: Prop,
  at: Vec3.meta({ description: 'Where it is, m' }), turn: Vec4.meta({ description: 'Its turn, w, x, y, z' }), scale: Vec3, points: z.array(Vec3).nullable().meta({ description: "A tube's or line's points in the world, m" }) });

// where a game's Character first stands (GameCharacter)
export const Place = z.object({ position: Vec2.optional().meta({ description: 'Where it stands, world x and z, m' }), heading: z.number().optional().meta({ description: 'Its heading, rad' }) });
// what a button offers where the Character is (offers()), nearest first
export const Offer = z.object({ rule: z.string().meta({ description: "The rule's id, which Intent.offer takes" }), label: z.string().meta({ description: 'Its name, as a prompt shows it' }),
  button: z.string().meta({ description: 'The Input Action that takes it' }), distance: z.number().meta({ description: 'How far it is, m' }),
  target: z.object({ name: z.string().optional(), at: Vec3.meta({ description: 'Where a prompt points' }), using: z.boolean().optional().meta({ description: 'The body uses it already (the seat sat on)' }) }) });
// what a game's Character does now (GameCharacter state)
export const CharacterState = z.object({ position: Vec3.meta({ description: 'Where it stands, m' }), heading: z.number().meta({ description: 'Its heading, rad' }),
  speed: z.number().meta({ description: 'Its ground speed, m/s' }), move: z.string().nullable().meta({ description: "The kind of the move it plays, or null" }),
  rule: z.string().nullable().meta({ description: 'The rule whose move plays, or null' }), airborne: z.boolean(), mode: z.string().meta({ description: "The mode it goes on in by name (Swim), '' as itself" }), version: z.number().meta({ description: "Its package's version" }) });
// a newer package taken as it plays (GameCharacter swap)
export const Swap = z.object({ how: z.enum(['configured', 'rebuilt', 'reloaded']).meta({ description: 'Configured in place, made again on the same model, or a new model' }),
  version: z.number().optional(), sent: z.number().optional().meta({ description: 'When Aya sent the edit, ms' }), via: z.enum(['files', 'channel']).optional() });
// a Script's error as a game hears it
export const ScriptError = z.object({ id: z.string().meta({ description: 'The Script' }), message: z.string(), line: z.number().optional(), function: z.string().optional(), text: z.string().meta({ description: 'The whole error, to log' }) });
// a frame a game's Player played (exports/runtime/play.js): what the engine draws
export const Played = z.object({ frame: Frame, local: z.instanceof(Float32Array).meta({ description: "Each model bone's local turn, xyzw, 4 floats a bone in the order of the Player's names" }),
  hips: Vec3.meta({ description: "The hips' place in their parent's space" }), eye: Vec3.meta({ description: "The view's eye, m" }), target: Vec3.meta({ description: 'What the view looks at, m' }),
  up: Vec3.meta({ description: 'What is up in the view, a unit vector: rolled as a Camera banks into turns' }),
  fov: z.number().meta({ description: "The view's field of view across its height, rad" }), props: z.array(PlacedProp).meta({ description: "The Character's props placed, to draw" }), actions: Actions.optional().meta({ description: 'The Input Actions its devices made, when they played it' }) })
  .meta({ description: 'A frame a Player played: the Frame, the model posed and the view placed' });
// a Clip a game's Character plays by name (GameCharacter playClip)
export const GameClip = z.object({ id: z.string().meta({ description: 'Its key in Aya, <dataset>/<name>' }), name: z.string().meta({ description: 'Its name, which playClip takes' }),
  length: z.number().meta({ description: 'How long it is, s' }), plays: z.array(z.string()).meta({ description: 'What it moves: body, hands, face' }) });
// a Character sent somewhere (goTo) standing there
export const Arrival = z.object({ at: Vec3.meta({ description: 'Where it stands, m' }) });
