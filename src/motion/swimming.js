// Swimming: what a body in water adds to playing recorded tracks (tracks.js) and to what may be asked of a body (asks.js).
// Nothing moves or turns a swimmer but its strokes on the water (water.js), so no average says what a cycle will do there: the
// same stroke sends a body gliding, turning or upside down different ways. A cycle is judged by what it can do in water
// (reachOf, kept with the model), the turn left to make once it has played and how near its own attitude it would be swum, and
// tried by swimming it on from the body as it is, its momentum and all.
import { z } from 'zod';
import { askAt, defineTerm, nowAsked, offAsk, terms, TIPS, wrap } from './asks.js';
import { afloat, copied, stopped, swim, swimmerOf } from './water.js';
import { ROOT, rotationOf } from './body.js';
import { qconj, qexp, qlog, qmul, qrot } from '../corpus/analysis.js';

const TAU = 2 * Math.PI, HIPS = rotationOf(0), UP = [0, 1, 0], BACK = [0, 0, -1];
// (m of water at least left over a swimmer's hips, under them and beside them at a wall, and how deep water is read; how far
// off its front one asked no roll may lie, and off a roll asked, rad; how far a held roll may run ahead of the body, rad, and s
// one let go takes to right itself in full; the most the way asked is taken to go on bending, rad/s, and s it takes to believe
// a bend; s one let go drifts before it settles, upright and facing the way the camera looks, and s it
// eases into that; the swing its strokes rest at, how far off, rad, it stirs itself and how far with all it has, and s it calms in)
const SWIM = { surface: 0.5, floor: 0.6, wall: 0.4, deepest: 100, free: 0.25, rolled: 0.2, lead: 1.2, rights: 1, bend: 2.5, bending: 0.15, idle: 0.4, settle: 1.5, rest: 0.3, stirs: [0.12, 0.8], calms: 0.5 };
// (s ahead a stroke's own turn counts toward the turn asked; the widths a fit falls off over: the turn left, how far it is swum
// off the attitude it was recorded in, past the first of the two, rad, how far off its head it goes, past the first, in a
// sprint, and the turn it makes unasked, as a share of what the liveliest strokes make; how hard a stroke an idle
// body may play works, as a share of the usual, and how far its middle pose is off one at rest; the most of its turn upright it takes on at a time, so it comes round slowly,
// how near will do, and how far a held roll turns one, rad)
const FIT = { ahead: 0.7, left: 0.9, tilt: [0.5, 0.8], headed: [0.6, 0.5], calm: 0.33, works: 0.6, posed: 0.25, slowly: 0.5, upright: 0.1, rolls: 0.3 };
// (a trial, in steps of `step` s: what costs beside going along the way asked: going off it, the turn left and the body
// off the attitude the stroke was recorded in, all the more the later, and at the end the head off the way (all of it at a run), turning unasked, and the limbs'
// leap into it)
const TRIAL = { step: 1 / 30, astray: 0.6, turn: 1, headed: 0.6, tilt: 0.4, unasked: 0.15, leap: 0.15 };
// (s and rad of turn over which what it has strayed off the way asked is let go of, and how far ahead on that line it aims, m)
const COURSE = { holds: 6, turns: 0.5, ahead: 3 };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, past = (d, slack) => Math.sign(d) * Math.max(0, Math.abs(d) - slack), eased = (t) => t * t * (3 - 2 * t), clamp01 = (v) => Math.max(0, Math.min(1, v));
const mixed = (a, b, f) => a.map((v, k) => v + (b[k] - v) * f);

