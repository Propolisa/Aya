// The quiver: she carries `count` arrows, each a thing of its own. Holding aim raises the bow and takes one as the
// take Clip keys it (`keys`, its times): once she has turned to the aim, her string hand reaches back over her shoulder,
// pinches a nock and draws the arrow up out of the quiver; out of it, the draw begins as the String Hand brings it to
// the string, and once there it is drawn. The arrow slides through the
// quiver's mouth until its tip is out, then lies along her hand. Let go before it is on the string, the take plays
// backward and the arrow goes back. Drawn, fire looses it, and with aim still held she takes the next; let go of aim,
// she lets the string down as below. With none left the draw is held back and its prompt says
// so. Where she cannot aim (seated, the aim behind her), she will not draw: drawn, she lets the string down, holding it as
// the draw eases off over LET_DOWN s, and lowers the bow with the arrow in hand, until aim is pressed afresh.
// Arrows picked up where they stuck (the Arrow Item) are taken into her string hand, the fingers round them (Hold
// Arrows), so she can gather more or shoot the one she holds. Once she has stood still a second, she puts them back as
// the take Clip keys it past its own keys (`stowing` to `stowed`), the take the other way round: the hand up in front of
// her shoulder, the grip sliding from across the palm to a pinch at the nocks, the tips set in the quiver's mouth
// (`enters`) and slid down it, let go at the nocks (`let`), the hand coming away in front of her shoulder and down to her
// side. Drawing with one in hand nocks it from there, also as it goes back; with more, she puts them all back first and
// then takes one.
// The model's own arrows (the small pieces on the chest behind the back, a fletching with the shaft whose line passes
// nearest it) are hidden; each arrow she carries is drawn as a prop of those pieces, its shaft made whole: in the quiver
// where the model has them, from the first, and in her hand or on the string wherever it is.
import { dot, length, lerp, sub } from 'aya';

// (SET: the pull while the arrow is taken,
// enough to raise the bow and stand side on; STRUNG s from the draw's start to the arrow on the string (Hold's time),
// before which letting go looses nothing; QUIET s still (no move
// playing) before arrows in hand go back, STILL m/s that counts as still; EASE s the fingers take to close on them;
// FOLLOW s the string hand follows through after a loose; PACE /s² the take's playhead speeds up and brakes by, so the
// hand eases off, to a stop and back)
const PACE = 8;
const LET_GO = 0.1, LET_DOWN = 0.3, FOLLOW = 0.55, SET = 0.15, STRUNG = 0.35, QUIET = 1, STILL = 0.3, EASE = 0.15, BEHIND = -0.15, SMALL = 16, FLETCHING = 1.75;
// (the arrows picked up, in the right wrist's frame: across the palm through `palm`, `nock` m of each out past the
// little finger, the tips past the thumb, fanned FAN m apart; LENGTH m long; THICK m)
const LENGTH = 0.78, THICK = 0.008, FAN = 0.004;

// the model's arrows, each [shaft, fletching] by piece id, ordered across the quiver: each fletching with the shaft whose
// line passes nearest it (once drawn, the pieces' ends give the lines; before, their centres stand in)
function arrowsOf(pieces) {
  const thin = pieces.filter((p) => p.bone?.startsWith('Chest') && p.centre[2] < BEHIND && p.vertices < SMALL);
  const shafts = thin.filter((p) => p.centre[1] < FLETCHING).sort((a, b) => a.centre[0] - b.centre[0]), tops = thin.filter((p) => p.centre[1] >= FLETCHING);
  const mid = (p) => (p.ends ? lerp(p.ends[0], p.ends[1], 0.5) : p.centre), off = (s, t) => (s.ends && t.ends ? length(sub(mid(t), nearestOn(s.ends, mid(t)))) : Math.hypot(s.centre[0] - t.centre[0], s.centre[2] - t.centre[2]));
  const paired = new Map(tops.map((t) => [t, shafts.reduce((best, s) => (off(s, t) < off(best, t) ? s : best))]));
  return shafts.map((s) => [s.id, ...tops.filter((t) => paired.get(t) === s).map((t) => t.id)]);
}
const nearestOn = ([a, b], p) => { const ab = sub(b, a); return lerp(a, b, Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)))); };
// an arrow's line in its pieces' frame, from its nock (the shaft's end by the fletching) toward its tip, and how much
// longer its shaft is than the piece; null until the pieces are drawn
function lineOf(pieces, [shaft, top]) {
  const s = pieces.find((p) => p.id === shaft), t = pieces.find((p) => p.id === top);
  if (!s?.ends) return null;
  const by = t?.ends ? lerp(t.ends[0], t.ends[1], 0.5) : s.ends[1], [nock, tip] = length(sub(s.ends[0], by)) < length(sub(s.ends[1], by)) ? s.ends : [s.ends[1], s.ends[0]];
  return { bone: s.bone, along: [nock, tip], stretch: LENGTH / length(sub(tip, nock)) };
}
// an arrow laid from its nock at `from` toward `to`, each a point as props take them
export const arrowProps = ({ ids: [shaft, ...tops], line }, from, to) => [shaft, ...tops].map((id) => ({ asset: 'piece', pieces: [id], bone: line.bone, along: line.along, points: [from, to], ...(id === shaft && { stretch: line.stretch }) }));

