// The tools that reshape Motion Curves in the 3D Viewport. Each makes a gesture into a Field (curve-edit.js), the moves
// of the joints its brush reaches (proportional.js) over a time window, each by the gesture times its weight there; the
// model takes it from there, so a tool knows nothing of components or keys.
//
//   point    a control point dragged moves the joint there
//   handle   a handle's end dragged turns the joint's velocity at its point, its place kept
//   grab     the curve pulled from any point, as it was when pressed
//   move     as grab, but the grip goes with the pointer, so wherever it is dragged the curve there follows
//   scale    about the grip, by a factor (S): each place's distance from it, kept to an axis or a plane by `along`
//   rotate   about the grip, by an angle about an axis (R)
//   slide    in time (G G): what each joint did there happens `shift` frames later, its path kept
//   twist    each joint turned about an axis (the twist ring): a Field that turns and holds its place, by its own turn
//   turn     the same about the view's axis or one chosen (R on bones in pose mode)
//   smear    the motion slid along its own path at the grip: what each joint did there happens earlier or later
//
// A tool: begin(grip) -> session; a session: field(drag) -> Field, and `adds` when each step adds to the last.
//   grip     { data, joint, f: the frame gripped, at: the point gripped in the world, places: each joint's place at each
//            frame in the world, brush (proportional.js), arm }
//   drag     { total, step: the pointer's world move since the press and since the last step; grip: the brush gripped
//            under the pointer before this step, on the Clip as it is now; scale: factor and along (a change kept to an
//            axis or plane); rotate and twist: angle and a unit axis; slide: shift in frames }
const GRID = 0.1;
const sub = (a, b) => a.map((v, i) => v - b[i]), scale = (a, k) => a.map((v) => v * k), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// a Field of each joint the brush reaches moved by moveAt(joint, t, its weight at t) (and turned by turnAt): its window
// the frames it moves and one more each side, open where that passes the Clip's ends; keys at `at` (with Temporal Editing
// off, the frame shown, keyed alone, the window's ends its neighbouring keys)
function field({ data: { fps }, places, brush }, moveAt, at = [], turnAt = null) {
  if (!brush.span) return null;
  const last = places.length - 1, t0 = brush.span[0] > 0 ? (brush.span[0] - 1) / fps : -Infinity, t1 = brush.span[1] < last ? (brush.span[1] + 1) / fps : Infinity;
  const weightAt = (w, t) => w(Math.max(0, Math.min(last, t * fps)));
  const joints = brush.joints.map(({ joint, w }) => ({ joint, move: (t) => moveAt(joint, t, weightAt(w, t)), ...(turnAt && { turn: (t) => turnAt(joint, t, weightAt(w, t)) }) }));
  return { window: [t0, t1], at: at.length || !brush.keyed ? at : [brush.f / fps], joints, holds: brush.holds };
}
// a joint's place at a time (linear between frames), and its velocity at a frame
const placeAt = ({ places, data: { fps } }, joint, t) => { const x = Math.max(0, Math.min(places.length - 1, t * fps)), i = Math.min(places.length - 2, Math.floor(x)), u = x - i; return places[i][joint].map((v, e) => v + (places[i + 1][joint][e] - v) * u); };
const velocityAt = ({ places, data: { fps } }, joint, f) => { const a = Math.max(0, f - 1), b = Math.min(places.length - 1, f + 1); return scale(sub(places[b][joint], places[a][joint]), fps / Math.max(1, b - a)); };
const timeOf = (grip) => grip.f / grip.data.fps;
const by = (d) => (_, __, w) => scale(d, w);
// (a change of each place by its offset from the point gripped)
const about = (grip, change) => field(grip, (j, s, w) => scale(change(sub(placeAt(grip, j, s), grip.at)), w), [timeOf(grip)]);
// (each place taken from `shift(w)` seconds before)
const slid = (grip, shift, at) => field(grip, (j, t, w) => sub(placeAt(grip, j, t - shift(w)), placeAt(grip, j, t)), at);

const point = { begin: (grip) => ({ field: ({ total }) => field(grip, by(total), [timeOf(grip)]) }) };
export const TOOLS = {
  point,
  grab: point,
  // (a velocity change v about the point: a move of v times the time from it)
  handle: { begin: (grip) => ({ field: ({ total }) => {
    const t = timeOf(grip), v = scale(total, grip.arm.side / grip.arm.span);
    return field(grip, (_, s, w) => scale(v, (s - t) * w), [t]);
  } }) },
  scale: { begin: (grip) => ({ field: ({ factor, along = (d) => d }) => about(grip, (d) => along(scale(d, factor - 1))) }) },
  rotate: { begin: (grip) => ({ field: ({ angle, axis }) => about(grip, (d) => sub(turnAbout(d, axis, angle), d)) }) },
  slide: { begin: (grip) => ({ field: ({ shift }) => slid(grip, (w) => (shift * w) / grip.data.fps, [timeOf(grip)]) }) },
  twist: { turns: true, own: true, begin: (grip) => ({ field: ({ angle, axis }) => field(grip, () => [0, 0, 0], [timeOf(grip)], (_, __, w) => scale(axis, angle * w)) }) },
  get turn() { return TOOLS.twist; },
  move: { adds: true, begin: () => ({ field: ({ step, grip }) => field(grip, by(step)) }) },
  // (the pointer's step along the path at the grip, in seconds of it: each time takes the place of one that much before)
  smear: { adds: true, begin: () => ({ field: ({ step, grip }) => {
    const v = velocityAt(grip, grip.joint, grip.f), speed = dot(v, v); if (speed < 1e-6) return null;
    const shift = dot(step, v) / speed;
    return slid(grip, (w) => shift * w);
  } }) },
};
// (v turned by an angle about a unit axis: Rodrigues)
const turnAbout = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), kv = dot(k, v), x = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]; return v.map((e, i) => e * c + x[i] * s + k[i] * kv * (1 - c)); };
// (the tools a gesture on the curve itself takes, not on a control point or handle)
export const BRUSHES = ['grab', 'move', 'smear'];