// (how a body lies at rest in water, by its telling joints in its hips' frame, m: the arms low before it, elbows and knees a
// little bent, the neutral posture weightless bodies take)
const side = (x) => ({ Elbow: [0.33 * x, 0.26, 0.14], Wrist: [0.3 * x, 0.29, 0.38], Knee: [0.13 * x, -0.41, 0.15], Ankle: [0.13 * x, -0.81, 0] });
const REST = Object.fromEntries([['Left', 1], ['Right', -1]].flatMap(([name, x]) => Object.entries(side(x)).map(([joint, at]) => [name + joint, at])));
// (up as it can be about a way, not along it) and how far round that way a back lies from it, to the right above 0
const over = (way) => UP.map((v, k) => v - way[k] * way[1]);
function rollOf(way, back) {
  const b = back.map((v, k) => v - way[k] * dot(back, way)), u = over(way); return Math.hypot(...b) > 0.1 && Math.hypot(...u) > 0.1 ? Math.atan2(dot(cross(u, b), way), dot(u, b)) : 0;
}
defineTerm({
  id: 'roll', describe: 'How far the back is turned about the way the body goes, rad: 0 up, PI down', schema: z.number(), width: 3, fastest: 2.4,
  between: (a, b, f) => a + wrap(b - a) * f, on: (v, rate, t) => v + rate * t, mirror: (v, { turn }) => turn(v), tells: (v, body, { way }) => (way ? body.own(qrot(qexp(way.map((c) => c * v)), unit(over(way)))) : [0, 0, 0]),
});

// (the shortest turn, a rotation vector, from one way to another; from a way to its opposite, about the vertical)
function shortest(from, to) {
  const axis = cross(from, to), l = Math.hypot(...axis), angle = Math.atan2(l, dot(from, to));
  return l > 1e-6 ? axis.map((v) => v / l * angle) : dot(from, to) > 0 ? [0, 0, 0] : [0, angle, 0];
}
// the turn that brings an idle body upright, its front the way the camera looks across (`view`), whole, and as much of it as
// one takes on at a time
function fullRest(view, head, back) {
  const up = qexp(shortest(head, UP)), front = qrot(up, back), yaw = Math.atan2(-view[0], -view[2]) - Math.atan2(front[0], front[2]);
  return qlog(qmul(qexp([0, wrap(yaw), 0]), up));
}
function toRest(view, head, back) {
  const turn = fullRest(view, head, back), l = Math.hypot(...turn);
  return l > 1e-6 ? turn.map((v) => v / l * Math.min(FIT.slowly, past(l, FIT.upright))) : turn;
}
// the turn, a rotation vector in the world, still to make for a stroke now carrying the body `way`, its head `head`, its back
// `back` and what was up as it was recorded `up`, to go the way asked with its back within `free` of the roll asked, or asked
// none back up, as far as it has let go of the last (ask.rights, 0 to 1); asked no way, to roll as held, or slowly to rest,
// as far as it has settled to it (ask.settled). And how far it would then lie from as it was recorded
// (`tilt`)
function turnTo({ way, head, back, up }, ask) {
  const idly = () => (ask.rates.roll ? ask.view.map((v) => v * FIT.rolls * ask.rates.roll) : toRest(ask.view, head, back).map((v) => v * ask.settled));
  let turn = qexp(ask.way ? shortest(way, ask.way) : ask.view ? idly() : [0, 0, 0]);
  if (ask.way) {
    const u = over(ask.way), level = Math.hypot(...u), b = qrot(turn, back), across = b.map((v, k) => v - ask.way[k] * dot(b, ask.way)), shows = Math.hypot(...across);
    if (level > 0.1 && shows > 0.1) {
      const to = qrot(qexp(ask.way.map((v) => v * (ask.roll ?? 0))), u), angle = Math.atan2(dot(cross(across, to), ask.way), dot(across, to));
      turn = qmul(qexp(ask.way.map((v) => v * past(angle, ask.free) * (ask.roll === null ? ask.rights : 1) * Math.min(1, level * shows * 2))), turn);
    }
  }
  return { turn: qlog(turn), tilt: Math.acos(Math.max(-1, Math.min(1, qrot(turn, up)[1]))) };
}
// (a stroke's way, head, back and up, with the hips lying as `q`)
const lain = (q, { way, head, back, up }) => ({ way: qrot(q, way), head: qrot(q, head), back: qrot(q, back), up: qrot(q, up) });

