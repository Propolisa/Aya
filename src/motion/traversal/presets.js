// Presets: Rules and Characters a user starts from, as plain datablock values. Made through commands (presets.commands.js) into
// ordinary datablocks, then edited like any other: nothing here plays on its own.
import { layerOf } from '../stack.js';
import { SCORERS } from '../selection/select.js';
import '../layers.js';

const weighted = (layer, weight) => ({ ...layer, weight });
const blended = (layer, time) => ({ ...layer, blend: { ...layer.blend, time } });
// (the balance walk's clips against plain walks; arms held out to the sides at shoulder height, m in the character's frame)
const BALANCE = { clips: ['generated/balance_walk_beam_s7.bvh', 'generated/balance_tightrope_s7.bvh', 'generated/balance_tightrope_s42.bvh'], neutral: ['100style/Neutral_FW.bvh', 'hold/S0_normal_walk_0.bvh', 'hold/S0_normal_walk_1.bvh'] };
// (the hands out to the sides at about shoulder height, a little ahead, the elbows bent back and down as balancers hold them)
const ARMS_OUT = [0.65, 1.42, 0.1], ELBOWS = [0, -0.4, -1];
// (s the hands take onto a trunk's holds and off them: overhead and back, so slower than a layer's own blend)
const HANDS_BLEND = 0.7;
// (a sprint's lean into turns, which its data never turns: the run's lean, about half the angle balancing the turn, carried on
// past the speeds the run data holds and topped up over what the pose leans)
// (deg the body tilts off a wall run along, its feet on the wall; s the wall run's layers blend in and out over)
const WALL_TILT = 25, WALL_BLEND = 0.1;
// (m a roll's wrists and head joint keep off the ground: about the skull's half depth, so it goes over the shoulder)
const CLEAR = 0.1;
// (the head carried by the hips as if hung from them, a little: it nods with a landing, start or stop, never with a stride)
const BODY_SWAY = { chains: ['head'], halflife: 0.05, limit: 8, inertia: 0.25 };
// (and into the run, as against a strong wind: 6 degrees at 4 m/s, 14 at 6)
const SPRINT_LEAN = { turn: 0.9, most: 25, accel: 0, speeds: [4.5, 5.5], against: 16 };

