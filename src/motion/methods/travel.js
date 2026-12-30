// Travel: how the latent point moves toward the point the character is asked for. Motion targets stay continuous: the
// point never jumps, whatever the asked point does. Each method paces the asked speed (`pace` moves the control, the
// asked forward and sideways speed travel heads for, toward the ask) and moves `point` and its `velocity` in place.
import { z } from 'zod';
import { defineMethod } from '../stages.js';

const Halflife = z.number().positive().default(0.3).meta({ description: 'Seconds to close half the distance' });
const Curve = z.enum(['face', 'strafe']).default('face').meta({ description: 'Asked a new way with no facing of its own, how the body gets there', descriptions: {
  face: 'It goes the way it faces as it turns, slowed by how far it still has to turn (to a stand for a turn back), so a curve is run facing along it and the turn comes from turning cycles',
  strafe: 'It steps sideways by as much as its heading still lags the way asked, so it keeps to the line asked but runs a curve crabwise' } });
const Turn = z.enum(['met', 'asked']).default('met').meta({ description: 'What the latent point is asked to turn at', descriptions: {
  met: "Past the heading's turn rate, as far as the gait there still turns slower, so the turning cycles carry the turn and the planted feet keep to the ground as recorded",
  asked: "The heading's turn rate as it is, however little the cycles there turn" } });
const Starts = z.enum(['travel', 'jump']).default('travel').meta({ description: 'Setting off from standing, or pushed again as it slows to a stand, with no recorded start to play', descriptions: {
  travel: 'The latent point travels from standing to the gait asked, through the still stretch before the slowest walk',
  jump: "The latent point jumps to a walk the way asked, on the phase nearest the feet, then speeds up as travel does; the pose's and the hips' jump decays on a spring (inertialization)" } });
const asked = (control, ask) => { control[0] = ask[0]; control[1] = ask[1]; };

// a critically damped spring, solved exactly for the step (Holden, "Spring-It-On"): continuous point and velocity
const spring = (halflife) => (point, velocity, target, dt) => {
  const y = 2 * Math.LN2 / halflife, e = Math.exp(-y * dt);
  for (let i = 0; i < point.length; i++) {
    const j0 = point[i] - target[i], j1 = velocity[i] + j0 * y;
    point[i] = e * (j0 + j1 * dt) + target[i]; velocity[i] = e * (velocity[i] - j1 * y * dt);
  }
};

// as runners do: speed eases up at most at a runner's rate and down at a braking rate, the
// latent point following on the spring; where the gait there is slower or faster than the paced speed (its atoms
// sparse, or the ask past the data), it plays faster or slower by up to `warp`, stride for stride, so the feet keep
// their place and the body keeps the paced speed
const PACED = {
  halflife: Halflife, rise: z.number().positive().default(4).meta({ description: 'Fastest speeding up, m/s²' }), brake: z.number().positive().default(5).meta({ description: 'Fastest braking, m/s²' }),
  warp: z.number().min(0).max(0.5).default(0.35).meta({ description: 'The most the gait plays faster or slower to keep the paced speed' }),
  curve: Curve, turn: Turn,
  responsiveness: z.number().min(0.25).max(4).default(1).meta({ description: "How quickly starts, stops and turns answer the stick, from heavy (0.6) to arcade (2): speeding up, braking and the heading's turn scale by it, the latent point's half-life by its inverse (1: a runner's own)" }),
  starts: Starts,
};
const paced = ({ halflife: own, rise: up, brake: down, warp, curve, turn, responsiveness: r, starts }) => {
  const [halflife, rise, brake] = [own / r, up * r, down * r];
  return {
    warp, brake, curve, turn, respond: r, starts,
    pace(control, ask, dt) {
      const dx = ask[0] - control[0], dy = ask[1] - control[1], gap = Math.hypot(dx, dy);
      const most = (Math.hypot(...ask) < Math.hypot(control[0], control[1]) ? brake : rise) * dt;
      if (gap <= most) asked(control, ask); else { control[0] += dx * most / gap; control[1] += dy * most / gap; }
    },
    step: spring(halflife),
  };
};
defineMethod('travel', {
  name: 'paced', describe: "The asked speed reached at a runner's rates, speeding up and braking, the point following on a spring",
  settings: z.object(PACED), make: paced,
});

// in water nothing carries a body but its strokes: the pose of each moment pushes the water (water.js) and the body goes as
// that sends it, its limbs feathered to steer. The tempo still answers the speed asked, a quick stroke pushing harder; out
// of the water it travels paced
defineMethod('travel', {
  name: 'swum', describe: "In water, the body moved and turned only by its own strokes on the water; elsewhere as paced",
  settings: z.object({ ...PACED, power: z.number().min(1).max(3).default(1).meta({ description: "How hard the limbs push the water: as if they swept this much faster, as fins do (1: a person's). The model is built for it: what each stroke can do is worked out with it" }) }),
  make: ({ power, ...settings }) => ({ ...paced(settings), swims: true, power }),
});


defineMethod('travel', {
  name: 'spring', describe: 'A critically damped spring straight to the ask: neither the point nor its velocity ever jumps',
  settings: z.object({ halflife: Halflife, curve: Curve, turn: Turn }),
  make: ({ halflife, curve, turn }) => ({ curve, turn, pace: asked, step: spring(halflife) }),
});

defineMethod('travel', {
  name: 'ease', describe: 'An exponential ease: the point never jumps, its velocity does when the asked point does',
  settings: z.object({ halflife: Halflife, curve: Curve, turn: Turn }),
  make: ({ halflife, curve, turn }) => ({
    curve, turn, pace: asked,
    step(point, velocity, target, dt) {
      const k = 1 - 0.5 ** (dt / halflife);
      for (let i = 0; i < point.length; i++) { const next = point[i] + (target[i] - point[i]) * k; velocity[i] = (next - point[i]) / dt; point[i] = next; }
    },
  }),
});