// Water as tracks are played in it (tracks.js): what of a pose is its own there, how fast each track goes, how it fits an ask
// beyond its pace, and what comes of one tried from the body as it is. `body`: the swimmer (water.js), its limbs at `power`
const mediumOf = (body, power) => ({ model, cycles, period, mean, hipsAt, poseOf, workOf, turnOf, tips, spins, lively, rateOf, shares, fadeOf, top }) => {
  const { reach } = model.cycles, C = model.channels, works = new Map(cycles.map((j) => [j, workOf(j)])), usual = [...works.values()].sort((a, b) => a - b)[cycles.length >> 1] || 1;
  const placed = (at) => (name) => at.slice(3 * TIPS.indexOf(name), 3 * TIPS.indexOf(name) + 3), restless = new Map(cycles.map((j) => [j, terms.get('pose').off(REST, { joint: placed(tips(j, 0, 0)) })]));
  const lying = (j) => turnOf([mean(j, HIPS), mean(j, HIPS + 1), mean(j, HIPS + 2)]);
  // (each in its hips' own mean frame: the way it carries the body, its speed, its back, what was up, the turn it was recorded
  // making and how far from head first it goes)
  const does = new Map(cycles.map((j) => { const [x, y, z0, speed] = reach[j], lies = lying(j), to = qconj(lies), way = qrot(to, [x, y, z0]); return [j, { speed, lies, way, head: UP, back: BACK, up: qrot(to, UP), turn: qrot(to, [0, mean(j, ROOT.turn), 0]), off: Math.max(0, Math.acos(Math.max(-1, Math.min(1, way[1]))) - FIT.headed[0]) }]; }));
  // (a stroke at less than its full swing turns the body by the square of it, as water pushes back)
  // (the playing tracks' turn of the body over `by` rad of each one's own loop and dt s, rad/s in the hips' frame)
  const turnOver = (j, at, by, dt, swing) => qlog(qmul(qconj(hipsAt(j, at - by, swing)), qmul(qexp([0, swing ** 2 * mean(j, ROOT.turn) * by / TAU * period(j), 0]), hipsAt(j, at, swing)))).map((v) => v / dt);
  const xs = [new Float64Array(C), new Float64Array(C)];
  return {
    own: [ROOT.height, HIPS, HIPS + 1, HIPS + 2], simulates: true, speedOf: (j) => does.get(j).speed,
    // (the body lying as ask.q: the turn left once it has played, how far off its own attitude it is swum, what turn it makes
    // unasked, how far from head first it goes, the more so the faster it is asked, and, asked no way, how hard it works and how
    // far it is from a pose at rest)
    fit(j, ask) {
      const u = does.get(j), { turn, tilt } = turnTo(lain(ask.q, u), ask), own = qrot(ask.q, u.turn);
      const left = Math.hypot(...turn.map((v, k) => v - own[k] * FIT.ahead)), unasked = Math.max(0, spins.get(j).mean - Math.hypot(...turn) / FIT.ahead);
      return (left / FIT.left) ** 2 + (Math.max(0, tilt - FIT.tilt[0]) / FIT.tilt[1]) ** 2 + (unasked / (FIT.calm * lively)) ** 2 + (u.off * Math.min(1, ask.speed / top) / FIT.headed[1]) ** 2 + (ask.way ? 0 : (works.get(j) / (FIT.works * usual)) ** 2 + (restless.get(j) / FIT.posed) ** 2);
    },
    // (track j entered at `lead`, swum on for `ahead` s through its warp: how well the body goes as asked)
    trial(k, { j, lead, leap }, ask, ahead) {
      const { phase, state } = ask, at = copied(state), dt = TRIAL.step, steps = Math.round(ahead / dt), planned = !!ask.wants?.length, swing = ask.swing ?? 1;
      const by = [k.at, j].map((i) => TAU * dt * rateOf(i, ask) / period(i)), u = does.get(j), length = Math.max(0.4, Math.min(ask.speed, 1.3 * top)), wide = fadeOf(ask) * period(j) / rateOf(j, ask); let score = 0, left = 0, tilted = 0, headed = 0, off = 0;
      // (its pose a step ago, so the limbs' sweep is a step's)
      poseOf(k.at, phase + k.lead - by[0], swing, xs[0]); at.pose = body.pose(xs[0]);
      for (let i = 0; i < steps; i++) {
        const t = (i + 1) * dt, later = (2 * (i + 1)) / (steps * (steps + 1)), then = askAt(ask, t), w = eased(Math.min(1, t / wide)), a = phase + k.lead + by[0] * i, b = phase + lead + by[1] * i; poseOf(j, b, swing, xs[1]);
        if (w < 1) { poseOf(k.at, a, swing, xs[0]); for (let c = 0; c < C; c++) xs[1][c] = xs[0][c] + (xs[1][c] - xs[0][c]) * w; }
        const own = turnOver(j, b, by[1], dt, swing), was = w < 1 ? turnOver(k.at, a, by[0], dt, swing) : own, lies = lain(qmul(at.q, qmul(qconj(hipsAt(j, b, swing)), u.lies)), u), { turn, tilt } = turnTo(lies, then);
        left += later * Math.hypot(...turn); tilted += later * tilt; headed = ask.way ? Math.acos(Math.max(-1, Math.min(1, dot(lies.head, then.way)))) * Math.min(1, ask.speed / top) : 0;
        if (at.near && then.way) pushOff(at, turn, then.way, dt);
        swim(body, at, body.pose(xs[1]), mixed(was, own, w), { velocity: (then.way ?? [0, 0, 0]).map((v) => v * then.speed), toward: turn }, dt, power);
        const v = at.velocity, along = then.way ? dot(v, then.way) : 0, astray = Math.hypot(...v.map((c, e) => c - along * (then.way?.[e] ?? 0)));
        score += later * (Math.min(along, then.speed) - TRIAL.astray * astray) / length;
        if (planned) { const places = w < 1 ? mixed(tips(k.at, a), tips(j, b), w) : tips(j, b), into = qconj(at.q); off += offAsk(ask, t, dt, { own: (c) => qrot(into, c), joint: placed(places) }); }
      }
      return score - off - TRIAL.turn * left / Math.PI - TRIAL.headed * headed / Math.PI - TRIAL.tilt * Math.max(0, tilted - FIT.tilt[0]) - TRIAL.unasked * Math.max(0, spins.get(j).mean - left / FIT.ahead) / lively - TRIAL.leap * Math.min(leap, 4);
    },
    // for the ranking (rank.js): what a track does, told in the hips' frame at `phase` of its loop, and what of an ask is water's
    told: (j, phase) => { const u = does.get(j), own = qmul(qconj(hipsAt(j, phase)), u.lies); return [...qrot(own, u.way), ...qrot(own, u.up), ...qrot(own, u.turn), u.speed, spins.get(j).mean, mean(j, ROOT.turn), u.off]; },
    asked: (ask, own) => (ask.way || !ask.view ? [0, 0, 0] : own(ask.view.map((c) => c * (ask.rates.roll || ask.settled)))),
    // at the gait's `phase`: how the playing tracks turn the body themselves over a step of `loops` (rad/s in the hips' frame; a
    // warp between them turns nothing, only the limbs go over), and where they carry the body lying as `q`
    turning: (k, phase, loops, log, dt, swing = 1) => shares(k).reduce((sum, [j, lead, w]) => turnOver(j, phase + lead, TAU * loops * Math.exp(log) / period(j), dt, swing).map((v, e) => sum[e] + w * v), [0, 0, 0]),
    carries(k, phase, q, swing = 1) {
      const [a, b] = shares(k).map(([j, lead, w]) => { const lies = qmul(q, qmul(qconj(hipsAt(j, phase + lead, swing)), lying(j))); return { w, lies, ...lain(lies, does.get(j)) }; });
      return b ? { way: unit(mixed(a.way, b.way, b.w)), head: unit(mixed(a.head, b.head, b.w)), back: unit(mixed(a.back, b.back, b.w)), up: unit(mixed(a.up, b.up, b.w)), lies: a.w > b.w ? a.lies : b.lies } : a;
    },
  };
};