// the take's playhead moved toward `end` at its rate, eased toward the way there at most and braking to stop on it, if
// the take's Clip stops there
function playTo(state, end, dt, brakes = true) {
  const way = Math.sign(end - state.at), want = way * (brakes ? Math.min(1, Math.sqrt(2 * PACE * Math.abs(end - state.at))) : 1);
  state.rate += Math.max(-PACE * dt, Math.min(PACE * dt, want - state.rate));
  state.at += state.rate * dt;
  if ((end - state.at) * way <= 0) Object.assign(state, { at: end, rate: 0 });
}

export function step(ctx, { pull: aim, down, fire, released, raised, reaches, faced, count, keys }, state) {
  const pull = down ? 0 : aim;
  const { dt } = ctx.time, { up, gripped, cleared, stowing, let: letGo, stowed, enters, mouth, pinch, palm, nock } = keys;
  const refused = pull > LET_GO && !reaches, pressing = pull > LET_GO && !refused, moving = Math.hypot(...ctx.character.velocity) > STILL;
  state.left ??= count;
  // (an arrow picked up: into the hand)
  const held = ctx.held;
  if (held?.item === 'arrow' && ctx.take(held.name)) { state.hand++; state.quiet = 0; }
  state.quiet = pressing || moving || ctx.playing || state.nocked || state.way || !state.hand ? 0 : state.quiet + dt;
  // (those in hand put back: after standing still a while, or to draw with more than one, played backward past the take)
  if (!state.way && state.hand && !state.nocked && (state.quiet > QUIET || (pressing && state.hand > 1))) {
    Object.assign(state, { stowing: true, at: stowing, rate: 0, way: -1, carried: state.hand, hand: 0 });
  }
  // (pressed: the one in hand nocked from there, else one taken from the quiver)
  // (a draw refused stays lowered until fire is let go: drawing again takes a fresh press)
  if (pull <= LET_GO) state.lowered = false;
  // (fire while drawn: loosed, the next arrow taken after the follow-through if aim is still held)
  const shoot = !!fire && state.nocked && state.drew && !refused;
  if (shoot) Object.assign(state, { loosed: 0, carried: 0, nocked: false });
  const followed = state.loosed >= FOLLOW;
  // (pressed as the one she holds goes back: nocked from her hand)
  if (state.stowing && state.at > letGo && state.carried === 1 && pressing && !state.lowered && state.letDown === null) Object.assign(state, { stowing: false, nocked: true, drew: false, fromHand: true, at: cleared, rate: 0, way: 1 });
  else if (!state.nocked && !state.way && pressing && !state.lowered && state.letDown === null && followed) {
    if (state.hand === 1) Object.assign(state, { nocked: true, drew: false, fromHand: true, hand: 0, carried: 1, at: cleared, rate: 0, way: 1 });
    // (at full pace from the hand hanging, the Take layer's weight easing it in)
    else if (!state.hand && state.left > 0) Object.assign(state, { nocked: true, drew: false, fromHand: false, left: state.left - 1, carried: 1, at: 0, rate: 1, way: 1 });
  } else if (state.nocked && !pressing) {
    // (let go before the draw: back the way it came, an arrow still in the quiver back at once; out of it and out of
    // reach, kept in hand as the bow is lowered)
    if (!state.drew && (state.fromHand || (refused && state.at >= cleared))) Object.assign(state, { hand: state.hand + 1, carried: 0, rate: 0, way: 0 });
    else if (!state.drew && state.at < gripped) Object.assign(state, { left: state.left + state.carried, carried: 0, way: -1 });
    else if (!state.drew) Object.assign(state, { at: Math.min(state.at, cleared), way: -1 });
    // (let go of aim once drawn, or refused: let down, not loosed)
    else Object.assign(state, { letDown: 0, armed: false, carried: 0 });
    state.nocked = false;
  }
  // (the take: the hand up in front of her shoulder as the bow rises, the reach begun once she has turned to the aim;
  // backward, the arrows go into the quiver as the fingers let go of them)
  if (state.way > 0) playTo(state, state.at <= up && !faced ? up : cleared + STRUNG, dt, state.at <= up && !faced);
  if (state.way < 0 && state.stowing) {
    playTo(state, stowed, dt);
    if (state.at <= letGo && state.carried) Object.assign(state, { left: Math.min(count, state.left + state.carried), carried: 0 });
    if (state.at === stowed) Object.assign(state, { stowing: false, way: 0 });
  } else if (state.way < 0) {
    const was = state.at;
    playTo(state, 0, dt);
    if (was >= gripped && state.at < gripped) Object.assign(state, { left: Math.min(count, state.left + state.carried), carried: 0 });
    if (state.at === 0) state.way = 0;
  }
  // (drawing once the arrow is out of the quiver, drawn once it is on the string)
  const drawing = state.nocked && state.at >= cleared, drawn = state.nocked && state.at >= cleared + STRUNG;
  if (drawn) Object.assign(state, { drew: true, way: 0 });
  state.loosed += dt;
  if (state.letDown !== null && (state.letDown += dt) >= LET_DOWN) Object.assign(state, { letDown: null, hand: state.hand + 1 });
  const loose = released && state.armed ? released : null;
  if (released) state.armed = false;
  if (drawn) state.armed = true;
  if (refused) { state.lowered = true; ctx.prompt('fire', 'Out of reach'); }
  else if (drawn) ctx.prompt('fire', 'Loose');
  else if (!state.nocked && !state.hand && state.left === 0) ctx.prompt('fire', 'No arrows');
  ctx.hud('Arrows', state.left + state.hand + state.carried);

  // the arrows: the model's hidden; in the quiver from the first; those on the take's way pinched at the fingers, through
  // the quiver's mouth until out, then along the hand; those picked up across the palm; those put back slid from across
  // the palm to the pinch as the hand comes up, then through the mouth
  const arrows = arrowsOf(ctx.pieces), slots = arrows.map((ids) => ({ ids, line: lineOf(ctx.pieces, ids) })).filter((a) => a.line);
  ctx.hide(arrows.flat());
  const pinched = state.carried > 0 && state.at >= gripped && !drawn && !state.fromHand, stored = Math.min(slots.length, state.left + (state.carried && !pinched && !state.fromHand && !drawn && !state.stowing ? state.carried : 0));
  const props = slots.slice(0, stored).flatMap(({ ids, line }) => ids.map((id) => ({ asset: 'piece', pieces: [id], bone: line.bone })));
  const slot = (k) => slots[(stored + k) % slots.length], mouthOf = ({ along: [nock, tip] }) => lerp(nock, tip, mouth / length(sub(tip, nock)));
  const across = (k, z) => [palm[0] + FAN * k, palm[1] - FAN * (k % 2), palm[2] + z], slid = state.stowing ? Math.min(1, (stowing - state.at) / (stowing - enters)) : 1;
  if (pinched && slots.length) for (let k = 0; k < state.carried; k++) {
    const { line } = slot(k), into = state.at < cleared || (state.stowing && state.at <= enters);
    const from = lerp(across(k, -nock), [-pinch, FAN * k, 0], slid), to = lerp(across(k, LENGTH - nock), [-pinch - LENGTH, FAN * k, 0], slid);
    props.push(...arrowProps(slot(k), { bone: 'RightWrist', at: from }, into ? { bone: line.bone, at: mouthOf(line) } : { bone: 'RightWrist', at: to }));
  }
  const inPalm = state.hand + (state.fromHand && state.nocked && !drawn ? 1 : 0);
  if (slots.length) for (let k = 0; k < inPalm; k++) props.push(...arrowProps(slot(k), { bone: 'RightWrist', at: across(k, -nock) }, { bone: 'RightWrist', at: across(k, LENGTH - nock) }));
  // (the fingers round the arrows in the palm)
  state.grip += Math.max(-dt / EASE, Math.min(dt / EASE, (inPalm ? 1 : 0) - state.grip));
  const radius = THICK / 2 + 0.002 * inPalm, along = (z) => [palm[0], palm[1], palm[2] + z];
  // (the take's time: held where it was while the Take layer lets go of an arrow nocked from the hand)
  if (!state.fromHand) state.clip = Math.max(0, state.nocked ? Math.min(state.at, cleared) : state.at);
  return {
    raised: raised && !state.lowered, following: state.loosed < FOLLOW ? 1 : 0, pull: !state.nocked ? 0 : drawing ? pull : Math.min(pull, SET),
    ready: drawing || state.letDown !== null ? 1 : 0, drawn: drawn && !refused,
    taken: state.clip / stowing, taking: state.way && state.at > 0 && (state.way < 0 || state.at < cleared) && !state.fromHand ? 1 : 0, pinching: pinched ? 1 : 0,
    loose, shoot: shoot ? 1 : null, left: state.left, holding: state.grip, arrow: drawn && slots.length ? slot(0) : null, look: slots.length ? arrowProps(slots[0]) : null,
    bundle: { kind: 'rod', bone: 'RightWrist', from: along(-nock), to: along(LENGTH - nock), radius },
    pinched: { kind: 'rod', bone: 'RightWrist', from: [-pinch + 0.02, 0, 0], to: [-pinch - 0.1, 0, 0], radius: THICK / 2 },
    props,
  };
}
