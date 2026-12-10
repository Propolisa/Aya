// The convex hull of the 2D points (flat [x, y, ...]) that pass `keep`, counter-clockwise (Andrew's monotone chain)
export function hullOf(coords, keep = () => true) {
  const p = [];
  for (let i = 0; i < coords.length / 2; i++) if (keep(i)) p.push([coords[2 * i], coords[2 * i + 1]]);
  if (p.length < 3) return p;
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) { while (out.length >= 2 && cross(out.at(-2), out.at(-1), q) <= 0) out.pop(); out.push(q); }
    return out.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}
