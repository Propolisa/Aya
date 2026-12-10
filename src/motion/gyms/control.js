// The control gym: how a character answers the stick where the world gets in the way, one action a playtest found poor.
// Run-back: the owner's recording in the park (two platforms across a gap) and the stick turned toward a gap, a vault and
// a ledge too close for a full run-up, which must be taken at once, never circled back from. Walls: walked, run and
// sprinted into square, and at an angle along them. Reverse: the stick reversed on open ground, either way. Ledge turn:
// the stick reversed on a wall top 0.4 m wide. Edges: run along a drop 0.2 to 0.5 m from its edge, the stick straight or
// drifting a little toward it, and once pointing off it.
// Teeter: run at the edge at an angle the stick does not point off it, sprinted at, and let go of short of it. Speed
// kept: walked, run and sprinted eight ways from standing, over open ground and across stairs. Each scenario names the
// control checks (src/checks/control.js) it is judged by.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';
import { RECORDED } from './recorded.js';

const box = (name, x, z, width, depth, height, yaw = 0) => ({ name, x, z, width, depth, height, yaw, tags: [] });
const way = (deg, speed) => [+(Math.sin(deg * Math.PI / 180) * speed).toFixed(3), +(Math.cos(deg * Math.PI / 180) * speed).toFixed(3)];
const FREERUN = { freerun: 1 };

// the park as the owner played it (src/viewport/world.js): the stairs and blocks by the start, the barriers, and the two
// platforms the gap lies between
const PARK = [
  ...Array.from({ length: 5 }, (_, i) => box(`block ${i + 1}`, 6 + i * 1.4, 4, 1.4, 3, [0.618, 1.329, 1.951, 2.333, 2.472][i])),
  ...Array.from({ length: 8 }, (_, i) => box(`stair ${i + 1}`, 2.25, 4.15 + i * 0.3, 1.5, 0.3, 0.15 * (i + 1))), box('stair landing', 2.25, 7.15, 1.5, 1.5, 1.2),
  box('barrier low', -6, 5, 1.4, 0.4, 0.456), box('barrier high', -6, 9, 1.4, 0.4, 0.886),
  box('platform east', -0.129, 12.249, 4.86, 5.902, 0.734), box('platform west', -5.427, 12.558, 4.037, 3.276, 0.706),
];

// the stick turned 70 degrees toward a gap, an obstacle or a ledge a metre beside the line run along it
const CLOSE = { speed: 6, turn: 1 };
const close = (kind, x, y) => ({
  id: `close-${kind}`, name: `the stick turned to a ${kind} a metre beside the run`, start: [x, y, 0], heading: 0, action: 'run-back',
  legs: [[CLOSE.turn, way(0, CLOSE.speed), FREERUN], [2.5, way(-70, CLOSE.speed), FREERUN], [1, [0, 0], FREERUN]],
  checks: [{ id: 'against' }, { id: 'commit', settings: { from: CLOSE.turn } }],
});
const CLOSE_LEVEL = [box('gap near', 28, 6, 4, 16, 0.75), box('gap far', 23.1, 6, 4, 16, 0.75), box('vault', 41.8, 6, 0.4, 16, 0.9), box('ledge', 52, 6, 4, 16, 1)];

// walls 3 m high, one square to the world and one turned
const WALL = { x: 80, z: 10, turned: 0.5 };
const wallRun = (id, name, x, deg, speed, style, seconds, heading = 0) => ({
  id, name, start: [x, 0, 2], heading, action: 'walls', legs: [[seconds, way(deg, speed), style], [1, [0, 0], style]], checks: [{ id: 'jolt' }, { id: 'against' }],
});

// a wall top 0.4 m wide and 1 m high, the stick reversed on it
const TOP = { x: 130, height: 1, width: 0.4, depth: 40 };
const turnOnTop = (id, speed, before = 2, style = {}) => ({
  id: `top-${id}`, name: `reversed on a 0.4 m wall top at ${speed} m/s${style.freerun ? ', freerunning' : ''}`, start: [TOP.x, TOP.height, 8], heading: 0, action: 'ledge turn',
  legs: [...(speed ? [[before, way(0, speed), style]] : [[before, [0, 0], style]]), [3, way(180, Math.max(speed, 1.2)), style], [1, [0, 0], style]],
  checks: [{ id: 'turned', settings: { from: before } }, { id: 'falls' }],
});

