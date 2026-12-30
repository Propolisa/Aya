// A packaged Character played in a game, engine-neutral and wiring only: the player's devices through the package's
// Input Maps as an Intent, the Character stepped, its pose retargeted to the model's bones and the follow camera placed,
// all by the app's own modules. An engine hands it its devices and World and draws what it answers: the bones' local
// turns, the hips' place and the view.
import { controlsOf } from '../../src/input/controls-of.js';
import { pictureOf } from '../../src/input/device-pictures.js';
import { evaluate } from '../../src/input/evaluate.js';
import { intentOf, SPEEDS } from '../../src/input/intent.js';
import { playMaps } from '../../src/input/presets.js';
import { aheadOf, aimsOf, askedView, cameraOver, followCamera, FOV, FRAMED, leadView, lookedBy, lookOf, playCamera, tilted, upOf, wayOf } from '../../src/motion/camera.js';
import { worldPose } from '../../src/motion/runtimes/pipeline.js';
import { bindRetarget } from '../../src/motion/skeleton-retarget.js';
import { flatPose, posePlaces } from '../../src/geometry/cloth/skin-pose.js';
import { unplayable } from '../../src/motion/game/package.js';
import { placedProps } from '../../src/motion/props-placed.js';

// a GameCharacter played from devices and drawn on a model: rig, the model's Skeleton block when it is not the Character's; camera, whether it is followed
// by Aya's camera: without, a game with one of its own is spared its rays, and `eye`, `target`, `up` and `fov` are not told
export function createPlayer(character, { speeds = SPEEDS, rig = null, camera = true } = {}) {
  const { data, model } = character.pkg, missing = !rig && unplayable(data.id, data);
  if (missing) throw new Error(missing);
  let settings = playCamera(data); const over = cameraOver(), follow = followCamera(settings.distance), lead = leadView(), state = new Map();
  const skeleton = rig ?? data.skeleton, binding = bindRetarget(skeleton, model.skeleton), types = Object.fromEntries(Object.entries(data.inputactions ?? {}).map(([id, a]) => [id, a.type]));
  const view = { alpha: -Math.PI / 2, beta: FRAMED.beta, eye: null, target: null, clock: 0 };
  const flat = posePlaces(binding.names);
  // devices: [{ id, kind, frame: { value(path), presses(path), repeats(path) } }], each read once this frame
  const input = (dt, devices) => {
    const ahead = aheadOf(view.alpha);
    return evaluate(playMaps(data, [...new Set(devices.map((d) => d.kind))]), devices, state, { dt, speeds, camera: { ahead, right: [ahead[1], -ahead[0]] }, types });
  };
  // the Character stepped by an Intent, its pose retargeted to the model and the view placed: what an engine draws
  const drive = (dt, intent, world) => {
    view.clock += dt;
    const frame = character.update(dt, intent, world); settings = over(data, data.character, frame.root.mode, dt);
    // (a body the water carries stands on the floor it swims over, not the ground far under it)
    // (the view follows her steady line, not the ride of her hips about it)
    const [x, y, z] = character.at.map((v, k) => v - (character.ride?.[k] ?? 0)), ground = camera ? Math.max(world.ground(x, z) ?? y, frame.root.floor ?? -Infinity) : 0;
    const led = camera && lead.update(dt, { position: [x, y, z], alpha: view.alpha, player: view.beta, pivot: follow.state.pivot ?? [x, ground, z], distance: follow.state.nominal, world, c: settings }); if (led) view.alpha = led.alpha;
    const posed = worldPose(model.skeleton, character.pose, character.at, character.heading), out = binding.pose(posed, { ground: world.ground, contacts: character.contacts, hands: frame.hands, dt });
    const placed = camera && follow.update(dt, { at: [x, ground, z], aims: aimsOf(model.skeleton, posed.joints, ground), alpha: view.alpha, beta: led.beta, reach: led.reach, world, c: settings });
    // (what the Frame's nodes ask of the view, laid over the followed one: zoom, shake, sway, pull)
    const asked = camera && frame.camera ? askedView({ target: placed.pivot, alpha: view.alpha, beta: placed.beta, radius: placed.distance, fov: FOV.normal * led.zoom }, frame.camera, view.clock) : null;
    const target = (asked || placed) && (asked?.target ?? placed.pivot), turned = asked && wayOf(asked.alpha, asked.beta), eye = asked ? target.map((v, k) => v + turned[k] * placed.distance) : placed && placed.camera;
    if (camera) Object.assign(view, { eye, target });
    // (each Character bone where the model draws it, else where the motion has it, and its turn: what its props held by bones follow)
    const bones = { names: model.skeleton.names, joints: binding.mapped.map((i, b) => (i >= 0 ? out.joints[i] : posed.joints[b])), rotations: posed.rotations };
    // (as its Body's geometry reads them: its pieces measured and hidden)
    character.drawn = { bones, frame };
    // (the step's pose as the model has it, which its Body's skin is made from)
    character.posed = flatPose(out, flat);
    return { frame, local: out.local, hips: binding.hipsLocal(out.hips), bones, props: placedProps(frame.props, bones), ...(camera && { eye, target, up: asked ? [0, 1, 0] : upOf(view.alpha, placed.beta, led.bank), fov: asked?.fov ?? FOV.normal * led.zoom }) };
  };
  return {
    names: binding.names, hips: binding.names[binding.hips],
    // the bones that sit elsewhere than the model's file has them, and where, for the engine to place once
    placed: binding.placed.map((p) => p.name), places: Float32Array.from(binding.placed.flatMap((p) => p.at)),
    // the model's bone by its own name or by the Aya part it plays (RightWrist), null when it has none: where a held thing goes
    bone: (name) => (binding.names.includes(name) ? name : Object.keys(skeleton.map ?? {}).find((b) => skeleton.map[b] === name)
      ?? binding.names[binding.pair.findIndex((k) => binding.source.rest.names[k] === name)] ?? null),
    // the view turned by the engine's own camera control, as a mouse drags an orbit camera (rad)
    turn(alpha, beta) { view.alpha += alpha; view.beta = tilted(view.beta + beta, settings); if (alpha || beta) lead.turned(); },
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
      if (actions.look) { const was = [view.alpha, view.beta]; Object.assign(view, lookedBy(view, actions.look, dt)); view.beta = tilted(view.beta, settings); if (view.alpha !== was[0] || view.beta !== was[1]) lead.turned(); }
      const ray = view.eye && { from: view.eye, dir: view.target.map((v, k) => v - view.eye[k]), look: lookOf(view.alpha, view.beta) };
      return { ...drive(dt, intentOf(actions, { ahead }, null, ray), world), actions };
    },
    // a frame played from an Intent given (a scripted run)
    drive,
  };
}

// how far an engine draws a model's wrists from where a step reckons them, m, told where it has its hips and wrists:
// by their distances, so in the engine's own axes
export function wristsOff(step, [hips, left, right]) {
  const { names, joints } = step.bones, [H, L, R] = ['Hips', 'LeftWrist', 'RightWrist'].map((n) => joints[names.indexOf(n)]);
  const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
  return Math.max(Math.abs(far(left, right) - far(L, R)), Math.abs(far(hips, left) - far(H, L)), Math.abs(far(hips, right) - far(H, R)));
}
