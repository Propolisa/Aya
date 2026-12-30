// Geometry kinds: what a Body's geometry stack can do to its model, each with settings of its own, as layer kinds are for
// motion. Engine-neutral, a kind may have step(state, frame, settings), a frame of its simulation on plain arrays
// (cloth/simulation.js). On the engine: edit(ctx) returns, for each of the model's meshes it changes, a Babylon Node
// Geometry graph (with Aya's blocks, blocks.js) whose output that mesh takes; parts(ctx) the meshes it adds; and
// draw(applied, look) moves them each frame by its input (see gaze) and returns the face to play. Nothing writes the
// model's file: the stack is applied over the loaded copy and taken off again (geometry.js), and stepped by body.js.
// The app's kinds, all of them, over the open project's collections; a game registers those it draws (engines/babylon/face.js).
import { state } from '../aya.js';
import { loadGnmHead } from '../clips/gnm-head.js';
import { useCollections } from './geometry.js';
import './eyes.js';
import './cloth/kinds.js';
import './mouth.js';
import './lashes.js';
import './build.js';
import '../wearables/wear.js';

useCollections(() => state.value);
// (GNM's head read ahead, as the mouth and lids are made of it)
loadGnmHead();

export { geometryKinds, defineGeometry } from './registry.js';