// open ground, the stick run along north then reversed 160 degrees to either side: the body turns the way asked, the
// stick winning, never circling back against it
const REVERSE = { x: 180, z: -40, before: 2 };
const reverse = (side, speed, style = {}) => ({
  id: `reverse-${side > 0 ? 'right' : 'left'}-${speed}`, name: `the stick reversed to the ${side > 0 ? 'right' : 'left'} at ${speed} m/s${style.freerun ? ', freerunning' : ''}`,
  start: [REVERSE.x, 0, REVERSE.z], heading: 0, action: 'reverse', legs: [[REVERSE.before, way(0, speed), style], [2.5, way(side * 160, speed), style], [1, [0, 0], style]],
  checks: [{ id: 'turned', settings: { from: REVERSE.before } }, { id: 'against' }],
});

// a platform 1 m high, run along its east edge
const EDGE = { x: 150, width: 6, depth: 30, height: 1 };
const alongEdge = (offset, speed, deg = 0, style = {}, want = {}) => ({
  id: `edge-${offset}-${speed}${deg ? `-${deg}` : ''}`, name: `along an edge ${offset} m in at ${speed} m/s${deg ? `, the stick ${deg} degrees off it` : ''}`,
  start: [EDGE.x + EDGE.width / 2 - offset, EDGE.height, 1], heading: 0, action: 'edges',
  legs: [[18 / speed + 1, way(deg, speed), style], [1, [0, 0], style]], checks: [{ id: 'falls' }, { id: 'against' }], want,
});

// run at the platform's east edge from `x`, the stick `deg` degrees off north (east is 90: off the edge), let go after
// `seconds`
const atEdge = (id, name, x, deg, speed, seconds, style = {}) => ({
  id: `teeter-${id}`, name, start: [x, EDGE.height, 2], heading: deg * Math.PI / 180, action: 'teeter',
  legs: [[seconds, way(deg, speed), style], [1.5, [0, 0], style]], checks: [{ id: 'falls' }, { id: 'against' }],
});

// speed kept: the stick held one of eight ways at a walk, a run and a sprint from standing facing north (as a fresh
// load stands), across open ground and across a mound of stairs like the town's (0.15 m risers, 0.25 m treads, 0.9 m
// up), through its middle half way through the time it is read over
const KEPT = { open: [220, 0], stairs: [300, 0], speeds: [1.2, 3.5, 6], ways: [0, 45, 90, 135, 180, 225, 270, 315], from: 2, seconds: 5, steps: 6, rise: 0.15, tread: 0.25, top: 2 };
const MOUND = Array.from({ length: KEPT.steps }, (_, k) => { const side = 2 * (KEPT.top + (KEPT.steps - 1 - k) * KEPT.tread); return box(`stairs ${k + 1}`, ...KEPT.stairs, side, side, +((k + 1) * KEPT.rise).toFixed(2)); });
const keptSpeed = (ground, [x, z], deg, speed) => {
  const back = way(deg, -speed * (KEPT.from + (KEPT.seconds - KEPT.from) / 2)), from = { from: KEPT.from };
  return {
    id: `kept-${ground}-${speed}-${deg}`, name: `the stick held ${deg} degrees at ${speed} m/s over ${ground === 'open' ? 'open ground' : 'stairs'}, from standing facing north`,
    start: [+(x + back[0]).toFixed(3), 0, +(z + back[1]).toFixed(3)], heading: 0, action: 'speed kept', legs: [[KEPT.seconds, way(deg, speed)], [1, [0, 0]]],
    checks: [{ id: 'asked-speed', settings: from }, { id: 'cadence', settings: from }],
  };
};