// each Rule preset: what it does, and the Rule's values (the rest take the Rule's defaults)
export const RULE_PRESETS = {
  vault: { describe: 'Vault over a low, thin obstacle (0.3 to 1.2 m high, up to 0.6 m deep) with level ground beyond, freerunning',
    rule: { action: 'jump', situation: 'obstacle', height: [0.3, 1.2], width: [0.05, 0.6], style: 'freerun' } },
  step: { describe: 'Step up onto a ledge 0.25 to 0.45 m high with room on top (a bench or a rail is no step), walking or freerunning', rule: { action: 'step', situation: 'step', height: [0.25, 0.45], width: [0.6, 100] } },
  'high-step': { describe: 'Step up onto a ledge 0.45 to 0.7 m high with room on top, in stride with no hands, freerunning', rule: { action: 'step', situation: 'step', height: [0.45, 0.7], width: [0.6, 100], style: 'freerun' } },
  mantle: { describe: 'Climb onto a ledge 0.7 to 1.2 m high with room on top (0.2 m or more: a rail is no ledge), freerunning', rule: { action: 'mantle', situation: 'ledge', height: [0.7, 1.2], width: [0.2, 2], style: 'freerun' } },
  climb: { describe: 'Climb up a ledge or a wall\'s top 1.2 to 2.3 m high with room on top (0.2 m or more), freerunning', rule: { action: 'mantle', situation: 'ledge', height: [1.2, 2.3], width: [0.2, 2], style: 'freerun' } },
  'climb-hang': { describe: "Jump to a hang on a ledge or a wall's top 2.2 to 2.9 m high with room on top (0.2 m or more), freerunning: held by the hands until it climbs up", rule: { action: 'hang', situation: 'ledge', height: [2.2, 2.9], width: [0.2, 2], style: 'freerun', hold: true } },
  'climb-up': { describe: 'Climb up from a hang onto the top it holds', rule: { action: 'climb-up', situation: 'hang' } },
  drop: { describe: 'Drop off a ledge 0.45 to 2.2 m down with room below, walking or freerunning', rule: { action: 'down', situation: 'drop', height: [0.45, 2.2], distance: 1.2 } },
  'leap-off': { describe: 'Run off a ledge 2.2 to 8 m down at 2.5 m/s or faster, freerunning: a running leap that falls the rest of the way, where slowing or easing up to the edge drops down with a roll',
    rule: { action: 'jump', situation: 'drop', height: [2.2, 8], distance: 4, speed: [2.5, 100], style: 'freerun' } },
  'land-roll': { describe: 'Come down from a leap or a fall, from 2 to 8 m up, into a forward roll that takes the landing, joined in its own flight where it has as far left to fall; its hands and head on the ground and never in it',
    rule: { action: 'roll', situation: 'landing', height: [2, 8], layers: [layerOf('push-out', { parts: ['RightWrist', 'LeftWrist', 'Head'], margin: CLEAR }, 'Out of the Ground')] } },
  'drop-roll': { describe: 'Drop off a ledge 2.2 to 8 m down with room below, landing in a forward roll that takes the fall, its hands and head on the ground and never in it, walking or freerunning',
    rule: { action: 'roll', situation: 'drop', height: [2.2, 8], distance: 1.2, layers: [layerOf('push-out', { parts: ['RightWrist', 'LeftWrist', 'Head'], margin: CLEAR }, 'Out of the Ground')] } },
  ...Object.fromEntries([['right', 1], ['left', -1]].map(([side, k]) => [`wall-run-${side}`, {
    describe: `Run along a wall on the ${side}, its top 2 m or higher and running on 2.5 m or more, met at 30 degrees or less at 4 m/s or faster, freerunning: the run's own strides planted on the wall on a gravity-true arc, three at most, the body tilted off it; jump lets go`,
    rule: { action: 'none', situation: 'wall', side, height: [2, 100], width: [2.5, 8], distance: 1.2, speed: [4, 100], style: 'freerun', keep: true, button: 'jump', layers: [
      blended(layerOf('transform-bone', { bone: 'hips', rotation: [0, 0, -k * WALL_TILT], space: 'character' }, 'Tilt Off the Wall'), WALL_BLEND),
      blended(layerOf('two-bone-ik', { chain: 'right_leg', space: 'found', pole: [1, 0, 1], soft: 0.05 }, 'Right Foot on the Wall'), WALL_BLEND),
      blended(layerOf('two-bone-ik', { chain: 'left_leg', space: 'found', pole: [-1, 0, 1], soft: 0.05 }, 'Left Foot on the Wall'), WALL_BLEND),
    ] },
  }])),
  'wall-kick': { describe: "Kick off a wall ahead too high for the climb's own moves (up to 3.2 m), run at 3 m/s or faster, up onto its top: those moves lifted by the kick's arc, a foot planted on the wall at take-off, freerunning",
    rule: { action: 'mantle', situation: 'kick', height: [1, 3.2], width: [0.2, 2], speed: [3, 100], style: 'freerun', layers: [layerOf('reach', { part: 'RightAnkle', space: 'found', timing: 'peak', chain: 2 }, 'Foot on the Wall')] } },
  gap: { describe: 'Leap a gap 0.3 to 3 m across to footing on the far side, freerunning', rule: { action: 'jump', situation: 'gap', height: [0.6, 10], width: [0.3, 3], distance: 2.5, style: 'freerun' } },
  jump: { describe: 'Jump on the jump button, in stride: a standing jump standing, a running one running', rule: { action: 'jump', situation: 'stride', input: 'button', button: 'jump' } },
  balance: {
    describe: "Balance along a beam or a wall's top 0.05 to 0.5 m wide with a drop of 0.3 m or more on both sides: drawn onto its line, the balance walk with arms out and narrow steps",
    rule: { action: 'none', situation: 'beam', height: [0.3, 100], width: [0.05, 0.5], layers: [
      layerOf('style', { style: 'balance', play: 'steer' }, 'Balance Walk'),
      weighted(layerOf('two-bone-ik', { chain: 'right_arm', target: ARMS_OUT, pole: ELBOWS }, 'Right Arm Out'), 0.9),
      weighted(layerOf('two-bone-ik', { chain: 'left_arm', target: [-ARMS_OUT[0], ARMS_OUT[1], ARMS_OUT[2]], pole: ELBOWS }, 'Left Arm Out'), 0.9),
      layerOf('stance-width', { scale: 0.3 }, 'Narrow Steps'),
    ] },
    styles: { balance: { from: 'clips', ...BALANCE, amount: 1.5 } },
  },
  'climb-tree': {
    describe: 'Climb a trunk or a pole 0.1 to 0.6 m thick and over 2.2 m tall, pushed toward within 0.6 m, freerunning: hand over hand on holds found on its surface, up and down with the stick, let go on jump',
    rule: { action: 'none', situation: 'trunk', height: [2.2, 100], width: [0.1, 0.6], distance: 0.6, input: 'stick', style: 'freerun', keep: true, button: 'jump', layers: [
      blended(layerOf('chain-ik', { chain: 'right_arm', above: 1, space: 'found' }, 'Right Hand'), HANDS_BLEND),
      blended(layerOf('chain-ik', { chain: 'left_arm', above: 1, space: 'found' }, 'Left Hand'), HANDS_BLEND),
      layerOf('look-at', { target: [0, 2.4, 0.6] }, 'Look Up'),
      layerOf('two-bone-ik', { chain: 'right_leg', space: 'found', pole: [1, 0, 1], soft: 0.05, mix: 'pose' }, 'Right Foot'),
      layerOf('two-bone-ik', { chain: 'left_leg', space: 'found', pole: [-1, 0, 1], soft: 0.05, mix: 'pose' }, 'Left Foot'),
    ] },
  },
};

