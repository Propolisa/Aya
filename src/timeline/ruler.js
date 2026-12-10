// A timeline's ruler, as Blender's View2D grid: ticks at the least step of time that leaves room for their labels.
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

// The step between ticks at a zoom in px per second, at least gap px apart.
export const tickStep = (zoom, gap) => STEPS.find((s) => s * zoom >= gap) ?? STEPS.at(-1);

// How fast (px/s) a drag at x across a view `width` px wide pans it, as video editors pan near their edges: not at all
// inside, rising over the edge zone (a share of the width) to `most` at the edge and past it; below 0 at the left.
export function edgePan(x, width, { zone = 0.1, most = width } = {}) {
  const band = zone * width, depth = (d) => Math.min(1, Math.max(0, d / band)) ** 2;
  return most * (depth(x - (width - band)) - depth(band - x));
}

// The times of the ticks from t0 to t1, none before 0.
export function ticks(t0, t1, step) {
  const first = Math.max(0, Math.ceil(t0 / step)), last = Math.floor(t1 / step);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * step);
}

// m:ss, with tenths when asked.
export function clock(t, tenths = true) {
  const d = tenths ? 1 : 0, r = Math.round(t * 10 ** d) / 10 ** d, m = Math.floor(r / 60), s = (r - m * 60).toFixed(d);
  return `${m}:${s.padStart(d ? 4 : 2, '0')}`;
}

// A tick's label: tenths only where ticks are under a second apart, so neighbouring labels always differ.
export const tickLabel = (t, step) => clock(t, step < 1);
