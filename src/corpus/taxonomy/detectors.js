// Labels from the motion itself: detectors over a clip's retargeted track (hips, head, hands and feet in the world, the
// facing), each a few measured rules, giving spans of time with a type, a confidence and why. Pure: no fetch, no Node.
//   gait       hips speed and the share of time in the air: idle, walk, jog, run, sprint; backward, strafe, turn, start or stop
//   posture    hips height over the support against standing height: crouched (crouch walk when moving), a brief
//              dip (ducking), the head near the ground (prone), the hips low and behind the feet while still (sit)
//   rotation   the body's up axis swept past FLIP deg while airborne (flip) or with the hips low (roll)
//   hands      a hand bearing on a top while the hips rise (mantle, climb) or the feet fly over (vault)
//   footfalls  planted heights stepping by a riser at a steep grade (stairs), a shallow one (slope), once (step), or a fall (drop)
//   flight     airborne long enough to be no running stride: a jump, a gap jump when it carries far
import { worldPose, facingYaw, standingHeight } from '../analysis.js';

// (m/s: each gait's upper bound)
export const GAIT = { idle: 0.3, walk: 1.9, jog: 3.2, run: 5.2 };
const PLANTED = 0.4, AIR = 0.05, FLIGHT = 0.3, GAP = { travel: 1.4, flight: 0.35 }, FLIP = 270, CROUCHED = 0.75, DUCK = { dip: 0.85, up: 0.9, most: 1.2, least: 0.2 };
const TURN = 1.4, MOVING = 1, ROLL = 1.5, PRONE = { head: 0.5, hips: 0.45 }, SIT = { hips: 0.65, behind: 0.3, still: 0.2, least: 1 }, HOLD = { speed: 0.35, top: 0.45, least: 0.12 };
const STEP = { riser: 0.14, stairs: 0.34, slope: 0.04, once: 0.12, drop: 0.6 }, WINDOW = 1, HOP = 0.5;
const clamp = (x, lo = 0.5, hi = 0.95) => Math.max(lo, Math.min(hi, x));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// a gait from horizontal speed (m/s) and the share of time airborne: { type, confidence } (confidence by the margin to
// the nearest bound, 0.6 m/s from it is sure)
export function gaitOf(v, flight) {
  const bounds = [-Infinity, GAIT.idle, GAIT.walk, GAIT.jog, GAIT.run, Infinity], names = ['idle', 'walk', 'jog', 'run', 'sprint'];
  let k = bounds.findIndex((b, i) => v < bounds[i + 1]);
  if (k === 1 && flight > 0.15) k = 2;
  if (k === 2 && flight < 0.02 && v < 2.4) k = 1;
  const margin = Math.min(v - bounds[k], bounds[k + 1] - v);
  return { type: names[k], confidence: +clamp(0.5 + 0.45 * Math.max(0, margin) / 0.6).toFixed(2) };
}

// a clip's track from its frames ({ root, q } per frame at fps) on its skeleton
export function trackOf(frames, skel, fps = 30) {
  const bone = (n) => skel.names.indexOf(n), [neck, head] = [bone('Neck'), bone('Head')];
  const hands = ['RightWrist', 'LeftWrist'].map(bone), feet = [['RightAnkle', 'RightToe'], ['LeftAnkle', 'LeftToe']].map((p) => p.map(bone));
  const track = { fps, standing: standingHeight(skel), hips: [], neck: [], head: [], hands: [[], []], feet: [[], []], toes: [[], []], yaw: [] };
  for (const f of frames) {
    const { at } = worldPose(f, skel);
    track.hips.push(at[0]); track.neck.push(at[neck]); track.head.push(at[head]); track.yaw.push(facingYaw(f, skel));
    hands.forEach((b, k) => track.hands[k].push(at[b]));
    feet.forEach(([a, t], k) => { track.feet[k].push([at[a][0], Math.min(at[a][1], at[t][1]), at[a][2]]); track.toes[k].push(at[t]); });
  }
  return track;
}

