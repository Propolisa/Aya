// Two runs of one scenario compared frame by frame: the largest difference in root (m), heading (rad) and joint turns
// (quaternion components), and the first frame whose events or state differ. Within TOLERANCE they are equivalent.
export const TOLERANCE = { root: 1e-4, heading: 1e-4, pose: 1e-3 };

export function compare(a, b) {
  const most = { root: 0, heading: 0, pose: 0 }, first = { root: -1, heading: -1, pose: -1, events: -1, state: -1 };
  const n = Math.min(a.frames.length, b.frames.length);
  for (let f = 0; f < n; f++) {
    const x = a.frames[f], y = b.frames[f];
    x.numbers.forEach((v, k) => {
      const part = k < 3 ? 'root' : k === 3 ? 'heading' : 'pose', d = Math.abs(v - y.numbers[k]);
      if (!(d <= most[part])) { most[part] = Number.isNaN(d) ? Infinity : d; }
      if (!(d <= TOLERANCE[part]) && first[part] < 0) first[part] = f;
    });
    for (const k of ['events', 'state']) if (x[k] !== y[k] && first[k] < 0) first[k] = f;
  }
  const equivalent = a.frames.length === b.frames.length && Object.values(first).every((f) => f < 0);
  return { equivalent, frames: n, most, first };
}