// each Character preset: what it does, and the Rule presets it follows, first match first; also, optionally, the
// everyday behaviours it follows after them (interact/presets.js), the items those use, its Parkour (traversal/parkour.js),
// its layers and its pipeline's stages (a pipeline of the preset's name, made with it)
const RUNNER = ['vault', 'gap', 'step', 'high-step', 'mantle', 'climb', 'climb-hang', 'climb-up', 'leap-off', 'land-roll', 'drop-roll', 'drop', 'jump', 'balance', 'climb-tree'];
export const CHARACTER_PRESETS = {
  runner: { describe: 'A parkour runner: freerunning, it vaults, leaps gaps, steps up high, mantles, climbs walls (over 2.2 m through a hang) and trunks and drops, leaping off drops over 2.2 m at a run and rolling out of them at a walk; walking, it takes steps and drops only; it balances along beams and jumps on the button', rules: RUNNER },
  walker: { describe: 'A walker: takes steps, high steps and stairs, stops at walls and ledges it cannot step, drops off ledges and jumps on the button; never parkour', rules: ['step', 'drop', 'jump'] },
  default: {
    name: 'Default',
    describe: 'Default, the character a project starts with: the runner\'s traversal and the townsperson\'s sitting, touching, high fives, carrying, sneaking and wading, its feet onto stair treads and the tops it climbs and clear of what stands beside them, its arms out of the walls and ledges it meets',
    rules: RUNNER, parkour: 'rules', everyday: ['sit', 'touch', 'high-five', 'carry', 'sneak', 'wade'], items: ['crate'],
    layers: [layerOf('foot-placement', { floor: 'treads', moves: false, foot: 'kept', tilts: 'tread' }), layerOf('feet-clear', { aside: ['pick', 'carry', 'put'], sunk: 0.06, edge: 0.1 }), layerOf('lean', SPRINT_LEAN, 'Sprint Lean'), layerOf('spring-bones', BODY_SWAY, 'Body Sway'), layerOf('hands', {}), layerOf('teeter', {}), layerOf('brace', {}), layerOf('grip', {}), layerOf('limbs-clear', {})],
    stages: {
      analysis: { method: 'export', settings: { tucked: ['dijon', 'bath'], flat: ['hold'], repeats: 'once', quicken: 1.3, sides: 'even', acted: 0.02, back: 'spread' } },
      moves: { method: 'dct', settings: { clean: 0.03 } },
      transition: { method: 'inertial', settings: { chain: true, layers: true } },
      ground: { method: 'locked', settings: { reach: 1.03, second: 'shown', sole: 'lower', contact: 'near', slow: 2, release: 0.08, released: 'whole', overreach: 0.055, rises: true, heel: 1, rate: 0.25, cycle: 0.25, slope: 0.1, restep: 0.08, resteps: 'spot', clear: 0.05, shown: 'moves', stairs: 'walked', landed: 'follows', soles: 'contacts', touches: 'ground' } },
      balance: { method: 'centre', settings: { corrects: 'beyond' } },
      basis: { method: 'each', settings: {} },
      synthesis: { method: 'smooth', settings: { ease: 0.05, eases: 'all', idle: 'clip' } },
      flight: { method: 'airborne', settings: { absorb: 0.18, lands: 'footfall', bends: 'ballistic' } },
      steer: { method: 'predicted', settings: { turn: 'stepped', spot: 'stepped', cancel: true, tail: true, runout: true, teeter: true, brace: true } },
      covariance: { method: 'field' },
      // (PARC's synthetic motion plays only where no other clip comes close)
      select: { method: 'scored', settings: { scorers: SCORERS.map((s) => (s.kind === 'source' ? { ...s, settings: { costs: { PARC: 0.5 } } } : s)) } },
      warp: { method: 'warped', settings: { over: -1, risen: 0.55, face: 'legs', rise: 'hips', late: 'join', obstacle: 'cleared', runup: 'switched', drift: 'straight', clearance: 0.1, lean: 30, keep: true, shortest: 0.1, strain: 1, leap: 'lip', airtime: 'gravity', falls: 'gravity', landing: 'top', hands: 'top', carry: 'ballistic', pace: [0.6, 2] } },
    },
  },
};
