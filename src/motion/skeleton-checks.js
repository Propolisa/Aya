// How well Skeletons play the canonical motion, measured: a tape played once on the canonical skeleton and retargeted
// onto each binding (skeleton-retarget.js), every track judged alike by the Gym's checks (metrics.js), with how far the
// hands land from where the canonical's touch and each joint's twist and bend against the canonical's.
import { qmul, qconj, qrot } from '../corpus/analysis.js';
import { arc, HAND } from './skeleton-retarget.js';
import { worldPose } from './runtimes/pipeline.js';
import { measure } from './metrics.js';
import { createCharacter } from './runtime.js';
import { TAPES } from './tapes.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const DEG = 180 / Math.PI;

// a tape played on a character (createCharacter): each frame's canonical world pose, and the track metrics.js reads,
// contact from footfall and liftoff events, a move from an action's commit to its landing
export function playTape(character, skeleton, tape, rate = 60) {
  const dt = 1 / rate, contact = {}, frames = [], poses = [], aims = [];
  let move = null;
  for (let i = 0; i < Math.round(tape.duration * rate); i++) {
    const intent = tape.intent(i * dt), frame = character.update(dt, { intent, world: tape.world }), state = character.inspect();
    for (const e of frame.events) {
      if (e.kind === 'footfall' || e.kind === 'liftoff') contact[e.part] = e.kind === 'footfall' ? 1 : 0;
      if (e.kind === 'commit') move = { kind: e.action ?? 'move', clip: e.part ?? 'tape' };
      if (e.kind === 'land') move = null;
    }
    const pose = worldPose(skeleton, frame.pose, state.position, frame.root.heading);
    poses.push({ ...pose, contacts: frame.contacts ?? {} }); aims.push(state.marks.filter((m) => m.kind === 'target').map((m) => m.at));
    frames.push({ dt, at: state.position, base: tape.world.ground(state.position[0], state.position[2]), joints: pose.joints, contact: { ...contact }, move, row: null });
  }
  return { track: { names: skeleton.names, parents: skeleton.parents, frames }, poses, aims, ground: tape.world.ground };
}

// how far a binding's limb ends miss where the motion holds them, the worst over a run's canonical world poses ({ joints,
// rotations, contacts, dt }): a foot from its goal while the motion's foot is down; a hand from the motion's wrist while
// the motion holds it to a target, and its height from the motion's wrist's while that is near enough to a surface to
// grip it (m)
export function limbMisses(binding, poses, ground) {
  const worst = { foot: 0, hand: 0 }, down = (contacts, name) => contacts[name] ?? 0, over = (p) => p[1] - (ground(p[0], p[2]) ?? 0);
  binding.reset();
  for (const p of poses) {
    const out = binding.pose(p, { ground, contacts: p.contacts, dt: p.dt });
    binding.limbs.filter((l) => l.leg).forEach((l, f) => {
      if (Math.max(down(p.contacts, l.source.name), down(p.contacts, binding.source.rest.names[l.source.past])) >= 0.5) worst.foot = Math.max(worst.foot, dist(out.joints[l.goal], out.goals[f]));
    });
    for (const l of binding.limbs.filter((a) => !a.leg)) {
      const own = out.joints[l.goal], wrist = p.joints[l.source.goal];
      if (down(p.contacts, l.source.name) > FIRM) worst.hand = Math.max(worst.hand, dist(own, wrist));
      else if (over(wrist) < HAND) worst.hand = Math.max(worst.hand, Math.abs(own[1] - wrist[1]));
    }
  }
  return worst;
}

// a binding's track from the canonical one: each canonical joint a character's bone follows, where that bone is
export function retargetTrack(binding, played, ground) {
  const follower = played.track.names.map((_, j) => binding.pair.indexOf(j)), kept = follower.flatMap((t, j) => (t >= 0 ? [j] : []));
  const poses = played.poses.map((p) => binding.pose(p, { ground, contacts: p.contacts }));
  const frames = played.track.frames.map((f, i) => ({ ...f, joints: kept.map((j) => poses[i].joints[follower[j]]) }));
  return { track: { names: kept.map((j) => played.track.names[j]), parents: kept.map((j) => kept.indexOf(played.track.parents[j])), frames }, poses };
}

// each mapped bone's roll against its canonical bone's: the turn between them once the shortest turn between their
// directions is taken out, so a limb swung elsewhere by IK still counts only its twist (deg, the worst over the poses)
export function poseTwists(binding, canonical, poses) {
  const { rest, retargetPose: rp, source } = binding, worst = { deg: 0, joint: null };
  const bones = binding.names.flatMap((_, t) => { const child = rest.parents.indexOf(t); return binding.pair[t] >= 0 && child >= 0 ? [{ t, k: binding.pair[t], along: rp.P[child].map((v, i) => v - rp.P[t][i]) }] : []; });
  poses.forEach((pose, f) => {
    const src = canonical[f].rotations.map(([x, y, z, w]) => [w, x, y, z]);
    for (const { t, k, along } of bones) {
      const own = qmul(pose.rotations[t], qconj(rp.Q[t])), canon = qmul(src[k], qconj(source.retargetPose.Q[k]));
      const roll = qmul(qconj(arc(qrot(canon, along), qrot(own, along))), qmul(own, qconj(canon))), d = 2 * Math.acos(Math.min(1, Math.abs(roll[0]))) * DEG;
      if (d > worst.deg) Object.assign(worst, { deg: +d.toFixed(1), joint: binding.names[t], frame: f });
    }
  });
  return worst;
}