// ---- measures every detector shares
function signalsOf(track) {
  const { fps, hips } = track, n = hips.length, h = Math.max(1, Math.round(fps / 4));
  const speed3 = (p, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)]; return Math.hypot(...sub(b, a)) * fps / (Math.min(n - 1, i + 1) - Math.max(0, i - 1) || 1); };
  const velocity = hips.map((_, i) => { const a = Math.max(0, i - h), b = Math.min(n - 1, i + h), dt = (b - a) / fps || 1; return [(hips[b][0] - hips[a][0]) / dt, (hips[b][2] - hips[a][2]) / dt]; });
  // (a foot is planted while its heel or its ball is still: it rolls from one onto the other)
  const planted = hips.map((_, i) => track.feet.map((f, k) => speed3(f, i) < PLANTED || (track.toes && speed3(track.toes[k], i) < PLANTED)));
  const support = new Array(n); let ground = Math.min(...track.feet.flatMap((f) => f.slice(0, fps).map((p) => p[1])));
  for (let i = 0; i < n; i++) { const ys = track.feet.flatMap((f, k) => (planted[i][k] ? [f[i][1]] : [])); if (ys.length) ground = Math.min(...ys); support[i] = ground; }
  // (in the air: no foot still and both clear of the ground, so a foot sliding or jittering on it is no flight)
  const airborne = planted.map((p, i) => !p.some(Boolean) && track.feet.every((f) => f[i][1] - support[i] > AIR));
  let last = 0; const yaw = track.yaw.map((y) => (last += Math.atan2(Math.sin(y - last), Math.cos(y - last))));
  const ratio = hips.map((p, i) => (p[1] - support[i]) / track.standing);
  const up = hips.map((p, i) => { const d = sub(track.neck[i], p), l = Math.hypot(...d) || 1; return d.map((x) => x / l); });
  return { n, fps, yaw, velocity, planted, airborne, support, ratio, up, handSpeed: track.hands.map((p) => p.map((_, i) => speed3(p, i))) };
}

// runs of frames where pred holds, at least `least` frames, gaps under `gap` frames bridged: [[from, to)]
function spansOf(n, pred, least = 1, gap = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!pred(i)) continue;
    let j = i; while (j < n && pred(j)) j++;
    const last = out.at(-1);
    if (last && i - last[1] <= gap) last[1] = j; else out.push([i, j]);
    i = j;
  }
  return out.filter(([a, b]) => b - a >= least);
}
const mean = (a, b, f) => { let s = 0; for (let i = a; i < b; i++) s += f(i); return s / Math.max(1, b - a); };
const sweep = (up, a, b) => { let s = 0; for (let i = a + 1; i < b; i++) s += Math.acos(Math.max(-1, Math.min(1, up[i][0] * up[i - 1][0] + up[i][1] * up[i - 1][1] + up[i][2] * up[i - 1][2]))); return s * 180 / Math.PI; };
const label = (type, from, to, confidence, detector, why) => ({ type, from, to, confidence: +clamp(confidence).toFixed(2), source: `detector:${detector}`, why });

