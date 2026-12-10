// How Play lays out its view for more than one player, as local co-op games do: one camera standing back to frame them
// all, or the screen split into a viewport each.

// (m around each Character kept in view: its body and a little room)
const MARGIN = 0.8;

export const middleOf = (points) => [0, 1, 2].map((k) => points.reduce((a, p) => a + p[k], 0) / points.length);

// the distance a camera with a `fov` (rad, vertical) on a view `aspect` wide stands back to keep every point within
// MARGIN m of view, looking at `middle`
export function framing(points, middle, fov, aspect = 1) {
  const spread = Math.max(...points.map((p) => Math.hypot(p[0] - middle[0], p[2] - middle[2]))) + MARGIN;
  return spread / Math.tan(Math.atan(Math.tan(fov / 2) * Math.min(1, aspect)));
}

// each camera's viewport as [x, y, width, height] (0 to 1, from the bottom left), the lead's first: side by side
// (vertical), one over the other with the lead on top (horizontal), or the whole view (shared)
export function splitViewports(n, mode) {
  if (n < 2 || mode === 'shared') return Array.from({ length: n }, () => [0, 0, 1, 1]);
  return Array.from({ length: n }, (_, i) => (mode === 'vertical' ? [i / n, 0, 1 / n, 1] : [0, 1 - (i + 1) / n, 1, 1 / n]));
}
