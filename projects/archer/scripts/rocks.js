// Stones: a few lie about near where she starts (laid as Thrown's, which keeps them as rolling bodies and items a pick
// finds). One picked up is taken into her string hand and held there, the fingers round it (Hold Stone). Holding it, she
// throws as she shoots: aim winds up the throw (Wind, the Throw Clip), with the arc it would fly and a reticle where it
// lands, and fire once wound throws it, leaving the hand as the Clip lets it go, to bounce, roll and lie where it stops,
// to be picked up once more. Let go of aim, she lowers it unthrown. Held, it is carried up by her shoulder, the throw's
// start, ready. Where she cannot aim (seated, the aim behind her), she will not wind up; once winding, it can be thrown.
// Thrown with aim still held, the bow stays down until aim is pressed afresh.
import { sight } from './sight.js';

// (CARRY: how far into the throw a held stone rests, up by the shoulder; WOUND: wound far enough to throw)
const CARRY = 0.12, LET_GO = 0.1, WOUND = 0.95, COUNT = 5, SIZE = [0.11, 0.09, 0.1], COLOUR = '#8a8580', EASE = 0.15, SHOWN = 0.15;
// (where the held stone's centre is in the right wrist's frame: along the hand into the palm, below it by its radius)
const PALM = [-0.065, -0.07, 0];

// the stones about her start: in an arc to her left, 2 to 4 m away, each on the ground
function layOut(ctx) {
  const { at, heading } = ctx.character;
  return Array.from({ length: COUNT }, (_, i) => {
    const angle = heading - 0.6 - i * 0.35, far = 2 + (i % 3);
    const x = at[0] + Math.sin(angle) * far, z = at[2] + Math.cos(angle) * far;
    return [x, (ctx.world?.ground(x, z) ?? at[1]) + SIZE[0] / 2, z];
  });
}

export function step(ctx, { pull, fire, reaches, wound, thrown, arc, hit, at, normal }, state) {
  state.lying ??= layOut(ctx);
  const held = ctx.held;
  if (held?.item === 'rock' && !state.holding && ctx.take(held.name)) state.holding = true;
  if (thrown && state.holding) Object.assign(state, { holding: false, lowered: true });
  if (pull <= LET_GO) state.lowered = false;
  // (the fingers close round it and open again over EASE s)
  state.grip += Math.max(-ctx.time.dt / EASE, Math.min(ctx.time.dt / EASE, (state.holding ? 1 : 0) - state.grip));
  const winds = state.holding && (reaches || wound > 0), ready = winds && wound >= WOUND, props = [];
  if (state.holding) {
    props.push({ asset: 'sphere', bone: 'RightWrist', at: PALM, scale: SIZE, colour: COLOUR }, ...sight({ arc, hit, at, normal }, Math.min(1, pull / SHOWN), ctx.view));
    if (ready) ctx.prompt('fire', 'Throw'); else if (!winds) ctx.prompt('fire', 'Out of reach');
  }
  const stone = { kind: 'ball', bone: 'RightWrist', centre: PALM, radius: SIZE[0] / 2 };
  return { down: state.holding || state.lowered, wind: winds ? pull : 0, fire: ready && fire ? 1 : null, throw: state.holding ? Math.max(CARRY, wound) : wound, holds: state.holding, holding: state.grip, stone, lying: state.lying, props };
}
