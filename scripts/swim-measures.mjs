// The measures of a swimming body shared by the swim exam and the swim course: from its joints each frame, its frame
// (up the spine, across the hips), its roll and pitch speed, its heading's turn and how fast its attitude changes.
export function measures(FPS) {
  const DEG = 180 / Math.PI;
  const sub = (a, b) => a.map((v, k) => v - b[k]), norm = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / (norm(a) || 1));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
  const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };

  // the body's frame from its joints (up the spine, across the hips), and from frame to frame its roll and pitch speed
  // (the turn about level axes, deg/s) and its heading's turn (deg/s)
  function bodyFrames(joints, names) {
    const [hips, chest, left, right] = ['Hips', 'Chest', 'LeftHip', 'RightHip'].map((n) => names.indexOf(n));
    return joints.map((j) => { const up = unit(sub(j[chest], j[hips])), side0 = sub(j[right], j[left]), side = unit(sub(side0, up.map((v) => v * dot(side0, up)))); return { up, side, ahead: cross(side, up) }; });
  }
  function turns(frames) {
    const wobble = [], turn = [], tilt = frames.map((f) => Math.acos(Math.max(-1, Math.min(1, f.up[1]))) * DEG), half = FPS >> 2;
    const held = tilt.map((_, i) => { const lo = Math.max(0, i - half), hi = Math.min(tilt.length, i + half + 1); return tilt.slice(lo, hi).reduce((a, v) => a + v, 0) / (hi - lo); });
    const attitude = held.slice(1).map((v, i) => Math.abs(v - held[i]) * FPS);
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1], b = frames[i];
      // (the small turn from a to b as a vector: half the sum of each axis crossed with its next, per frame)
      const w = [0, 1, 2].map((k) => (cross(a.up, b.up)[k] + cross(a.side, b.side)[k] + cross(a.ahead, b.ahead)[k]) / 2 * FPS);
      wobble.push(Math.hypot(w[0], w[2]) * DEG); turn.push(Math.abs(w[1]) * DEG);
    }
    return { wobble, turn, attitude };
  }
  return { sub, norm, unit, cross, dot, q, bodyFrames, turns };
}
