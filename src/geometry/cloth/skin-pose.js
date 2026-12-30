// A mesh's skin made from a retargeted pose, the same in every engine: each skin joint's bind-to-world matrix (16,
// column-major) as its model bone's world place and turn times the joint's bind, which a host's own skin gives once
// (bindsOf) at any pose. pose: flatPose's { places (x, y, z), turns (w, x, y, z) } a model bone each. boneOf: the model bone each skin joint moves with, -1 for a host's own (Babylon's last, the mesh itself),
// kept as the host drew it. mirror: the host's world is the pose's with x negated (an importer that mirrors glTF).

// the pose's bone k's world matrix, its first row negated when mirrored, into out
function boneMatrix(pose, k, mirror, out) {
  const p = pose.places, q = pose.turns, w = q[4 * k], x = q[4 * k + 1], y = q[4 * k + 2], z = q[4 * k + 3], s = mirror ? -1 : 1;
  out[0] = s * (1 - 2 * (y * y + z * z)); out[1] = 2 * (x * y + w * z); out[2] = 2 * (x * z - w * y); out[3] = 0;
  out[4] = s * 2 * (x * y - w * z); out[5] = 1 - 2 * (x * x + z * z); out[6] = 2 * (y * z + w * x); out[7] = 0;
  out[8] = s * 2 * (x * z + w * y); out[9] = 2 * (y * z - w * x); out[10] = 1 - 2 * (x * x + y * y); out[11] = 0;
  out[12] = s * p[3 * k]; out[13] = p[3 * k + 1]; out[14] = p[3 * k + 2]; out[15] = 1;
  return out;
}
// a times b's 4x4 at bo, into out at o (column-major)
function times(a, b, bo, out, o) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[o + 4 * c + r] = a[r] * b[bo + 4 * c] + a[4 + r] * b[bo + 4 * c + 1] + a[8 + r] * b[bo + 4 * c + 2] + a[12 + r] * b[bo + 4 * c + 3];
}
// the inverse of a turn and place (a mirror allowed): its 3x3 transposed, its place turned back
function rigidInverse(m, out) {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[4 * c + r] = m[4 * r + c];
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r] * m[12] + out[4 + r] * m[13] + out[8 + r] * m[14]);
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  return out;
}

// a flat pose of the bones named
export const posePlaces = (names) => ({ places: new Float64Array(3 * names.length), turns: new Float64Array(4 * names.length), names });
// the binding's pose() out ({ joints: [x, y, z][], rotations: [w, x, y, z][] }) into a flat pose of its bones
export function flatPose(out, pose) {
  for (let k = 0; 3 * k < pose.places.length; k++) {
    const p = out.joints[k], q = out.rotations[k];
    for (let e = 0; e < 3; e++) pose.places[3 * k + e] = p[e];
    for (let e = 0; e < 4; e++) pose.turns[4 * k + e] = q[e];
  }
  return pose;
}
export function bindsOf(pose, skin, boneOf, mirror = false) {
  const binds = Float64Array.from(skin), m = new Float64Array(16), inv = new Float64Array(16);
  for (let j = 0; j < boneOf.length; j++) {
    const k = boneOf[j];
    if (k >= 0) times(rigidInverse(boneMatrix(pose, k, mirror, m), inv), skin, 16 * j, binds, 16 * j);
  }
  return binds;
}
export function skinOfPose(pose, binds, boneOf, mirror = false, out = new Float64Array(binds.length)) {
  const m = new Float64Array(16);
  for (let j = 0; j < boneOf.length; j++) {
    const k = boneOf[j];
    if (k < 0) for (let e = 0; e < 16; e++) out[16 * j + e] = binds[16 * j + e];
    else times(boneMatrix(pose, k, mirror, m), binds, 16 * j, out, 16 * j);
  }
  return out;
}
// each skin joint's model bone: its own in the binding's names, else its nearest ancestor's (parentOf(name), '' at the
// top), -1 past the joints named
export function bonesOf(jointNames, names, parentOf, count = jointNames.length) {
  const at = (name) => { for (let n = name; n; n = parentOf(n)) { const k = names.indexOf(n); if (k >= 0) return k; } return -1; };
  return Array.from({ length: count }, (_, j) => (j < jointNames.length ? at(jointNames[j]) : -1));
}
