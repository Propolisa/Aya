// A scenario recorded in a page of Aya's test server: Babylon draws an exported level in its look and the model posed
// by the runtime's player (drive, exports/runtime/play.js) from its follow camera, a canvas picture a frame. The World
// is the app's on the GLB (laid as scenes.mjs lays it), so the run is the one equivalence compares.
import { GameCharacter, readPackage, createPlayer, wristsOff } from '../runtime/index.js';
import { babylonWorld } from '../../src/engines/babylon/index.js';
import { applyLook } from '../../src/engines/babylon/look.js';
import { laid } from '../scenes/laid.js';
import { begin, digestOf, intentsOf, ready } from '../equivalence/scenario.js';
import { SCENARIOS } from '../equivalence/scenarios.js';

// level, look, model, rig (null for the Character's own): URLs; pkg: the package folder's full URL; scenario: its
// name. Answers its frames' count and step(), which plays the next frame and answers its picture as a PNG data URL.
export async function start(canvas, { level, look, model, rig, pkg, scenario: name }) {
  const B = BABYLON, scene = new B.Scene(new B.Engine(canvas, true, { preserveDrawingBuffer: true }));
  (await B.LoadAssetContainerAsync(level, scene)).addAllToScene();
  // (its look read from the nodes as loaded, then laid for the World)
  const lit = applyLook(scene, await (await fetch(look)).json());
  laid(B, scene);
  const world = babylonWorld(scene);
  const loaded = await B.LoadAssetContainerAsync(model, scene);
  loaded.addAllToScene();
  loaded.animationGroups.forEach((g) => g.stop());
  loaded.meshes.forEach((m) => { m.isPickable = false; m.alwaysSelectAsActiveMesh = true; lit.shadows?.addShadowCaster(m); });
  const character = ready(new GameCharacter(await readPackage(pkg))), player = createPlayer(character, { rig: rig && (await (await fetch(rig)).json()) });
  const byName = new Map(loaded.skeletons[0].bones.map((b) => [b.name, b.getTransformNode()]));
  const bones = player.names.map((n) => byName.get(n) ?? null), hips = byName.get(player.hips);
  bones.forEach((n) => { if (n) n.rotationQuaternion ??= B.Quaternion.FromEulerVector(n.rotation); });
  player.placed.forEach((name, i) => byName.get(name)?.position.copyFromFloats(...player.places.subarray(3 * i, 3 * i + 3)));
  const camera = new B.UniversalCamera('camera', B.Vector3.Zero(), scene);
  Object.assign(camera, { minZ: 0.05, maxZ: 1000 });
  scene.activeCamera = camera;
  const scenario = SCENARIOS[name], intents = intentsOf(scenario), dt = scenario.dt ?? 1 / 30;
  begin(character, world, scenario);
  await scene.whenReadyAsync();
  let next = 0, off = 0;
  const digests = [];
  const step = () => {
    const out = player.drive(dt, intents[next++], world);
    digests.push(digestOf(character, out.frame));
    bones.forEach((n, i) => n?.rotationQuaternion.set(out.local[4 * i], out.local[4 * i + 1], out.local[4 * i + 2], out.local[4 * i + 3]));
    hips?.position.set(...out.hips);
    off = Math.max(off, wristsOff(out, ['Hips', 'LeftWrist', 'RightWrist'].map((part) => { const n = byName.get(player.bone(part)); n.computeWorldMatrix(true); return n.getAbsolutePosition().asArray(); })));
    camera.position.set(...out.eye);
    camera.setTarget(new B.Vector3(...out.target));
    camera.fov = out.fov;
    scene.render();
    return canvas.toDataURL('image/png');
  };
  return { frames: intents.length, step, digests: () => ({ frames: digests, wrists: off }) };
}
