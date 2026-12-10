// Floor marker sheets: each printed sheet carries one ArUco marker (OpenCV's DICT_4X4 codes, so any ArUco tool reads
// them), its number one more than its id. Found in a grey picture by adaptive threshold, the dark outlines that close a
// four-sided shape, their 6 by 6 cells read through the shape's perspective, and the corners refined to a fraction of a
// pixel from straight lines fitted along the marker's edges.

// the marker's printed side (m), its cells across (a black border round 4 by 4 bits), and the most sheets
export const SIDE = 0.16, CELLS = 6, SHEETS = 8;
// DICT_4X4_50's first codes, two bytes each, bits row by row from the top left, 1 white (OpenCV, BSD 3-clause)
const CODES = [[181, 50], [15, 154], [51, 45], [153, 70], [84, 158], [121, 205], [158, 46], [196, 242]];
const bitsOf = ([a, b]) => Array.from({ length: 16 }, (_, i) => ((i < 8 ? a : b) >> (7 - (i % 8))) & 1);
const turned = (bits) => bits.map((_, i) => bits[(3 - (i % 4)) * 4 + Math.floor(i / 4)]);
// each id's bits as seen turned 0 to 3 quarter turns clockwise
const TURNS = CODES.map((code) => { const all = [bitsOf(code)]; for (let r = 1; r < 4; r++) all.push(turned(all[r - 1])); return all; });

// a sheet's marker as its 6 by 6 cells, row by row, 1 white
export const cellsOf = (id) => {
  const bits = bitsOf(CODES[id]);
  return Array.from({ length: CELLS * CELLS }, (_, i) => { const r = Math.floor(i / CELLS) - 1, c = (i % CELLS) - 1; return r < 0 || c < 0 || r > 3 || c > 3 ? 0 : bits[r * 4 + c]; });
};
// the marker's corners on its sheet (m), clockwise from its top left as printed
export const CORNERS = [[0, 0], [SIDE, 0], [SIDE, SIDE], [0, SIDE]];

// (the least side a marker needs to be read, and the least outline worth a look, px)
const LEAST = 18, SMALL = 8;
const cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const area = (poly) => Math.abs(poly.reduce((s, p, i) => s + cross2([0, 0], p, poly[(i + 1) % poly.length]), 0)) / 2;

// The markers in a grey picture (one byte a pixel, `width` across): each { id, corners: [[x, y] px] clockwise from the
// printed top left }
export function detectMarkers(grey, width, height) {
  const found = new Map();
  const integral = integralOf(grey, width, height);
  for (const radius of [Math.max(4, Math.round(Math.min(width, height) / 90)), Math.max(10, Math.round(Math.min(width, height) / 25))]) {
    for (const quad of quadsOf(grey, integral, width, height, radius)) {
      const side = Math.min(...quad.map((p, i) => Math.hypot(p[0] - quad[(i + 1) % 4][0], p[1] - quad[(i + 1) % 4][1])));
      if (side < LEAST) continue;
      const read = decoded(grey, width, height, quad);
      if (!read || found.has(read.id)) continue;
      const corners = refinedCorners(grey, width, height, read.corners);
      found.set(read.id, { id: read.id, corners });
    }
  }
  return [...found.values()];
}

