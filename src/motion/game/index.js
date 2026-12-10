// The game-side package: a packaged Character played in a game (GameCharacter, engine-neutral), kept live to Aya's
// edits (follow), and Babylon's component for it (AyaCharacter) with the World it asks of the game's scene.
export { GameCharacter, readPackage } from './character.js';
export { follow } from './live.js';
export { AyaCharacter, babylonWorld } from '../../engines/babylon/index.js';