// ---- gait per window (overlapping windows of one type merge later); turns and starts or stops between windows
function gait(track, s) {
  const w = Math.round(WINDOW * s.fps), hop = Math.round(HOP * s.fps), out = [], speeds = [];
  const add = (type, a, b, confidence, why, detector = 'gait') => out.push(label(type, a, b, confidence, detector, why));
  for (let a = 0; a + Math.min(w, s.n) <= s.n; a += hop) {
    const b = Math.min(s.n, a + w), v = mean(a, b, (i) => Math.hypot(...s.velocity[i])), flight = mean(a, b, (i) => +s.airborne[i]);
    speeds.push([a, b, v]);
    if (mean(a, b, (i) => s.ratio[i]) < PRONE.hips) continue;
    const g = gaitOf(v, flight); add(g.type, a, b, g.confidence, `${v.toFixed(1)} m/s, ${Math.round(flight * 100)}% in the air`);
    const turned = Math.abs(s.yaw[b - 1] - s.yaw[a]);
    if (turned >= TURN) add('turn', a, b, 0.5 + (turned - TURN) / 2, `turned ${Math.round(turned * 180 / Math.PI)} deg in ${((b - a) / s.fps).toFixed(1)} s`);
    if (v < GAIT.idle) continue;
    const forward = mean(a, b, (i) => s.velocity[i][0] * Math.sin(s.yaw[i]) + s.velocity[i][1] * Math.cos(s.yaw[i]));
    const side = mean(a, b, (i) => s.velocity[i][0] * Math.cos(s.yaw[i]) - s.velocity[i][1] * Math.sin(s.yaw[i]));
    if (forward < -0.5 * v) add('backward', a, b, 0.5 - forward / v / 2, `moving ${(-forward).toFixed(1)} m/s backward`);
    else if (Math.abs(side) > 0.7 * v) add('strafe', a, b, Math.abs(side) / v, `moving ${Math.abs(side).toFixed(1)} m/s sideways`);
  }
  // (from a stand to MOVING within three hops, or back)
  speeds.forEach(([a, , v], k) => {
    const later = speeds.slice(k + 1, k + 4), fast = later.find((x) => x[2] >= MOVING), still = later.find((x) => x[2] < GAIT.idle);
    if (v < GAIT.idle && fast) add('start-stop', a, fast[1], 0.7, `from ${v.toFixed(1)} to ${fast[2].toFixed(1)} m/s`);
    if (v >= MOVING && still) add('start-stop', a, still[1], 0.7, `from ${v.toFixed(1)} to ${still[2].toFixed(1)} m/s`);
  });
  return out;
}

// ---- posture: crouched (moving: crouch walk), ducking, prone, sit
function posture(track, s) {
  const out = [], fps = s.fps, still = (i) => Math.hypot(...s.velocity[i]) < SIT.still;
  const behind = (i) => { const f = [(track.feet[0][i][0] + track.feet[1][i][0]) / 2, (track.feet[0][i][2] + track.feet[1][i][2]) / 2]; return Math.hypot(track.hips[i][0] - f[0], track.hips[i][2] - f[1]); };
  const prone = (i) => track.head[i][1] - s.support[i] < PRONE.head && s.ratio[i] < PRONE.hips;
  const sit = (i) => s.ratio[i] < SIT.hips && still(i) && behind(i) > SIT.behind && !prone(i);
  for (const [a, b] of spansOf(s.n, prone, fps / 2, fps / 10)) out.push(label('prone', a, b, 0.85, 'posture', `head ${(mean(a, b, (i) => track.head[i][1] - s.support[i])).toFixed(2)} m over the ground`));
  for (const [a, b] of spansOf(s.n, sit, SIT.least * fps, fps / 10)) out.push(label('sit', a, b, 0.7, 'posture', `hips ${mean(a, b, behind).toFixed(2)} m behind the feet at ${Math.round(mean(a, b, (i) => s.ratio[i]) * 100)}% height, still`));
  const crouched = (i) => s.ratio[i] < CROUCHED && !s.airborne[i] && !prone(i) && !sit(i);
  for (const [a, b] of spansOf(s.n, crouched, fps / 2, fps / 10)) {
    const r = mean(a, b, (i) => s.ratio[i]);
    out.push(label('crouched', a, b, 0.5 + (CROUCHED - r) * 3, 'posture', `hips at ${Math.round(r * 100)}% of standing height`));
    for (const [c, d] of spansOf(b - a, (k) => Math.hypot(...s.velocity[a + k]) > 0.4, fps / 2, fps / 5)) out.push(label('crouch-walk', a + c, a + d, 0.5 + (CROUCHED - r) * 3, 'posture', `moving ${mean(a + c, a + d, (i) => Math.hypot(...s.velocity[i])).toFixed(1)} m/s crouched`));
  }
  const near = Math.round(0.4 * fps), handsLow = (i) => track.hands.some((h) => h[i][1] - s.support[i] < 0.35);
  for (const [a, b] of spansOf(s.n, (i) => s.ratio[i] < DUCK.dip, DUCK.least * fps)) {
    if (b - a > DUCK.most * fps || a - near < 0 || b + near >= s.n) continue;
    const upright = s.ratio[a - near] > DUCK.up && s.ratio[b + near - 1] > DUCK.up, flying = spansOf(b - a + 2 * near, (k) => s.airborne[a - near + k]).length;
    let low = 1; for (let i = a; i < b; i++) low = Math.min(low, s.ratio[i]);
    let reaching = false; for (let i = a; i < b && !reaching; i++) reaching = handsLow(i);
    if (upright && !flying && !reaching) out.push(label('ducking', a, b, 0.6 + (DUCK.dip - low) * 2, 'posture', `hips dipped to ${Math.round(low * 100)}% for ${((b - a) / fps).toFixed(1)} s`));
  }
  return out;
}

