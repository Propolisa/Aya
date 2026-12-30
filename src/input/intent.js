// A player's Input Actions as the runtime's Intent (motion/contracts.js): the asked velocity, the styles held, the
// camera's heading while Facing Lock is held, the action pressed (jump before use) with the offer Use takes, every action
// held by its value for the Character's nodes, and the camera's ray they aim with.

// m/s a full push of each gait asks
export const SPEEDS = { walk: 1.2, run: 3.5, fastest: 6 };
// the named speeds for a Character of speed `scale` against a human's (motion/runtime.js gaitScale): a swimmer's full
// push asks its own run
export const speedsFor = (scale = 1, walk = SPEEDS.walk) => ({ walk: walk * scale, run: SPEEDS.run * scale, fastest: SPEEDS.fastest * scale });

// a camera's ground-plane ahead and right, the frame Camera Relative moves in
export function cameraAxes(camera) {
  const f = camera.getForwardRay().direction, l = Math.hypot(f.x, f.z) || 1, ahead = [f.x / l, f.z / l];
  return { ahead, right: [ahead[1], -ahead[0]] };
}

// a camera's ray: through the mouse pointer while it is free over the view, as a game with a cursor aims; else (the
// pointer locked to turn the camera, a pad or touch in hand) the way the camera looks, its reticle at the screen's middle
export function cameraRay(camera, pointer = false) {
  const scene = camera.getScene(), { origin, direction } = pointer ? scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera) : camera.getForwardRay();
  return { from: origin.asArray(), dir: direction.asArray() };
}
// the actions held, each by its value (a stick's by how far it is pushed)
const heldOf = (a) => Object.fromEntries(Object.entries(a).map(([id, v]) => [id, typeof v === 'number' ? v : Math.hypot(...v)]).filter(([, v]) => v > 0));

// the styles the actions hold, in the runtime's terms
export const stylesOf = (a) => ({ ...(a.freerun && { freerun: 1 }), ...(a.sneak && { sneak: 1 }) });

// (`offer`: the rule of the character's offer Use takes, as the prompt shows it)
export const intentOf = (a, { ahead }, offer = null, camera = null) => ({
  velocity: a.move, style: stylesOf(a), actions: heldOf(a), ...(camera && { camera }),
  ...(a.facing && { facing: Math.atan2(...ahead) }), ...(a.roll && { rates: { roll: a.roll } }),
  ...((a.jump || a.use) && { action: a.jump ? 'jump' : 'use' }),
  ...(!a.jump && a.use && offer !== null && { offer }),
});