const owner = RECORDED['rec-20261124-020301'];
// a tape's legs and taps from `t` s on
const legsFrom = (legs, t) => { let at = 0; return legs.flatMap(([s, ...rest]) => { const from = at; at += s; return at <= t ? [] : [[+(at - Math.max(from, t)).toFixed(3), ...rest]]; }); };
const tapsFrom = (taps, t, lead) => taps.filter(([at]) => at >= t).map(([at, a]) => [+(at - t + lead).toFixed(3), a]);
// (the owner's tape from where its stick turns to the gap, the body brought up to speed on the platform before it)
const TURNS = 2.2, LEAD = 1, ASKS = 2.41;
defineGenerator({
  name: 'control', describe: 'The stick against walls, edges, narrow tops and moves too close for a run-up: the control test',
  settings: z.object({}),
  make: () => ({
    level: {
      start: [0, 0, 0],
      boxes: [
        ...PARK, ...CLOSE_LEVEL,
        box('wall', WALL.x, WALL.z, 16, 0.5, 3), box('wall turned', WALL.x + 20, WALL.z, 16, 0.5, 3, WALL.turned),
        box('wall top', TOP.x, 12, TOP.width, TOP.depth, TOP.height), box('edge platform', EDGE.x, 12, EDGE.width, EDGE.depth, EDGE.height),
        ...MOUND,
      ],
    },
    scenarios: [
      { id: 'owner-tape', name: "the owner's recording, from its start", start: owner.start, heading: owner.heading, legs: owner.legs, taps: owner.taps, action: 'run-back', checks: [{ id: 'against' }, { id: 'commit', settings: { from: ASKS } }] },
      { id: 'owner-gap', name: "the owner's recording from the platform, the stick turned to the gap", start: [-1.6, 0.734, 9.6], heading: 0, legs: [[LEAD, [0, 6], FREERUN], ...legsFrom(owner.legs, TURNS)], taps: tapsFrom(owner.taps, TURNS, LEAD), action: 'run-back', checks: [{ id: 'against' }, { id: 'commit', settings: { from: +(LEAD + ASKS - TURNS).toFixed(2) } }] },
      close('gap', 27, 0.75), close('vault', 43, 0), close('ledge', 55, 0),
      wallRun('wall-walk', 'walked into a wall', WALL.x - 4, 0, 1.4, {}, 7), wallRun('wall-run', 'run into a wall', WALL.x - 2, 0, 3.5, {}, 4),
      wallRun('wall-sprint', 'sprinted into a wall', WALL.x, 0, 6, FREERUN, 3), wallRun('wall-slide', 'run at a wall 45 degrees off', WALL.x - 6, 45, 3.5, {}, 4),
      wallRun('wall-slide-walk', 'walked at a wall 30 degrees off', WALL.x - 6, 30, 1.4, {}, 9), wallRun('wall-turned', 'run square at a turned wall', WALL.x + 20, 0, 3.5, {}, 4),
      ...[1, -1].flatMap((side) => [reverse(side, 1.4), reverse(side, 3.5), reverse(side, 6, FREERUN)]),
      turnOnTop('stand', 0, 1), turnOnTop('walk', 1.2), turnOnTop('jog', 2), turnOnTop('run', 3), turnOnTop('freerun', 3.5, 2, FREERUN), turnOnTop('sprint', 6, 1.5, FREERUN),
      ...[0.2, 0.35, 0.5].flatMap((o) => [alongEdge(o, 1.4), alongEdge(o, 3.5), alongEdge(o, 6, 0, FREERUN)]),
      ...[0.2, 0.35, 0.5].flatMap((o) => [alongEdge(o, 1.4, 8), alongEdge(o, 3.5, 8), alongEdge(o, 6, 8, FREERUN)]), alongEdge(0.5, 1.4, 60, {}, { base: [-0.1, 0.1] }),
      atEdge('run', 'run at an edge 50 degrees off it', 150, 40, 3.5, 2.5), atEdge('sprint', 'sprinted at an edge 50 degrees off it', 148, 40, 6, 2.6, FREERUN),
      atEdge('stop', 'run straight at an edge and let go short of it', 148.5, 90, 3.5, 0.9),
      ...['open', 'stairs'].flatMap((ground) => KEPT.speeds.flatMap((speed) => KEPT.ways.map((deg) => keptSpeed(ground, KEPT[ground], deg, speed)))),
    ],
  }),
});
