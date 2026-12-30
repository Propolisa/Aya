// Where each of a Character's props is this frame (contracts.js Prop), engine-neutral, for every engine to draw: held by
// a bone, by a thing in the scene or standing in the world. A prop's place: { at, turn ([w, x, y, z]), scale } in the
// engine's axes, as worldPose gives bones, and a tube's or line's points in the world.
// bones: { names, joints, rotations } where the model draws each bone; part(name), a finger bone by its hands part name
// (RightIndex1 to LeftPinky3) as the model has it, else its wrist's; thingOf(id), a thing's { at, turn } by the id a
// ray's hit named it by ("<character>:<prop id>"), one of these props this frame else the engine's
const PATHS = new Set(['tube', 'line']), HAND_PART = /^(Right|Left)(Thumb|Index|Middle|Ring|Pinky)[123]$/;
const NONE = { at: [0, 0, 0], turn: [0, 0, 0, 1] }, ORIGIN = [0, 0, 0], SCALE = [1, 1, 1];

function qmul(a, b) {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
// v turned by q [x, y, z, w], then moved by `at`
function placed(q, v, at) {
  const x = q[0], y = q[1], z = q[2], w = q[3], tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty + at[0], v[1] + w * ty + z * tx - x * tz + at[1], v[2] + w * tz + x * ty - y * tx + at[2]];
}
function unitWay(from, to) {
  const x = to[0] - from[0], y = to[1] - from[1], z = to[2] - from[2], n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
}
// (the least turn [x, y, z, w] taking the unit way a to b)
function arc(a, b) {
  const d = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2], x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0], n = Math.hypot(x, y, z, d) || 1;
  return [x / n, y / n, z / n, d / n];
}

// a bone's frame { at, turn }, a finger's as the model has it else its wrist's, or the world's
function frameOf(bones, part, bone) {
  const i = bone ? bones.names.indexOf(bone) : -1;
  if (i >= 0) return { at: bones.joints[i], turn: bones.rotations[i] };
  const side = bone ? HAND_PART.exec(bone) : null;
  return side ? part(bone) ?? frameOf(bones, part, `${side[1]}Wrist`) : NONE;
}
// a point of a prop: in its own frame, or { bone, at } in a bone's
function pointOf(bones, part, own, v) {
  if (Array.isArray(v)) return placed(own.turn, v, own.at);
  const f = frameOf(bones, part, v.bone);
  return placed(f.turn, v.at, f.at);
}

export function placedProps(props = [], bones, part = () => null, thingOf = () => null) {
  const out = [], byId = new Map();
  // (those held by a thing after the rest, so each follows its thing as it is placed now)
  for (let held = 0; held < 2; held++)
    for (let i = 0; i < props.length; i++) {
      const prop = props[i];
      if ((prop.on != null) !== (held === 1)) continue;
      const key = prop.id ?? i, place = placeOf(prop, bones, part, held ? byId.get(String(prop.on).slice(String(prop.on).indexOf(':') + 1)) ?? thingOf(prop.on) : null);
      byId.set(String(key), place);
      const turn = place.turn;
      out.push({ key, prop, points: place.points, scale: place.scale, at: place.at, turn: [turn[3], turn[0], turn[1], turn[2]] });
    }
  return out;
}

// a prop's place { at, turn [x, y, z, w], scale, points }, held by `thing` where given
function placeOf(prop, bones, part, thing) {
  const own = thing || frameOf(bones, part, prop.bone);
  let points = null;
  if (PATHS.has(prop.asset)) {
    const given = prop.points ?? [];
    points = [];
    for (let k = 0; k < given.length; k++) points.push(pointOf(bones, part, own, given[k]));
  }
  // (a piece laid by two points: its `along` from the first toward the second, turned the least from how its bone holds it)
  if (prop.asset === 'piece' && prop.along && prop.points?.length === 2) {
    const p = pointOf(bones, part, own, prop.points[0]), q = pointOf(bones, part, own, prop.points[1]), t = own.turn;
    const way = placed([-t[0], -t[1], -t[2], t[3]], unitWay(p, q), ORIGIN), turn = qmul(t, arc(unitWay(prop.along[0], prop.along[1]), way)), from = placed(turn, prop.along[0], ORIGIN);
    return { at: [p[0] - from[0], p[1] - from[1], p[2] - from[2]], turn, scale: SCALE, points };
  }
  const r = prop.rotation;
  return { at: placed(own.turn, prop.at ?? ORIGIN, own.at), turn: r ? qmul(own.turn, [r[1], r[2], r[3], r[0]]) : own.turn, scale: prop.scale ?? SCALE, points };
}