// ---- flips and rolls: the up axis swept past FLIP deg
function rotation(track, s) {
  const out = [], pad = Math.round(0.15 * s.fps);
  for (const [a0, b0] of spansOf(s.n, (i) => s.airborne[i], Math.round(0.2 * s.fps), 2)) {
    const a = Math.max(0, a0 - pad), b = Math.min(s.n, b0 + pad), deg = sweep(s.up, a, b);
    if (deg >= FLIP && Math.max(...s.ratio.slice(a, b)) > 0.7) out.push(label('flip', a, b, 0.6 + (deg - FLIP) / 360, 'rotation', `turned over ${Math.round(deg)} deg in the air`));
  }
  const w = Math.round(ROLL * s.fps);
  for (const [a, b] of spansOf(s.n, (i) => s.ratio[i] < 0.5, Math.round(0.3 * s.fps), 3)) {
    let best = [0, a]; for (let c = a; c === a || c + w <= b; c += 5) { const deg = sweep(s.up, c, Math.min(b, c + w)); if (deg > best[0]) best = [deg, c]; }
    const [deg, c] = best;
    if (deg >= FLIP) out.push(label('roll', c, Math.min(b, c + w), 0.6 + (deg - FLIP) / 360, 'rotation', `turned over ${Math.round(deg)} deg with the hips low`));
  }
  return out;
}

// ---- hands bearing on a top: mantle, climb or vault by what the body does over the hold
function hands(track, s) {
  const out = [], after = Math.round(0.6 * s.fps);
  track.hands.forEach((hand, k) => {
    const holding = (i) => s.handSpeed[k][i] < HOLD.speed && hand[i][1] - s.support[i] > HOLD.top;
    for (const [a, b] of spansOf(s.n, holding, Math.round(HOLD.least * s.fps), 2)) {
      const e = Math.min(s.n - 1, b + after), rise = Math.max(...s.support.slice(b, Math.min(s.n, e + after))) - s.support[a];
      let lift = 0; for (let i = a; i <= e; i++) lift = Math.max(lift, track.hips[i][1] - track.hips[a][1]);
      const top = mean(a, b, (i) => hand[i][1] - s.support[a]), air = mean(a, b, (i) => +s.airborne[i]), travel = Math.hypot(track.hips[e][0] - track.hips[a][0], track.hips[e][2] - track.hips[a][2]);
      const why = `hand on a top ${top.toFixed(2)} m up, hips rose ${lift.toFixed(2)} m, ground ${rise >= 0 ? 'up' : 'down'} ${Math.abs(rise).toFixed(2)} m`;
      if (rise >= 1.3 || (top > 1.9 && lift > 0.5)) out.push(label('climb', a, e, 0.6 + lift / 3, 'hands', why));
      else if (rise >= 0.4 && lift > 0.3) out.push(label('mantle', a, e, 0.55 + rise / 2, 'hands', why));
      else if (air > 0.3 && Math.abs(rise) < 0.3 && travel > 0.5) out.push(label('vault', a, e, 0.5 + air / 2, 'hands', `${why}, feet in the air ${Math.round(air * 100)}% of it`));
    }
  });
  return out;
}

