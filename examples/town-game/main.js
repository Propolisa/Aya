// A tiny Babylon game playing an Aya Character: its own level, its own game code (play.js) and the Character from its
// package, kept live to Aya's edits as it plays. Served by Aya's dev server: /examples/town-game/?character=default
import * as BABYLON from 'babylonjs';
import 'babylonjs-loaders';
import { GameCharacter, AyaCharacter, follow } from '../../src/motion/game/index.js';
import { buildLevel } from './level.js';
import { createPlay } from './play.js';

// (the motion adapter reads Babylon as a global, as the app has it)
globalThis.BABYLON = BABYLON;
const asked = new URLSearchParams(location.search), project = asked.get('project') ?? 'game', id = asked.get('character') ?? 'default';
const base = new URL(`/api/package/${project}/${id}/`, location.href);

const engine = new BABYLON.Engine(document.getElementById('game'), true), scene = new BABYLON.Scene(engine);
scene.clearColor = new BABYLON.Color4(0.42, 0.55, 0.68, 1);
new BABYLON.HemisphericLight('sky', new BABYLON.Vector3(0.3, 1, 0.2), scene).intensity = 1.1;
const camera = new BABYLON.ArcRotateCamera('camera', -Math.PI / 2, 1.15, 6, new BABYLON.Vector3(0, 1, 0), scene);
camera.attachControl(); camera.lowerRadiusLimit = 2.5; camera.upperRadiusLimit = 14;
buildLevel(scene);

// the package's files, waiting for Aya to write them when it has not yet (it writes them as it opens the project)
const hud = document.getElementById('hud'), say = (text) => { hud.textContent = text; };
async function loadCharacter() {
  for (;;) {
    try { return await GameCharacter.load(base, { position: [0, 0], heading: 0 }); }
    catch { say(`waiting for Aya to package ${project}/${id}: open Aya with ?project=${project}`); new BroadcastChannel('aya:package').postMessage({ join: { project, id } }); await new Promise((r) => setTimeout(r, 1000)); }
  }
}
const character = await loadCharacter();
const loaded = await BABYLON.LoadAssetContainerAsync('/models/Xbot.glb', scene);
loaded.addAllToScene();
const hero = new AyaCharacter(scene, loaded, character);
follow(character, { project, id, base, hot: import.meta.hot });

// the loop's time: from an edit in Aya to the first frame drawn with it, kept for the HUD and checks
const loop = globalThis.ayaLoop = { swaps: [] };
hero.onSwapObservable.add((e) => scene.onAfterRenderObservable.addOnce(() => loop.swaps.push({ ...e, ms: e.sent ? performance.timeOrigin + performance.now() - e.sent : null })));

// the game's state outlives its code: play.js is swapped in place when edited (Vite HMR), the scene and Character kept
const game = { scene, camera, hero, hud, state: { coins: new Set() } };
let play = createPlay(game);
import.meta.hot?.accept('./play.js', (next) => { play.dispose(); play = next.createPlay(game); });
engine.runRenderLoop(() => { play.update(engine.getDeltaTime() / 1000); scene.render(); });
addEventListener('resize', () => engine.resize());