// each limb's bend (the normal of its upper, middle and goal joints) against the canonical limb's, while both bend more
// than BENT: an inverted knee or elbow turns it near 180 degrees (deg, the worst over the tape)
const BENT = 15;
export function poseBends(binding, canonical, poses) {
  const worst = { deg: 0, limb: null }, normal = (J, a, b, c) => { const u = J[b].map((v, i) => v - J[a][i]), v = J[c].map((x, i) => x - J[b][i]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
  const bentBy = (n, J, a, b, c) => Math.asin(Math.min(1, Math.hypot(...n) / (dist(J[a], J[b]) * dist(J[b], J[c])))) * DEG;
  poses.forEach((pose, f) => {
    for (const l of binding.limbs) {
      const [a, b, c] = [l.upper, l.mid, l.goal], [ka, kb, kc] = [a, b, c].map((i) => binding.pair[i]), J = canonical[f].joints;
      const n = normal(pose.joints, a, b, c), m = normal(J, ka, kb, kc);
      if (bentBy(n, pose.joints, a, b, c) < BENT || bentBy(m, J, ka, kb, kc) < BENT) continue;
      const d = Math.acos(Math.max(-1, Math.min(1, (n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) / (Math.hypot(...n) * Math.hypot(...m))))) * DEG;
      if (d > worst.deg) Object.assign(worst, { deg: +d.toFixed(1), limb: l.id, frame: f });
    }
  });
  return worst;
}

// how far each hand lands from the canonical's while that one touches (held fully by a layer, its reach aim within REACHED, or
// a surface under it within TOUCH): the worst (m), and each aim's nearest wrist
const REACHED = 0.15, TOUCH = 0.1, FIRM = 0.99;
function hands(track, played) {
  const wrists = ['RightWrist', 'LeftWrist'].map((n) => [n, track.names.indexOf(n), played.track.names.indexOf(n)]);
  let worst = 0, nearest = Infinity;
  track.frames.forEach((f, i) => {
    const canon = played.track.frames[i].joints, aims = played.aims[i], contacts = played.poses[i].contacts;
    for (const [name, w, c] of wrists) {
      const aimed = aims.some((a) => dist(canon[c], a) < REACHED), on = canon[c][1] - played.ground(canon[c][0], canon[c][2]) < TOUCH;
      if (aimed || on || (contacts[name] ?? 0) > FIRM) worst = Math.max(worst, dist(f.joints[w], canon[c]));
      for (const a of aims) nearest = Math.min(nearest, dist(f.joints[w], a));
    }
  });
  return { error: worst, reach: Number.isFinite(nearest) ? nearest : null };
}

// a track's numbers: the Gym's checks' scores (metrics.js: snaps counted, foot slide's 90th percentile, seconds
// floating), foot slide's median, the hands' and, for a binding, its joints' twist and bend against the canonical's
export function judge(track, played, binding = null, poses = null) {
  const { checks } = measure(track), h = hands(track, played);
  return {
    ...Object.fromEntries(Object.entries(checks).map(([id, c]) => [id, c.score])),
    slideMedian: Math.max(...checks.slide.summary.map((s) => s.median)),
    hand: +h.error.toFixed(3), reach: h.reach === null ? null : +h.reach.toFixed(3),
    ...(binding && { twist: poseTwists(binding, played.poses, poses), bend: poseBends(binding, played.poses, poses) }),
  };
}

// how far a binding's planted feet slide beyond the canonical's: over each span a canonical foot is down, the travel of
// its stillest point against the character's (m, the worst)
export function plantedDrift(canonical, retargeted) {
  const worst = { m: 0 };
  for (const side of ['Left', 'Right']) {
    const points = (track) => ['Ankle', 'Toe'].map((p) => track.names.indexOf(`${side}${p}`));
    let start = -1;
    canonical.track.frames.forEach((f, i) => {
      const down = (f.contact[`${side}Ankle`] ?? f.contact[`${side}Toe`] ?? 0) >= 0.5 && !f.move;
      if (down && start < 0) start = i;
      if ((!down || i === canonical.track.frames.length - 1) && start >= 0) {
        const end = down ? i : i - 1, travel = ({ track }) => Math.min(...points(track).map((p) => Math.hypot(track.frames[end].joints[p][0] - track.frames[start].joints[p][0], track.frames[end].joints[p][2] - track.frames[start].joints[p][2])));
        const drift = travel(retargeted) - travel(canonical);
        if (drift > worst.m) Object.assign(worst, { m: drift, side, from: start, to: end });
        start = -1;
      }
    });
  }
  return worst;
}

// each named tape played once on the canonical skeleton and judged, then retargeted onto each character ({ name,
// binding }) and judged against it, with its planted feet's drift: { [tape]: { canonical, [name]: numbers } }
export function measureCharacters(model, characters, tapes = Object.keys(TAPES)) {
  return Object.fromEntries(tapes.map((id) => {
    const tape = TAPES[id], played = playTape(createCharacter(model, { layers: (tape.layers ?? []).map((l) => ({ enabled: true, weight: 1, ...l })) }), model.skeleton, tape);
    return [id, { canonical: judge(played.track, played), ...Object.fromEntries(characters.map(({ name, binding }) => {
      binding.reset();
      const retargeted = retargetTrack(binding, played, tape.world.ground);
      return [name, { ...judge(retargeted.track, played, binding, retargeted.poses), drift: +plantedDrift(played, retargeted).m.toFixed(3) }];
    })) }];
  }));
}