// (a body that goes in on its feet pushes off the ground while its hips are within `reach` m of it: `drive` N s along the way asked and
// `turns` N m s toward lying along it, over `time` s, as a leg's push rises and falls; sinking to it within `waits` s)
const PUSH = { reach: 1.4, waits: 1.5, time: 0.6, drive: 150, turns: 110 };
function pushOff(state, turn, way, dt) {
  const k = Math.PI / 2 / PUSH.time * Math.sin(Math.PI * Math.min(1, state.pushes / PUSH.time)) * dt, l = Math.hypot(...turn), by = k * PUSH.turns * Math.min(1, l) / (l || 1); state.pushes += dt;
  state.momentum = state.momentum.map((v, e) => v + k * PUSH.drive * way[e]); state.spin = state.spin.map((v, e) => v + by * turn[e]); if (state.pushes >= PUSH.time) { state.waits = null; state.near = false; }
}
// (a frame's water in steps of FINE s at most, the limbs swept evenly through them, so a swimmer steers alike at any frame rate)
const FINE = 1 / 120;
function finely(body, state, pose, turn, asked, dt, power) {
  const n = Math.max(1, Math.ceil(dt / FINE - 1e-6)), was = state.pose, began = state.q, gone = [0, 0, 0]; if (n === 1 || !was) return swim(body, state, pose, turn, asked, dt, power);
  for (let i = 1; i <= n; i++) {
    const made = qlog(qmul(state.q, qconj(began))), toward = [asked.toward[0] - made[0], asked.toward[1] - made[1], asked.toward[2] - made[2]];
    const by = swim(body, state, i === n ? pose : body.between(was, pose, i / n), turn, { velocity: asked.velocity, toward }, dt / n, power);
    gone[0] += by[0]; gone[1] += by[1]; gone[2] += by[2];
  }
  state.velocity = [gone[0] / dt, gone[1] / dt, gone[2] / dt]; return gone;
}
// A model's swimmer, its limbs pushing at `power`: the medium its tracks are played in, and its part of a character's step
export function swimmingOf(model, power, kg) {
  const body = swimmerOf(model.skeleton, kg), meanQ = model.skeleton.meanQ[0], laid = new Float64Array(model.channels), stood = (heading, bank) => qmul(qexp([0, heading, 0]), qexp([0, 0, -bank])), hipsOf = (x) => qmul(meanQ, qexp([x[HIPS], x[HIPS + 1], x[HIPS + 2]]));
  // (the way a player looks as they are taken to mean it, their hips `under` m under: within `near` m of the surface, less and less to `far`,
  // a look less than `down` rad down is one along it, held to it by aiming up again as far as a stroke has carried them under)
  const SKIMS = { near: 1, far: 1.8, down: 0.42, rests: 0.55, up: 0.5 };
  function meant(look, under) {
    const l = Math.hypot(...look), flat = Math.hypot(look[0], look[2]) || 1, pitch = Math.asin(-look[1] / l), kept = 1 - eased(clamp01((under - SKIMS.near) / (SKIMS.far - SKIMS.near))), free = SKIMS.down * kept; if (pitch <= 0 || !kept) return look.map((v) => v / l);
    const down = pitch < free ? -kept * SKIMS.up * clamp01(under - SKIMS.rests) * (1 - (pitch / free) ** 2) : (pitch - free) * (Math.PI / 2) / (Math.PI / 2 - free); return [look[0] / flat * Math.cos(down), -Math.sin(down), look[2] / flat * Math.cos(down)];
  }
  const NOTHING = { speed: 0, way: null, roll: null, free: SWIM.free, rights: 1, view: null, settled: 0, swing: 1, tempo: 1, rates: {} };
  return {
    medium: mediumOf(body, power),
    // what an Intent asks of a swimmer, { ask, velocity } (velocity: as a body on land would be asked it): the stick across and a
    // rise as one way and speed. Asked no rise, the stick steers in the camera's frame as underwater games steer: pushed ahead it
    // goes the way the camera looks, up or down too, and jump or up held rises, sneak or down sinks, at `run` m/s. `now`: what it keeps
    // from step to step; `q`: how the body lies, null before it swims, `off` how far it still has to turn, rad, `moving` its velocity, m/s, and `under` how far its hips are under the surface, m
    asked(now, intent, dt, { heading, q, off = 0, moving = null, under = Infinity, run }) {
      let [vx, vz] = intent.velocity ?? [0, 0], vy = intent.rise ?? 0; const looks = intent.rise == null && (intent.camera?.look ?? intent.camera?.dir), look = looks && meant(looks, under);
      if (look) {
        const l = Math.hypot(...look), flat = Math.hypot(look[0], look[2]) || 1, ahead = [look[0] / flat, look[2] / flat], push = vx * ahead[0] + vz * ahead[1], right = vx * ahead[1] - vz * ahead[0];
        const held = (...names) => +names.some((n) => intent.actions?.[n]), lift = (held('jump', 'up') - held('sneak', 'down')) * run;
        [vx, vy, vz] = [push * look[0] / l + right * ahead[1], push * look[1] / l + lift, push * look[2] / l - right * ahead[0]];
      }
      const across = Math.hypot(vx, vz), speed = Math.hypot(across, vy), toward = across > 1e-3 ? Math.atan2(vx, vz) : heading, way = speed > 0.1 ? [vx / speed, vy / speed, vz / speed] : null;
      const held = (intent.rates?.roll ?? 0) * terms.get('roll').fastest, { given, wants } = nowAsked(intent.wants), seen = unit(intent.camera?.dir ?? [Math.sin(heading), 0, Math.cos(heading)]);
      now.idled = speed > 0.1 || held ? 0 : (now.idled ?? 0) + dt;
      // (how the way has been bending, and the roll held on from as the body lies)
      const veer = way && now.way ? cross(now.way, way).map((v) => v / Math.max(dt, 1e-4)) : [0, 0, 0], sharp = Math.max(1, Math.hypot(...veer) / SWIM.bend);
      now.bend = (now.bend ?? [0, 0, 0]).map((v, k) => v + (veer[k] / sharp - v) * (1 - Math.exp(-dt / SWIM.bending))); now.way = way;
      // (the line asked held as underwater vehicles hold a course: what its strokes carried it off the line is aimed back, let go of over time and as the way turns)
      const kept = Math.exp(-dt / COURSE.holds - Math.hypot(...veer) * dt / COURSE.turns), astray = way && moving ? (now.astray ?? [0, 0, 0]).map((v, k) => v * kept + moving[k] * dt) : [0, 0, 0], ahead = way ? dot(astray, way) : 0;
      now.astray = way ? astray.map((v, k) => v - ahead * way[k]) : astray; const aimed = way && unit(way.map((v, k) => v * COURSE.ahead - now.astray[k]));
      if (held && way && q) { const lies = rollOf(way, qrot(q, BACK)); now.roll = lies + Math.max(-SWIM.lead, Math.min(SWIM.lead, wrap((now.roll ?? lies) - lies) + held * dt)); now.righted = 0; } else { now.roll = null; now.righted = Math.min(1, (now.righted ?? 1) + dt / SWIM.rights); }
      const roll = now.roll ?? given.roll ?? null, settled = eased(clamp01((now.idled - SWIM.idle) / SWIM.settle));
      // (at rest its strokes shrink and slow, but as far as it has yet to turn itself)
      const stirred = clamp01((off - SWIM.stirs[0]) / (SWIM.stirs[1] - SWIM.stirs[0])), swing = 1 - settled * (1 - SWIM.rest) * (1 - stirred); now.swing = (now.swing ?? 1) + (swing - (now.swing ?? 1)) * (1 - Math.exp(-dt / SWIM.calms));
      const ask = { ...given, speed: speed > 0.1 ? speed : 0, way: aimed, going: way ?? unit([seen[0], 0, seen[2]]), roll, free: roll === null ? SWIM.free : SWIM.rolled, rights: 0.4 + 0.6 * eased(now.righted), view: seen, settled, rest: way ? 0 : settled * (1 - stirred), swing: way ? 1 : now.swing, tempo: 0.5 + 0.5 * now.swing, rates: { way: now.bend, roll: held }, wants };
      return { ask, velocity: [speed * Math.sin(toward), speed * Math.cos(toward)] };
    },
    // the ask as the tracks choose by it: how the body lies on the playing track, how it moves and the gait's phase
    choosing: (ask, tracks, k, state, phase, heading) => ({ ...(ask ?? NOTHING), q: state ? (k.at < 0 ? state.q : tracks.carries(k, phase, state.q, ask?.swing).lies) : qmul(qexp([0, heading, 0]), meanQ), state, phase }),
    // the body going at `velocity` with its hips `y` m up and lying as `q`; and as it goes into the water in the channels' pose `x`
    goes: (q, velocity, y) => Object.assign(afloat(q, velocity, body.kg), { y, pushes: 0, waits: PUSH.waits }),
    // whether the ground is near enough to push off, going in
    nears: (state, water) => state.waits != null && !!water && state.y - (water.top - water.depth) < PUSH.reach,
    enters(x, heading, travel, y) { return Object.assign(this.goes(qmul(qexp([0, heading, 0]), hipsOf(x)), [travel[0], 0, travel[1]], y), { waits: null }); },
    // a step of the water: the playing tracks push it, feathered to turn the body and carry it as asked, and it alone moves the
    // body and turns it. Answers how far the hips went. `water`: { top, depth } where it swims, or null
    step(state, ask, tracks, k, { x, phase, loops, log, dt, water }) {
      const lies = tracks.carries(k, phase, state.q, ask.swing), { turn } = turnTo(lies, ask); if (state.near && ask.way) pushOff(state, turn, ask.way, dt); else if (state.waits != null && (state.waits -= dt) < 0) state.waits = null;
      const gone = finely(body, state, body.pose(x), tracks.turning(k, phase, loops, log, dt, ask.swing), { velocity: (ask.way ?? [0, 0, 0]).map((v) => v * ask.speed), toward: turn }, dt, power);
      const top = water ? water.top - SWIM.surface : Infinity, low = water ? water.top - water.depth + SWIM.floor : -Infinity;
      state.y += gone[1]; if (state.y > top) { state.y = top; stopped(state, [0, 1, 0], body.kg); } if (state.y < low) { state.y = low; stopped(state, [0, -1, 0], body.kg); }
      state.own = hipsOf(x); state.carried = tracks.carries(k, phase, state.q, ask.swing).way; state.off = Math.hypot(...(ask.way || !ask.view ? turn : fullRest(ask.view, lies.head, lies.back)));
      return gone;
    },
    // its step across from `from`: to where the World has room for it, or each way stopped short of ground that rises over its
    // hips, or of no water: a wall, a shore
    within(state, from, gone, world) {
      const [x0, , z0] = from;
      if (world?.room) {
        const wants = [x0 + gone[0], state.y, z0 + gone[2]], at = world.room(wants), off = at.map((v, e) => v - wants[e]), far = Math.hypot(...off);
        if (far > 1e-6) stopped(state, off.map((v) => -v / far), body.kg);
        state.y = at[1];
        return [at[0] - x0, at[2] - z0];
      }
      const shut = (px, pz) => { const g = world?.ground?.(px, pz) ?? -Infinity; return g > state.y - SWIM.wall / 2 || !world?.markup?.([px, g, pz], SWIM.deepest)?.some((m) => m.tags.includes('water') && m.at[1] > g); }, step = [gone[0], gone[2]];
      if (shut(x0 + step[0] + Math.sign(step[0]) * SWIM.wall, z0)) { stopped(state, [Math.sign(step[0]), 0, 0], body.kg); step[0] = 0; }
      if (shut(x0 + step[0], z0 + step[1] + Math.sign(step[1]) * SWIM.wall)) { stopped(state, [0, 0, Math.sign(step[1])], body.kg); step[1] = 0; }
      return step;
    },
    held: (state, [x0, z0]) => { const l = Math.hypot(x0, z0); if (l > 1e-6) stopped(state, [x0 / l, 0, z0 / l], body.kg); },
    // the pose's channels with the hips lying as the water has the body
    lying(state, x, heading, bank) {
      if (!state?.own) return x;
      const more = qmul(qconj(stood(heading, bank)), qmul(state.q, qconj(state.own))), r = qlog(qmul(qconj(meanQ), qmul(more, hipsOf(x))));
      laid.set(x); laid[HIPS] = r[0]; laid[HIPS + 1] = r[1]; laid[HIPS + 2] = r[2];
      return laid;
    },
    // how the arms work the water now, as the body's layers have it: each one's grip and the push its pitched palm makes, N
    working(state, heading, bank) { return Object.fromEntries(['Right', 'Left'].map((side, l) => [side, { grip: state.grips[l], push: this.asPosed(state, qrot(state.q, state.lifts.slice(3 * l, 3 * l + 3)), heading, bank) }])); },
    // a way in the world as the body's layers have it, which pose it before the water lays it
    asPosed: (state, way, heading, bank) => (state?.own ? qrot(qmul(stood(heading, bank), qmul(state.own, qconj(state.q))), way) : way),
  };
}