// ---- footfalls: where each foot lands, in time order; stairs, slopes, single steps and drops from their heights
function footfalls(track, s) {
  const out = [], inRun = new Set(), d = track.feet.flatMap((f, k) => {
    const falls = []; for (let i = 1; i < s.n; i++) if (s.planted[i][k] && !s.planted[i - 1][k]) falls.push({ i, at: f[i] });
    return falls.slice(1).map((x, j) => ({ dy: x.at[1] - falls[j].at[1], dh: Math.hypot(x.at[0] - falls[j].at[0], x.at[2] - falls[j].at[2]), from: falls[j].i, to: x.i }));
  }).sort((x, y) => x.to - y.to);
  for (let j = 0; j + 4 <= d.length; j++) {
    const w = d.slice(j, j + 4), rise = w.reduce((a, x) => a + x.dy, 0), sign = Math.sign(rise), across = w.reduce((a, x) => a + x.dh, 0);
    if (!sign || w.some((x) => x.dy * sign < -0.03) || w.some((x) => x.dy * sign > 1)) continue;
    const rising = w.filter((x) => x.dy * sign > 0.03), grade = rising.reduce((a, x) => a + Math.abs(x.dy), 0) / Math.max(1e-3, rising.reduce((a, x) => a + x.dh, 0)), dir = sign > 0 ? 'up' : 'down', risers = w.filter((x) => Math.abs(x.dy) >= STEP.riser).length;
    const type = grade >= STEP.stairs && risers >= 2 ? `stairs-${dir}` : grade >= STEP.slope && grade < STEP.stairs && Math.abs(rise) >= 0.12 && w.filter((x) => x.dy * sign > 0.01).length >= 3 ? `slope-${dir}` : null;
    if (!type || across < 1) continue;
    const last = out.at(-1), why = `footfalls ${dir} ${Math.abs(rise).toFixed(2)} m over ${across.toFixed(1)} m (grade ${grade.toFixed(2)})`;
    if (last?.type === type && w[0].from <= last.to) last.to = w[3].to; else out.push(label(type, w[0].from, w[3].to, 0.55 + Math.min(0.4, Math.abs(rise) / 2), 'footfalls', why));
    for (let k = j; k < j + 4; k++) inRun.add(k);
  }
  d.forEach((x, j) => {
    if (x.dy <= -STEP.drop) out.push(label('drop', x.from, x.to, 0.6 + (-x.dy - STEP.drop), 'footfalls', `landed ${(-x.dy).toFixed(2)} m lower`));
    else if (!inRun.has(j) && Math.abs(x.dy) >= STEP.once && Math.abs(x.dy) < STEP.drop) out.push(label(x.dy > 0 ? 'step-up' : 'step-down', x.from, x.to, 0.5 + Math.abs(x.dy), 'footfalls', `one footfall ${Math.abs(x.dy).toFixed(2)} m ${x.dy > 0 ? 'up' : 'down'}`));
  });
  return out;
}

// ---- flights longer than a running stride: jumps, and gap jumps when they carry far
function flight(track, s, flips) {
  const out = [];
  for (const [a, b] of spansOf(s.n, (i) => s.airborne[i], Math.round(FLIGHT * s.fps))) {
    if (flips.some((f) => f.from <= b && a <= f.to) || !(Math.max(...s.ratio.slice(a, b)) > 0.6)) continue;
    const t = (b - a) / s.fps, travel = Math.hypot(track.hips[b - 1][0] - track.hips[a][0], track.hips[b - 1][2] - track.hips[a][2]), gap = travel >= GAP.travel && t >= GAP.flight;
    out.push(label(gap ? 'gap-jump' : 'jump', a, b, 0.55 + t, 'flight', `${t.toFixed(2)} s in the air, ${travel.toFixed(1)} m across`));
  }
  return out;
}

// every detector's labels for a track, spans in seconds
export function detect(track) {
  const s = signalsOf(track), flips = rotation(track, s);
  return merged([...gait(track, s), ...posture(track, s), ...flips, ...hands(track, s), ...footfalls(track, s), ...flight(track, s, flips)])
    .map((l) => ({ ...l, from: +(l.from / s.fps).toFixed(2), to: +(l.to / s.fps).toFixed(2) }));
}
// overlapping labels of one type and detector as one (both hands on one ledge, both feet on one step)
function merged(labels) {
  const out = [];
  for (const l of labels.sort((a, b) => a.type.localeCompare(b.type) || a.from - b.from)) {
    const last = out.at(-1);
    if (last?.type === l.type && last.source === l.source && l.from <= last.to) { last.to = Math.max(last.to, l.to); last.confidence = Math.max(last.confidence, l.confidence); } else out.push({ ...l });
  }
  return out;
}
