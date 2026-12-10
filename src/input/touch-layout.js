// The touch widgets placed against the Play area's size: sized for thumbs by its shorter side, the stick at the bottom
// left and the buttons by the big one at the bottom right. Where they do not fit apart, they are arranged another way
// (a column, a row, above the stick), then made smaller, until none overlaps another, the overlay text at the top left
// or the area's edge.
const SIZE = { gap: [0.03, 6, 22], stick: [0.34, 84, 150], primary: [0.21, 54, 92], button: [0.15, 44, 68] };
// (the overlay text at the top left: its share of the width, and the height of its lines)
const TEXT = { width: 0.7, height: 76, left: 12 };
// (the area's top right corner, where a drag splits the area and a maximized one shows its way back; the corner and top
// buttons sit in a row below it)
const CORNER = 24;
const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

const box = (x, y, size) => ({ x, y, size });
const apart = (a, b, g) => a.x + a.size + g <= b.x || b.x + b.size + g <= a.x || a.y + a.size + g <= b.y || b.y + b.size + g <= a.y;
const clear = (r, t) => r.x >= t.x + t.w || r.y >= t.y + t.h;

// the buttons by the big one, [secondary, tertiary, use, extra]: beside it, above it and between them (extra beside that),
// in a column over it with use and extra beside it, in a row beside it with use and extra over it, or a column over the stick
const beside = (p, b, g, k = 1) => box(p.x - k * (g + b), p.y + p.size - b, b), over = (p, b, g, k = 1) => box(p.x + (p.size - b) / 2, p.y - k * (g + b), b);
const ARRANGEMENTS = {
  around: ({ p, b, g }) => [beside(p, b, g), over(p, b, g), box(p.x - g - b, p.y - g - b, b), box(p.x - 2 * (g + b), p.y - g - b, b)],
  column: ({ p, b, g }) => [over(p, b, g), over(p, b, g, 2), beside(p, b, g), box(p.x - g - b, p.y - g - b, b)],
  row: ({ p, b, g }) => [beside(p, b, g), beside(p, b, g, 2), over(p, b, g), box(p.x - g - b, p.y - g - b, b)],
};

function arrange(w, h, k, way) {
  const [g, s, pSize, b] = ['gap', 'stick', 'primary', 'button'].map((n) => { const [f, lo, hi] = SIZE[n]; return Math.min(hi, Math.max(lo, f * Math.min(w, h))) * (n === 'gap' ? 1 : k); });
  const stick = box(g, h - g - s, s), raised = way === 'stacked';
  const p = box(w - g - pSize, raised ? stick.y - g - pSize : h - g - pSize, pSize);
  const [secondary, tertiary, use, extra] = ARRANGEMENTS[raised ? 'column' : way]({ p, b, g });
  const text = { x: 0, y: 0, w: TEXT.left + TEXT.width * w, h: TEXT.height }, y = clear(box(w - 2 * (g + b), CORNER + g, b), text) ? CORNER + g : TEXT.height + g;
  return { gap: g, widgets: { stick, primary: p, secondary, tertiary, use, extra, corner: box(w - g - b, y, b), top: box(w - 2 * (g + b), y, b) }, text };
}
const fits = ({ gap, widgets, text }, w, h, used) => {
  const all = Object.entries(widgets).filter(([name]) => !used || used.includes(name)).map(([, r]) => r);
  return all.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.size <= w && r.y + r.size <= h)
    && all.every((r, i) => all.slice(i + 1).every((o) => apart(r, o, gap / 2)))
    && all.every((r) => clear(r, text));
};

// { gap, widgets: { stick, primary, secondary, tertiary, use, extra, corner, top }: each { x, y, size } in px from the area's top left }
// (`used`: the widgets shown, the others left out of the fit; all when not given)
export function touchLayout(w, h, used) {
  let last;
  for (const k of SCALES) for (const way of ['around', 'column', 'row', 'stacked']) if (fits((last = arrange(w, h, k, way)), w, h, used)) return last;
  return last;
}
