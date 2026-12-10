// A packaged Character played in a game, engine-neutral and wiring only: the player's devices through the package's
// Input Maps as an Intent, the Character stepped, its pose retargeted to the model's bones and the follow camera placed,
// all by the app's own modules. An engine hands it its devices and World and draws what it answers: the bones' local
// turns, the hips' place and the view.
import { controlsOf } from '../../src/input/controls-of.js';
import { pictureOf } from '../../src/input/device-pictures.js';
import { evaluate } from '../../src/input/evaluate.js';
import { intentOf, SPEEDS } from '../../src/input/intent.js';
import { playMaps } from '../../src/input/presets.js';
import { aheadOf, aimsOf, askedView, followCamera, FOV, lookedBy, playCamera, wayOf } from '../../src/motion/camera.js';
import { worldPose } from '../../src/motion/runtimes/pipeline.js';
import { bindRetarget } from '../../src/motion/skeleton-retarget.js';

// a GameCharacter played from devices and drawn on a model: rig, the model's Skeleton block when it is not the Character's
export function createPlayer(character, { speeds = SPEEDS, rig = null } = {}) {
  const { data, model } = character.pkg, settings = playCamera(data), follow = followCamera(settings.distance), state = new Map();
  const binding = bindRetarget(rig ?? data.skeleton, model.skeleton), types = Object.fromEntries(Object.entries(data.inputactions ?? {}).map(([id, a]) => [id, a.type]));
  const view = { alpha: -Math.PI / 2, beta: 1.2, eye: null, target: null, clock: 0, joints: null };
  // devices: [{ id, kind, frame: { value(path), presses(path), repeats(path) } }], each read once this frame
  const input = (dt, devices) => {
    const ahead = aheadOf(view.alpha);
    return evaluate(playMaps(data, [...new Set(devices.map((d) => d.kind))]), devices, state, { dt, speeds, camera: { ahead, right: [ahead[1], -ahead[0]] }, types });
  };
  // the Character stepped by an Intent, its pose retargeted to the model and the view placed: what an engine draws
  const drive = (dt, intent, world) => {
    view.clock += dt;
    const frame = character.update(dt, intent, world);
    const [x, , z] = character.at, ground = world.ground(x, z) ?? character.at[1];
    const out = binding.pose(worldPose(model.skeleton, character.pose, character.at, character.heading), { ground: world.ground, contacts: character.contacts, dt });
    const placed = follow.update(dt, { at: [x, ground, z], aims: aimsOf(model.skeleton, view.joints, ground), alpha: view.alpha, beta: view.beta, world, c: settings });
    view.joints = out.joints;
    // (what the Frame's nodes ask of the view, laid over the followed one: zoom, shake, sway, pull)
    const asked = frame.camera ? askedView({ target: placed.pivot, alpha: view.alpha, beta: placed.beta, radius: placed.distance, fov: FOV.normal }, frame.camera, view.clock) : null;
    const target = asked?.target ?? placed.pivot, turned = asked && wayOf(asked.alpha, asked.beta), eye = asked ? target.map((v, k) => v + turned[k] * placed.distance) : placed.camera;
    Object.assign(view, { eye, target });
    return { frame, local: out.local, hips: binding.hipsLocal(out.hips), eye, target, fov: asked?.fov ?? FOV.normal };
  };
  return {
    names: binding.names, hips: binding.names[binding.hips],
    // the view turned by the engine's own camera control, as a mouse drags an orbit camera (rad)
    turn(alpha, beta) { view.alpha += alpha; view.beta += beta; },
    // the controls overlay's data (src/input/controls-of.js), the device in hand first
    controls: (active) => controlsOf(data, active),
    // a device's picture with its bound controls labelled (src/input/device-pictures.js); layout: a pad's button names,
    // room: the pixels it is drawn in and its least label size, to lay it out to read there
    picture: (device, layout, room) => pictureOf(data, device, layout, room),
    // the Input Actions alone, as a paused game reads them for its menu (the Controls action that closes the overlay)
    input,
    // a frame played from the devices: the Intent they make through the package's Input Maps, driven
    step(dt, devices, world) {
      const ahead = aheadOf(view.alpha), actions = input(dt, devices);
      if (actions.look) Object.assign(view, lookedBy(view, actions.look, dt));
      const ray = view.eye && { from: view.eye, dir: view.target.map((v, k) => v - view.eye[k]) };
      return { ...drive(dt, intentOf(actions, { ahead }, null, ray), world), actions };
    },
    // a frame played from an Intent given (a scripted run)
    drive,
  };
}
