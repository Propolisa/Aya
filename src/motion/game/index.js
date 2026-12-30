// The game-side package: a packaged Character played in a game (GameCharacter, engine-neutral), kept live to Aya's
// edits (follow), Babylon's component for it (AyaCharacter) with the World it asks of the game's scene, and the Player
// that plays it from the page's devices on a model, as a game's own loop draws it.
export { GameCharacter, readPackage } from './character.js';
export { blackBox, replayed } from './black-box.js';
export { propFile } from './package.js';
export { follow } from './live.js';
export { AyaCharacter, babylonWorld, frameTime, modelSkeleton, morphsOf, piecesOf } from '../../engines/babylon/index.js';
export { drawProps } from '../../playground/props.js';
export { babylonBody } from '../../engines/babylon/body.js';
export { babylonFace } from '../../engines/babylon/face.js';
export { createPlayer } from '../../../exports/runtime/play.js';
export { browserDevices, pressLog } from '../../input/web-devices.js';
// (loose locks beside what a body wears: exports/face/face.js swingLocks, in the pool its scene's cloth is in)
export { swaying } from '../../geometry/creator/hair-sway.js';
export { poolOf } from '../../geometry/cloth/solver.js';
