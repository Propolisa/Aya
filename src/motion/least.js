// The least of a convex function along a segment `span` m long (a box's distance along a capsule's is one), and where on
// [0, 1], found by thirds until WIDTH m wide, so a long segment's point is found as closely as a short one's. Lengths
// within WIDTH are as near as each other.
export const WIDTH = 1e-6;

export function least(f, span) {
  let lo = 0, hi = 1;
  while ((hi - lo) * span > WIDTH) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (f(a) < f(b)) hi = b; else lo = a; }
  const t = (lo + hi) / 2; return [f(t), t];
}