function integralOf(grey, w, h) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += grey[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  return I;
}
// dark outlines (darker than their surroundings' mean) labelled, each that closes a convex four-sided shape as its corners
function quadsOf(grey, I, w, h, r) {
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), n = (x1 - x0) * (y1 - y0);
      const mean = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / n;
      dark[y * w + x] = grey[y * w + x] < mean - Math.max(5, mean * 0.06) ? 1 : 0;
    }
  }
  const label = new Int32Array(w * h), stack = new Int32Array(w * h), quads = [];
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (!dark[start] || label[start]) continue;
    next++; let top = 0, count = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    const ends = [];
    stack[top++] = start; label[start] = next;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w; count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      const l = x > 0 && dark[i - 1], r = x < w - 1 && dark[i + 1], u = y > 0 && dark[i - w], d = y < h - 1 && dark[i + w];
      if (l && !label[i - 1]) { label[i - 1] = next; stack[top++] = i - 1; }
      if (r && !label[i + 1]) { label[i + 1] = next; stack[top++] = i + 1; }
      if (u && !label[i - w]) { label[i - w] = next; stack[top++] = i - w; }
      if (d && !label[i + w]) { label[i + w] = next; stack[top++] = i + w; }
      if (!(l && r && u && d) && ends.length < 20000) ends.push([x + 0.5, y + 0.5]);
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < SMALL || bh < SMALL || count < 2 * SMALL || bw > w * 0.9 || bh > h * 0.9 || minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1) continue;
    const hull = hullOf(ends), quad = hull.length >= 4 && quadOf(hull);
    if (quad && area(quad) > 0.9 * area(hull)) quads.push(quad);
  }
  return quads;
}
function hullOf(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), lower = [], upper = [];
  for (const q of p) { while (lower.length > 1 && cross2(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length > 1 && cross2(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
// the four hull points that span it best: the farthest from the middle, the farthest from that, and the farthest
// either side of the line through them; in order round the hull, turning as the picture's x and y do
function quadOf(hull) {
  const c = [0, 1].map((a) => hull.reduce((s, p) => s + p[a], 0) / hull.length), far = (from) => hull.reduce((b, p) => (Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(b[0] - from[0], b[1] - from[1]) ? p : b));
  const a = far(c), b = far(a), side = hull.map((p) => cross2(a, b, p));
  const i = side.indexOf(Math.max(...side)), j = side.indexOf(Math.min(...side));
  if (side[i] <= 0 || side[j] >= 0) return null;
  const quad = [a, hull[j], b, hull[i]];
  return cross2(quad[0], quad[1], quad[3]) > 0 ? quad : [quad[0], quad[3], quad[2], quad[1]];
}

// the plane's point (u, v) in 0 to 1 across a quad, through its perspective
function homography(quad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / d, hh = (dx1 * sy - sx * dy1) / d;
  const H = [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh];
  return (u, v) => { const z = H[6] * u + H[7] * v + 1; return [(H[0] * u + H[1] * v + H[2]) / z, (H[3] * u + H[4] * v + H[5]) / z]; };
}
const sample = (grey, w, h, x, y) => {
  x -= 0.5; y -= 0.5;
  const x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(h - 2, Math.floor(y))), fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0)), i = y0 * w + x0;
  return (grey[i] * (1 - fx) + grey[i + 1] * fx) * (1 - fy) + (grey[i + w] * (1 - fx) + grey[i + w + 1] * fx) * fy;
};
// each cell's mean grey through the quad
function cellsIn(grey, w, h, quad) {
  const at = homography(quad), values = [];
  for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
    let s = 0;
    for (const a of [0.3, 0.5, 0.7]) for (const b of [0.3, 0.5, 0.7]) { const [x, y] = at((c + a) / CELLS, (r + b) / CELLS); s += sample(grey, w, h, x, y); }
    values.push(s / 9);
  }
  return values;
}
// the split between dark and light cells that parts them best (Otsu)
function split(values) {
  const sorted = [...values].sort((a, b) => a - b);
  let best = -1, at = (sorted[0] + sorted.at(-1)) / 2;
  for (let i = 1; i < sorted.length; i++) {
    const lo = sorted.slice(0, i), hi = sorted.slice(i), m = (l) => l.reduce((s, v) => s + v, 0) / l.length, score = lo.length * hi.length * (m(hi) - m(lo)) ** 2;
    if (score > best) { best = score; at = (sorted[i - 1] + sorted[i]) / 2; }
  }
  return sorted.at(-1) - sorted[0] > 30 ? at : null;
}
const isBorder = (i) => { const r = Math.floor(i / CELLS), c = i % CELLS; return r === 0 || c === 0 || r === CELLS - 1 || c === CELLS - 1; };
// the quad's id and its corners from the printed top left, or null: a dark border round bits that match an id turned
// some quarter turns within one bit
function decoded(grey, w, h, quad) {
  const values = cellsIn(grey, w, h, quad), at = split(values);
  if (at === null || values.filter((v, i) => isBorder(i) && v > at).length > 1) return null;
  const bits = [];
  for (let r = 1; r < 5; r++) for (let c = 1; c < 5; c++) bits.push(values[r * CELLS + c] > at ? 1 : 0);
  for (const [id, turns] of TURNS.entries()) for (const [t, code] of turns.entries()) {
    if (code.reduce((n, b, i) => n + (b !== bits[i]), 0) <= 1) return { id, corners: [0, 1, 2, 3].map((i) => quad[(i + t) % 4]) };
  }
  return null;
}
// each corner where the lines fitted through the strongest change in grey across each edge meet
function refinedCorners(grey, w, h, corners) {
  const lines = corners.map((a, i) => {
    const b = corners[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
    const reach = Math.max(2, len / CELLS / 3), n2 = Math.min(40, Math.max(8, Math.round(len / 3))), points = [];
    for (let s = 1; s < n2; s++) {
      const t = 0.12 + 0.76 * s / n2, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], profile = [];
      for (let o = -reach - 0.5; o <= reach + 0.5 + 1e-9; o += 0.25) {
        let g = 0;
        for (const along of [-0.6, 0, 0.6]) g += sample(grey, w, h, p[0] + n[0] * o + d[0] * along, p[1] + n[1] * o + d[1] * along);
        profile.push(g / 3);
      }
      // (n points into the marker: its edge is light outside to dark in, unlike the paper's own edge beyond it)
      const gradient = profile.map((_, i) => (i < 2 || i > profile.length - 3 ? 0 : Math.max(0, profile[i - 2] - profile[i + 2])));
      const k = gradient.indexOf(Math.max(...gradient));
      if (k < 3 || k > profile.length - 4) continue;
      const g0 = gradient[k - 1], g1 = gradient[k], g2 = gradient[k + 1], shift = g0 - 2 * g1 + g2 ? 0.5 * (g0 - g2) / (g0 - 2 * g1 + g2) : 0;
      const o = -reach - 0.5 + (k + Math.max(-0.5, Math.min(0.5, shift))) * 0.25;
      points.push([p[0] + n[0] * o, p[1] + n[1] * o]);
    }
    if (points.length < 4) return null;
    // (fitted again without the points the first line leaves farthest, a stray texel or a nick in the print)
    const first = lineThrough(points), off = (q) => Math.abs((q[0] - first.at[0]) * first.way[1] - (q[1] - first.at[1]) * first.way[0]);
    const kept = points.filter((q) => off(q) < 0.6);
    return kept.length >= 4 ? lineThrough(kept) : first;
  });
  const cell = Math.min(...corners.map((a, i) => Math.hypot(corners[(i + 1) % 4][0] - a[0], corners[(i + 1) % 4][1] - a[1]))) / CELLS;
  return corners.map((c, i) => {
    const p = lines[(i + 3) % 4] && lines[i] && meet(lines[(i + 3) % 4], lines[i]);
    return p && Math.hypot(p[0] - c[0], p[1] - c[1]) < Math.max(4, cell / 2) ? p : c;
  });
}
// the line through points (a point on it and its way), least squares
function lineThrough(points) {
  const m = [0, 1].map((a) => points.reduce((s, p) => s + p[a], 0) / points.length);
  let xx = 0, xy = 0, yy = 0;
  for (const [x, y] of points) { xx += (x - m[0]) ** 2; xy += (x - m[0]) * (y - m[1]); yy += (y - m[1]) ** 2; }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  return { at: m, way: [Math.cos(angle), Math.sin(angle)] };
}
function meet(a, b) {
  const d = a.way[0] * b.way[1] - a.way[1] * b.way[0]; if (Math.abs(d) < 1e-9) return null;
  const t = ((b.at[0] - a.at[0]) * b.way[1] - (b.at[1] - a.at[1]) * b.way[0]) / d;
  return [a.at[0] + a.way[0] * t, a.at[1] + a.way[1] * t];
}
