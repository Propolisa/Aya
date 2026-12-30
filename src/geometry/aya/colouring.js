// SPDX-License-Identifier: CC0-1.0
// A colouring read off places of a face and told as a complexion a person could have set: its skin where it is bare, its brows, lips, beard,
// iris and hair. Where the places and their colours come from is the caller's (creator/model-colours.js). What no person's skin, eye or hair comes near keeps its colour as it is.
import { compile, distanceOf } from '@propolisa/sdf';
import { EDGE, meetsAt, STATIONS } from './lips.js';
import { BROW_RUNS, browBand, browRise } from './brows.js';
import { BEARDED, beardAt, COLOURED, OF_AREA, overOf, sharesAt, spotsOf } from './areas.js';
import { BARE, bloodOf, COMPLEXION, IRIS_SHARE, IRIS_TURN, LIPS, linear, WHITES, melaninOf, PUPIL_SHARE, skinColour, toneOf, warmOf } from './complexion.js';
import { colourOf } from '../creator/hair-shade.js';
import { irisColourOf } from '../creator/iris.js';

// (a camera makes colours stronger than they are, as the room's own film does again: how much of their strength is a thing's own; and where Vibrancy starts for one made from a photo)
const STRANGE = 22, WHITE = 0.35, UNFILMED = 0.85, SOFTER = 0.4, TWO_TONED = 4, IRIS = 5.85; // (the last: how wide an iris is from its middle, millimetres, which is much the same in every grown person: a picture tells it no better)
const lit = (v) => { const u = v / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };
// (as an eye tells colours apart: CIE L, a and b of a linear colour)
const labOf = ([r, g, b]) => { const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
const hexOf = (c) => `#${c.map((v) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, '0')).join('')}`;
const middle = (l) => l.sort((a, b) => a - b)[l.length >> 1], usual = (colours) => [0, 1, 2].map((e) => middle(colours.map((c) => c[e])));
/** the numbers `keys` of a complexion whose colour, made(numbers), lies nearest `colour`, each held a little to where it starts: { set, off (how far apart they look) } */
export function nearest(colour, keys, made, { light = 1, hold = 8 } = {}) {
  const to = labOf(colour), far = (set) => { const c = labOf(made(set)); return Math.hypot(light * (c[0] - to[0]), c[1] - to[1], c[2] - to[2]); }, range = (k) => [COMPLEXION[k].low ?? 0, COMPLEXION[k].high ?? 1], cost = (set) => far(set) + hold * keys.reduce((s, k) => s + (k === keys[0] ? 0 : Math.abs(set[k] - COMPLEXION[k].at)), 0);
  let best = Object.fromEntries(keys.map((k) => [k, COMPLEXION[k].at])), least = Infinity; const tried = (set) => { const c = cost(set); if (c < least) { least = c; best = set; } };
  for (let step = 0.1; step > 0.004; step /= 2) for (let turn = 0; turn < 12; turn++) { const from = best, was = least; for (const k of keys) { const [lo, hi] = range(k); for (let v = -10; v <= 10; v++) tried({ ...from, [k]: Math.round(100 * Math.max(lo, Math.min(hi, from[k] + v * step))) / 100, ...(k !== keys[0] && { [keys[0]]: best[keys[0]] }) }); } if (least > was - 1e-6) break; }
  return { set: best, off: far(best) };
}
const share = (v) => Math.round(100 * Math.max(0, Math.min(1, v))) / 100, backTo = ([low, high], v) => share((v - low) / (high - low)), scanned = (off) => { let best = 0; for (let v = 0; v <= 100; v++) if (off(v / 100) < off(best)) best = v / 100; return best; }, lumaOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
// (a colour as the tone, warmth and flush a skin has it by, by Newton's way in how an eye tells colours, each held within what it may be)
const SKIN = [[0, 1.1], [-1, 2], [0, 1.45]], held = (v, [low, high]) => Math.max(low, Math.min(high, v)), madeOf = ([tone, warmth, flush]) => skinColour(melaninOf(tone), warmOf(warmth), bloodOf(flush)), apart = (a, b) => { const p = labOf(a), q = labOf(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
// (the numbers that solve rows of sums, by elimination)
function solved(rows, sums) {
  const n = rows.length, M = rows.map((r, i) => [...r, ...sums[i]]), wide = M[0].length; for (let i = 0; i < n; i++) { let top = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[top][i])) top = j; [M[i], M[top]] = [M[top], M[i]]; for (let j = 0; j < n; j++) { if (j === i) continue; const f = M[j][i] / M[i][i]; if (f) for (let k = i; k < wide; k++) M[j][k] -= f * M[i][k]; } } return M.map((r, i) => r.slice(n).map((v) => v / r[i]));
}
function skinTold(colour, from = [0.3, 0, 0.3]) {
  const to = labOf(colour); let at = from; for (let turn = 0; turn < 10; turn++) {
    const now = labOf(madeOf(at)), off = to.map((v, e) => v - now[e]), way = SKIN.map((range, k) => { const h = at[k] + 0.01 > range[1] ? -0.01 : 0.01, next = labOf(madeOf(at.map((v, i) => (i === k ? v + h : v)))); return next.map((v, e) => (v - now[e]) / h); }), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const step = solved(way.map((a, i) => way.map((b, j) => dot(a, b) + (i === j ? 0.5 : 0))), way.map((a) => [dot(a, off)])); at = at.map((v, k) => held(v + held(step[k][0], [-0.3, 0.3]), SKIN[k])); if (step.every(([s]) => Math.abs(s) < 0.002)) break;
  } return at;
}
// (a skin's own numbers from its colour in a picture, whose light is not known: how bright and what colour that may be, weighed against
// what measured people of eight groups have, each group alike (research/skin-tones). One picture leaves the tone unsure by some 0.15 either way: `between` says how far)
/** a picture's colour without what a camera adds to its strength, linear */
export const unfilmed = (c) => { const g = Math.cbrt(Math.max(1e-9, c[0] * c[1] * c[2])); return c.map((v) => g * (Math.max(1e-6, v) / g) ** UNFILMED); };
// (a photo shows a lit cheek brighter than its skin is, by BRIGHT more or less LIT of it; taken for no brighter, deep skins were read as light ones)
const BRIGHT = 0.5, LIT = 0.45, CAST = 0.12, PEOPLE = [[0.5, 0.2], [0.05, 0.35], [0.5, 0.2]];
export function skinLit(colour) {
  let all = 0; const sum = [0, 0, 0], likely = []; for (let t = 0; t < 1.001; t += 0.04) { let here = 0; for (let w = -1; w < 1.41; w += 0.12) for (let f = 0; f < 1.01; f += 0.1) { const r = madeOf([t, w, BARE * f]).map((v, e) => Math.log(Math.max(0.002, colour[e]) / v)), light = (r[0] + r[1] + r[2]) / 3, off = ((light - BRIGHT) / LIT) ** 2 + r.reduce((s, v) => s + ((v - light) / CAST) ** 2, 0) + [t, w, f].reduce((s, v, k) => s + ((v - PEOPLE[k][0]) / PEOPLE[k][1]) ** 2, 0), p = Math.exp(-off / 2); all += p; here += p; [t, w, f].forEach((v, k) => { sum[k] += p * v; }); } likely.push([t, here]); }
  const [tone, warmth, flush] = sum.map((v) => Math.round((100 * v) / all) / 100); 
  // (between which tones it lies, eight times in ten)
  const at = (share) => { let run = 0; for (const [t, p] of likely) { run += p; if (run >= share * all) return Math.round(100 * t) / 100; } return 1; }; return { tone, warmth, flush, between: [at(0.1), at(0.9)] };
}
// (the area whose skin is the body's too, as in a picture: a throat, an eye's socket or a brow under hair is often painted in shade)
const KNOWN_BY = 'cheeks';
/** a skin of areas as `places` { p, colour } of a face show it: its own tone, warmth and flush, what each area has over them on either side, and its beard's shadow, but where it is told to be `shaven`: { set, areas: { right, left } }, or null */
function skinIn(places, scene, lines, shaven = false) {
  const spots = spotsOf(scene), at = places.map(({ p, colour }) => ({ mm: p.map((v) => 1000 * v), colour })).map((q) => ({ ...q, shares: sharesAt(spots, q.mm) })).filter((q) => q.shares.reduce((a, b) => a + b, 0) > 0.75); if (at.length < 400 || !spots.length) return null;
  const own = (l) => { const told = l.map((q) => skinTold(q.colour)); return [1, 1, 1 / BARE].map((by, k) => by * middle(told.map((t) => t[k]))); };
  for (const q of at) { q.beard = beardAt(q.mm, lines); } const clear = at.filter((q) => q.beard < 0.05), known = clear.filter((q) => spots.some(({ key }, j) => key === KNOWN_BY && q.shares[j] > 0.5)), base = own(known.length > 40 ? known : clear.length > 200 ? clear : at).map((v, k) => held(v, [SKIN[k][0], 1])), bare = madeOf([base[0], base[1], BARE * base[2]]);
  // (a beard's shadow is as much of it as brings what grows it nearest the bare skin, more or less flushed; what is left is the area's own)
  const grown = at.filter((q) => q.beard > 0.6), left = (much, q) => BEARDED.map((v) => 1 - much * q.beard * (1 - v)), shade = !shaven && grown.length > 60 ? usual(grown.map((q) => q.colour)) : null, stubble = shade ? scanned((s) => Math.min(...[-0.1, 0, 0.1, 0.2, 0.3].map((f) => apart(shade, madeOf([base[0], base[1], BARE * base[2] + f]).map((v, e) => v * left(s, { beard: 0.75 })[e])) + 12 * Math.abs(f))) + 3 * s) : 0;
  const told = at.map((q) => skinTold(q.colour.map((v, e) => v / left(stubble, q)[e]), [base[0], base[1], BARE * base[2]])), over = told.map((t) => [t[0] - base[0], t[1] - base[1], t[2] - BARE * base[2]]), n = spots.length, natural = Object.fromEntries(spots.map(({ key }) => [key, overOf({ flush: base[2] }, key)])), [mx, eyeY, k] = [lines.mouth[3], lines.eyes[1], lines.eyes[3]]; // (what is far from a bare skin where hair may be painted, over the brows and at the temples, counts for less, and each time over what no area accounts for, such as a mark)
  const likely = at.map(({ mm, colour }) => (mm[1] > eyeY + 30 * k || Math.abs(mm[0] - mx) > 46 * k ? 1 / (1 + (apart(colour, bare) / 12) ** 4) : 1)); let weight = likely, sets = null;
  for (let turn = 0; turn < 5; turn++) {
    const rows = Array.from({ length: n }, () => new Float64Array(n)), sums = Array.from({ length: n }, () => [0, 0, 0]); at.forEach(({ shares }, i) => { for (let j = 0; j < n; j++) { const a = weight[i] * shares[j]; if (a < 1e-4) continue; for (let k = 0; k < n; k++) rows[j][k] += a * shares[k]; for (let c = 0; c < 3; c++) sums[j][c] += a * over[i][c]; } });
    rows.forEach((r, j) => (r[j] += 0.02 + (0.002 * at.length) / n)); sets = solved(rows.map((r) => [...r]), sums); weight = at.map(({ shares }, i) => { const now = [0, 1, 2].map((c) => held(told[i][c] - over[i][c] + shares.reduce((s, a, j) => s + a * sets[j][c], 0), SKIN[c])); return likely[i] / (1 + (apart(madeOf(now), madeOf(told[i])) / 5) ** 2); });
  }
  const areas = { right: {}, left: {} }; spots.forEach(({ key, side }, j) => { const set = Object.fromEntries(COLOURED.map((k) => [k, OF_AREA[k]]).map(([k, { low, high }], c) => [k, Math.round(100 * held(sets[j][c] - natural[key][c], [low, high])) / 100])); for (const s of side ? [side] : ['right', 'left']) areas[s][key] = set; });
  return { set: { tone: share(base[0]), warmth: Math.round(100 * base[1]) / 100, flush: share(base[2]), stubble }, areas };
}
const likely = (k) => Math.exp(-(((k + 6.5 - 17) / 7) ** 2));
// (its brows by how dark the skin over its eyes is painted: how high they sit, how they arch, how broad and how full they are)
function browsIn(places, eyes, mx, bare) {
  const k = Math.abs(eyes[0].at[0] - eyes[1].at[0]) / 60.7e-3, bins = Array.from({ length: 10 }, () => []), high = [6.5, 32], [from, to] = BROW_RUNS;
  for (const { p, colour } of places) { const e = eyes.reduce((a, b) => (Math.abs(b.at[0] - p[0]) < Math.abs(a.at[0] - p[0]) ? b : a)), t = ((1000 * (p[0] - e.at[0]) * Math.sign(e.at[0] - mx)) / k - from) / (to - from), up = (1000 * (p[1] - e.at[1])) / k; if (t >= 0 && t < 1 && up > high[0] && up < high[1]) bins[Math.floor(10 * t)].push([up, Math.max(0, Math.min(1, (0.85 - lumaOf(colour) / bare) / 0.55))]); }
  // (a brow is the dark band likeliest one by where it lies, down to half as dark: under it is the shade of the lid's crease)
  const runs = bins.map((l, i) => {
    const rows = Array.from({ length: high[1] - 6 }, (_, k) => l.filter(([u]) => Math.abs(u - k - 6.5) < 1)).map((r) => (r.length ? r.reduce((s, [, w]) => s + w, 0) / r.length : 0)), top = rows.reduce((b, w, k) => (w * likely(k) > rows[b] * likely(b) ? k : b), 0), full = rows[top]; let [a, b] = [top, top]; while (a > 0 && rows[a - 1] > 0.5 * full && rows[a - 1] < 1.15 * full) a--; while (b < rows.length - 1 && rows[b + 1] > 0.5 * full) b++;
    return { t: (i + 0.5) / 10, dark: full, at: (a + b) / 2 + 6.5, wide: b - a + 1, full, n: l.length };
  }).filter((r) => r.n > 8 && r.full > 0.12); if (runs.length < 5) return {};
  let best = null; for (let arch = 0; arch <= 20; arch++) for (let lift = 0; lift <= 20; lift++) { const off = runs.reduce((s, r) => s + r.dark * (browRise(r.t, lift / 20, arch / 20) - r.at) ** 2, 0); if (!best || off < best.off) best = { off, browLift: lift / 20, browArch: arch / 20 }; }
  const solid = middle(runs.map((r) => r.full)); return { browLift: best.browLift, browArch: best.browArch, browWide: scanned((v) => runs.reduce((s, r) => s + (browBand(r.t, v) - r.wide) ** 2, 0)), brows: share(0.1 + 0.9 * solid) };
}
// (the outline of its lips: laid flat, how like that lip each place is painted, and over and under the line they meet in the one unbroken line from corner to corner that takes in most of what is and least of what is not)
function lipsIn(places, lips) {
  const [wide, , , rise] = lips.slice(12), COLUMN = 0.5, ROW = 0.25, columns = 2 * Math.floor(wide / COLUMN) + 1, rows = 61, STEP = 3, along = (k, p) => 1000 * (lips[4 * k] * p[0] + lips[4 * k + 1] * p[1] + lips[4 * k + 2] * p[2]) - lips[4 * k + 3], placed = (i) => ((i - (columns >> 1)) * COLUMN) / wide;
  const all = places.map(({ p, colour }) => { const u = along(0, p), [, a, b] = labOf(colour); return { u, v: along(1, p) - meetsAt(Math.min(1, Math.abs(u) / wide), rise), pink: a - b }; }).filter((q) => Math.abs(q.u) < wide && Math.abs(q.v) < 18);
  const traced = (side) => {
    // (pink, redder than it is yellow, is what a lip is and the groove under a nose is not, flushed as that is; against its bare skin, and as pink as the lip itself is there, more so in its middle)
    const mine = all.filter((q) => side * q.v > 0), about = (l) => (l.length > 5 ? middle(l.map((q) => q.pink)) : null), bare = about(mine.filter((q) => side * q.v > 13 && side * q.v < 17 && Math.abs(q.u) < 0.8 * wide)), core = mine.filter((q) => side * q.v > 1.5 && side * q.v < 4.5), lipAt = Array.from({ length: columns }, (_, i) => { const u = Math.max(-0.65, Math.min(0.65, placed(i))) * wide; return about(core.filter((q) => Math.abs(q.u - u) < 2.5)); }); if (bare === null || lipAt.some((v) => v === null) || middle([...lipAt]) - bare < 3) return null;
    const sum = new Float32Array(columns * rows), n = new Uint16Array(columns * rows), like = new Float32Array(columns * rows); for (const { u, v, pink } of mine) { const i = Math.round(u / COLUMN) + (columns >> 1), j = Math.round((side * v) / ROW); if (i < 0 || i >= columns || j < 0 || j >= rows) continue; sum[i * rows + j] += Math.max(-0.5, Math.min(1.3, (pink - bare) / Math.max(2, lipAt[i] - bare))); n[i * rows + j]++; }
    for (let i = 0; i < columns; i++) { let last = 1; for (let j = 0; j < rows; j++) { const k = i * rows + j; if (n[k]) last = sum[k] / n[k]; like[k] = last; } }
    const best = Array.from({ length: columns }, () => new Float32Array(rows).fill(-1e9)), from = Array.from({ length: columns }, () => new Int16Array(rows)), corner = (i) => i === 0 || i === columns - 1;
    for (let i = 0; i < columns; i++) { let taken = 0; for (let j = 0; j < rows; j++) { const gain = corner(i) ? -j : taken; taken += (like[i * rows + j] - 0.5) * ROW; if (!i) { best[i][j] = gain; continue; } for (let d = -STEP; d <= STEP; d++) { const was = (best[i - 1][j + d] ?? -1e9) - 0.015 * d * d; if (was + gain > best[i][j]) { best[i][j] = was + gain; from[i][j] = j + d; } } } }
    let j = best[columns - 1].reduce((b, v, k, l) => (v > l[b] ? k : b), 0); const line = new Array(columns); for (let i = columns - 1; i >= 0; i--) { line[i] = j; j = from[i][j]; } const smooth = line.map((_, i) => { let s = 0, w = 0; for (let d = -4; d <= 4; d++) if (line[i + d] !== undefined) { s += (5 - Math.abs(d)) * line[i + d]; w += 5 - Math.abs(d); } return (s / w) * ROW; });
    // (how far it takes to go from a quarter to three quarters of the way, either side of that line: 1.44 of that is half of all a smooth edge takes)
    const soft = middle(line.map((q, i) => { const at = (k) => like[i * rows + Math.max(0, Math.min(rows - 1, k))]; let a = 0, b = 0; while (a < 16 && at(q + a) > 0.25) a++; while (b < 16 && at(q - b) < 0.75) b++; return (a + b) * ROW; }).filter((_, i) => Math.abs(placed(i)) < 0.6));
    return { soft, at: Array.from({ length: STATIONS }, (_, k) => { const t = (2 * k) / (STATIONS - 1) - 1, x = (t * wide) / COLUMN + (columns >> 1), i = Math.max(0, Math.min(columns - 2, Math.floor(x))); return Math.round(100 * (meetsAt(t, rise) + side * (smooth[i] + (x - i) * (smooth[i + 1] - smooth[i])))) / 100; }) };
  };
  const [over, under] = [traced(1), traced(-1)]; if (!over || !under) return {}; return { lipLine: { over: over.at, under: under.at }, lipOver: COMPLEXION.lipOver.at, lipUnder: COMPLEXION.lipUnder.at, lipBow: COMPLEXION.lipBow.at, lipEdge: backTo(EDGE, 1.44 * 0.5 * (over.soft + under.soft)) };
}
/** an iris found in an eye laid flat, `at(x, y)` its colour (linear) x mm out from the nose and y mm up from the middle of a ball `r` mm across its half, or null: the circle most lighter outside than in, by its sides, clear of the lids; as a complexion has it, or null */
export function irisIn(at, r, lift = 0.02) {
  const STEP = 0.2, H = Math.ceil((0.85 * r) / STEP), N = 2 * H + 1, light = new Float32Array(N * N).fill(-1), colours = new Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = at((i - H) * STEP, (j - H) * STEP); if (c) { colours[j * N + i] = c; light[j * N + i] = Math.sqrt(lumaOf(c)); } }
  const RAYS = Array.from({ length: 26 }, (_, k) => { const a = ((k % 13) / 12 - 0.62) * 1.25 + (k > 12 ? Math.PI : 0); return [Math.cos(a), Math.sin(a) * (k > 12 ? -1 : 1)]; }), ring = (x, y, q) => { let s = 0, n = 0; for (const [c, d] of RAYS) { const i = Math.round((x + q * c) / STEP) + H, j = Math.round((y + q * d) / STEP) + H, l = i >= 0 && j >= 0 && i < N && j < N ? light[j * N + i] : -1; if (l >= 0) { s += l; n++; } } return n > 15 ? s / n : null; };
  const edge = (x, y, q) => { const [a, b, c, d] = [0.84, 0.93, 1.07, 1.16].map((k) => ring(x, y, k * q)); return a === null || b === null || c === null || d === null ? -1 : c + d - a - b; }; let best = [-1]; const tried = (x, y, q) => { const e = edge(x, y, q); if (e > best[0]) best = [e, x, y, q]; };
  for (let x = -3; x <= 3; x += 0.5) for (let y = -3; y <= 3; y += 0.5) for (let q = 0.28 * r; q < 0.62 * r; q += 0.4) tried(x, y, q); if (best[0] < 0.08) return null; for (let step = 0.25; step > 0.05; step /= 2) for (let turn = 0; turn < 3; turn++) { const [, x, y, q] = best; for (const a of [-step, 0, step]) for (const b of [-step, 0, step]) for (const c of [-step, 0, step]) tried(x + a, y + b, q + c); }
  const [, x, y, q] = best, within = (from, to) => { const l = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const d = Math.hypot((i - H) * STEP - x, (j - H) * STEP - y); if (d >= from * q && d < to * q && (j - H) * STEP < y + 0.3 * q && colours[j * N + i]) l.push(colours[j * N + i]); } return l.sort((a, b) => lumaOf(a) - lumaOf(b)); };
  // (a pupil is where the light first rises from its middle, if it does; an iris its middle colour outside that, as it must be to show so through a cornea, which keeps half; and its white the brighter of what lies beside it)
  const rows = Array.from({ length: 24 }, (_, k) => ring(x, y, (0.12 + 0.026 * k) * q) ?? 0), rise = rows.reduce((b, v, k) => (k > 1 && k < 22 && rows[k + 1] - rows[k - 1] > b[0] ? [rows[k + 1] - rows[k - 1], k] : b), [0.045, null])[1], colour = usual(within(0.6, 0.88)).map((v) => 2 * v + lift), beside = within(1.15, 1.7), white = usual(beside.slice(Math.floor(0.55 * beside.length))), turned = (mm) => Math.max(-1, Math.min(1, (Math.asin(Math.max(-0.9, Math.min(0.9, mm / r))) * 180) / Math.PI / IRIS_TURN)), told = {};
  const { set, off } = nearest(colour, ['iris'], (c) => irisColourOf(c.iris), { light: 0.7 }); const yellow = (l) => (l.length ? labOf(usual(l))[2] : 0); Object.assign(told, set, { amber: share((yellow(within(0.42, 0.55)) - yellow(within(0.7, 0.88))) / 60), irisColour: off > 6 ? hexOf(colour) : null, irisWide: backTo(IRIS_SHARE, q / r), irisAside: Math.round(100 * turned(x)) / 100, irisUp: Math.round(100 * turned(y)) / 100 }, rise && { pupil: backTo(PUPIL_SHARE, 0.12 + 0.026 * rise) }, white && { whites: backTo(WHITES, (lumaOf(white) + 0.05) / WHITE) }); return told;
}
// (two sides as one: what both have between them, and what each has otherwise)
export function bothSides(right, left) {
  const [a, b] = [right ?? left ?? {}, left ?? right ?? {}], base = {}, sides = { right: {}, left: {} }; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const [p, q] = [a[k] ?? b[k], b[k] ?? a[k]], numbers = typeof p === 'number' && typeof q === 'number'; base[k] = numbers ? Math.round(50 * (p + q)) / 100 : p; if (numbers ? Math.abs(p - q) > 0.03 : p !== q) { sides.right[k] = p; sides.left[k] = q; } } return { base, sides: Object.keys(sides.right).length ? sides : null };
}
// (how dark a line runs along the edges of an eye's lids, beside the lid a little further up)
function lashLineIn(places, { at: [x, y, z, r], way }, { from, to, run }, { at: other }) {
  const up = [0, 1, 0].map((v, e) => (v - way[e] * way[1]) / Math.sqrt(1 - way[1] ** 2)), out = [x, y, z].map((v, e) => v - other[e]), lies = out.reduce((s, v, e) => s + v * way[e], 0), side = out.map((v, e) => v - lies * way[e]), n = Math.hypot(...side) || 1, along = (d, a, by = 1) => (d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) / by, near = [], past = [];
  for (const { p, colour } of places) { const v = [p[0] - x, p[1] - y, p[2] - z], d = Math.hypot(...v); if (d > 1.7 * r) continue; const s = (Math.atan2(along(v, side, n), along(v, way)) - from) / (to - from); if (s < 0.2 || s > 0.8) continue; const k = s * (run.length - 1), i = Math.floor(k), lid = run[i][1] + (k - i) * (run[i + 1][1] - run[i][1]), over = 1000 * r * (Math.asin(Math.max(-1, Math.min(1, along(v, up, d)))) - lid); if (over > 0 && over < 0.9) near.push(lumaOf(colour)); else if (over > 3 && over < 5) past.push(lumaOf(colour)); }
  return near.length > 10 && past.length > 10 ? share((1 - middle(near) / middle(past)) / 0.8) : null;
}
// (two irises read in a picture as the one kind they are, of the colour between both; how open its pupils are is too small to read there)
function alike(a, b) {
  if (!a || !b) return { ...(a ?? b), pupil: COMPLEXION.pupil.at, irisAside: 0, irisUp: 0 }; const mean = (k) => (a[k] === undefined || b[k] === undefined ? a[k] ?? b[k] : share((a[k] + b[k]) / 2)), own = (q) => (q.irisColour ? linear(q.irisColour) : irisColourOf(q.iris)), [p, q] = [own(a), own(b)], irisColour = hexOf(p.map((v, e) => Math.sqrt(v * q[e])));
  return { iris: mean('iris'), irisColour, amber: mean('amber'), irisWide: mean('irisWide'), whites: mean('whites'), pupil: COMPLEXION.pupil.at, irisAside: 0, irisUp: 0 };
}
// (areas of two sides as one, and what each side's have otherwise)
function bothAreas({ right, left }) {
  const areas = {}, sides = { right: {}, left: {} }; for (const key of Object.keys(right)) { const { base, sides: own } = bothSides(right[key], left[key]); areas[key] = base; if (own) { sides.right[key] = own.right; sides.left[key] = own.left; } } return { areas, sides };
}
/** a complexion as a face's places show it, its `eyes`, `lines` (creator/eye-shade.js) and `lids` (creator/lashes.js) where they are: `each(use)` tells use({ p, read, brow }) of every one known for hair, or for a brow's, read() its colour, 0 to 255, or null;
 * `over(within, use, step)` tells use({ p, read }) of its skin as closely as `step`, a millimetre where it is not said, where within(p); `irises` { right, left } (irisIn) or null, `pictured` its skin's own { tone, warmth, flush } where it is a picture's, its light taken out already */
export function complexionBy(settings, { eyes, lines, lids }, each, over, irises, pictured = false) {
  const { scene } = settings; if (!eyes || !lines) return null; const field = distanceOf(compile(scene)), ahead = settings.aya.head.frame.forward, [wide, my, , mx] = lines.mouth.map((v) => v / 1000), eyeY = (eyes[0].at[1] + eyes[1].at[1]) / 2, back = settings.aya.head.frame.at[2], hair = [], brows = [];
  each(({ p, read, brow }) => { if (Math.hypot(p[0] - mx, p[1] - eyeY, p[2] - back) < 0.2) (brow ? brows : hair).push(read); });
  const shown = (l) => { const step = Math.max(1, Math.floor(l.length / 4000)); return l.filter((_, i) => i % step === 0).map((read) => read()).filter(Boolean).map((c) => c.map(lit)); }, out = { skinColour: null, hairColour: null, lipColour: null }, own2 = {};
  const take = (colour, keys, made, own, strange = STRANGE) => { const { set, off } = nearest(colour, keys, made); Object.assign(out, set, off > strange && { [own]: hexOf(colour) }); }, seen = (within, step, round) => {
    // (what shows from the front alone: a mouth and the eyes' sockets go in behind it; and `round` it too, what lies on the body's own skin)
    const l = [], front = new Map(), cell = (p) => `${Math.floor(p[0] * 1000)} ${Math.floor(p[1] * 1000)}`, depth = (p) => p[0] * ahead[0] + p[1] * ahead[1] + p[2] * ahead[2], aside = depth(eyes[0].at) - 0.03;
    over(within, ({ p, read }) => { l.push({ p, read }); const c = cell(p), d = depth(p); if (!(front.get(c) >= d)) front.set(c, d); }, step); const nearest = new Map(), reach = Math.ceil((step ?? 0.001) / 0.002), before = (p) => { const c = cell(p); if (!nearest.has(c)) { const [x, y] = c.split(' ').map(Number); let d = -Infinity; for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) d = Math.max(d, front.get(`${x + a} ${y + b}`) ?? -Infinity); nearest.set(c, d); } return nearest.get(c); };
    return l.filter(({ p }) => depth(p) > before(p) - 0.003 || (round && depth(p) < aside && Math.abs(field(...p)) < 0.008)).map(({ p, read }) => ({ p, colour: read()?.map(lit) })).filter((q) => q.colour);
  };
  const byLight = (l) => l.map((q) => q.colour).sort((a, b) => lumaOf(a) - lumaOf(b)), k = Math.abs(eyes[0].at[0] - eyes[1].at[0]) / 60.7e-3, mid = eyes[0].at.slice(0, 3).map((v, e) => (v + eyes[1].at[e]) / 2), low = (x, side = 'under') => { const t = Math.max(0, Math.min(STATIONS - 1.001, ((x - mx) / wide / 2 + 0.5) * (STATIONS - 1))), i = Math.floor(t), l = out.lipLine?.[side]; return l ? (l[i] + (t - i) * (l[i + 1] - l[i])) / 1000 : -0.007; }, brow = seen((p) => p[1] > eyeY + 0.006 && p[1] < eyeY + 0.036 && Math.abs(p[0] - mx) < 0.066);
  // (its skin, clear of brows, eyes and lips, round to its ears and down its throat)
  const lidded = seen((p) => eyes.some((e) => Math.hypot(p[0] - e.at[0], p[1] - e.at[1], p[2] - e.at[2]) < 1.7 * e.at[3]), 0.0004), skin = seen((p) => Math.hypot(...p.map((v, e) => v - mid[e])) < 0.17 * k, 0.003, true).filter(({ p }) => { const u = Math.abs(p[0] - mx), up = p[1] - eyeY, ahead2 = p[2] > mid[2] - 0.03; return !(ahead2 && up > 0.012 * k && up < 0.03 * k && u > 0.012 * k && u < 0.062 * k) && !eyes.some((e) => Math.hypot(p[0] - e.at[0], p[1] - e.at[1]) < 0.014 * k && Math.abs(up) < 0.006 * k) && !(u < 1.05 * wide && Math.abs(p[1] - my) < 0.011 * k); });
  const cheeks = byLight(skin.filter(({ p }) => p[1] > my + 0.012 && p[1] < eyeY - 0.018 && Math.abs(p[0] - mx) > 0.7 * wide && Math.abs(p[0] - mx) < 2.2 * wide)); let own = null;
  if (cheeks.length > 20) {
    const plain = lumaOf(cheeks[Math.floor(0.7 * cheeks.length)]), sides = [0, 1].map((i) => browsIn(brow.filter(({ p }) => Math.abs(p[0] - eyes[i].at[0]) < Math.abs(p[0] - eyes[1 - i].at[0])), eyes, mx, plain)); own2.right = sides[0]; own2.left = sides[1];
    // (a photo's brows are on the skin by its marks, so fewer hairs are drawn over them)
    if (pictured) for (const s of sides) if (s.brows) Object.assign(s, { brows: share(0.65 * s.brows), browWide: share(0.7 * s.browWide) });
    if (lids?.every(Boolean)) ['right', 'left'].forEach((side, i) => { const line = lashLineIn(lidded, eyes[i], lids[i], eyes[1 - i]); if (line !== null) own2[side].lashLine = line; });
    own = skinIn(skin, scene, { eyes: lines.eyes, mouth: lines.mouth }, !!pictured); if (own) Object.assign(out, own.set, pictured && { tone: pictured.tone, warmth: pictured.warmth, flush: pictured.flush, vibrancy: SOFTER, lashes: 0.32 }); else take(cheeks[Math.floor(0.7 * cheeks.length)], ['tone', 'warmth', 'flush'], toneOf, 'skinColour');
    // (its light comes from a side, so what differs between a face's two is the light's)
    if (own && pictured) for (const key of Object.keys(own.areas.right)) { const [r, l] = [own.areas.right[key], own.areas.left[key]], both = Object.fromEntries(Object.keys(r).map((n) => [n, Math.round(100 * ((r[n] + l[n]) / 4)) / 100])); own.areas.right[key] = own.areas.left[key] = both; }
    const mine = usual(cheeks); if (own && !pictured && apart(mine, toneOf(out)) > STRANGE) { out.skinColour = hexOf(mine); own = null; }
    if (lines.lips) Object.assign(out, lipsIn(seen((p) => Math.abs(p[0] - mx) < 1.05 * wide && Math.abs(p[1] - my) < 0.022, 0.0003), lines.lips));
    // (the colour of its lips is the middle of both, or of the upper where the two differ, and what the lower has over it; clear of their edges and of the line they meet in)
    const high = (x) => (out.lipLine?.over ? low(x, 'over') : 0.006), lip = seen((p) => Math.abs(p[0] - mx) < 0.6 * wide && Math.abs(p[1] - my) < 0.02).filter(({ p }) => { const t = (p[1] - my) / (p[1] < my ? low(p[0]) : high(p[0])); return t > 0.3 && t < 0.85; }); if (lip.length > 20) { const clear = (l) => usual(byLight(l).slice(Math.floor(0.2 * l.length), Math.ceil(0.9 * l.length))), [upper, lower] = [lip.filter(({ p }) => p[1] > my), lip.filter(({ p }) => p[1] < my)], both = upper.length > 20 && lower.length > 20 ? [clear(upper), clear(lower)] : null, differ = own && both && apart(...both) > TWO_TONED, colour = differ ? both[0] : clear(lip), [t, w, f] = skinTold(colour, [out.tone, out.warmth, 0.8]), red = f - BARE * out.flush - LIPS[0], two = (v) => Math.round(100 * v) / 100; out.lips = share(red / LIPS[1]); if (own) own.areas.right.lips = own.areas.left.lips = { tone: two(held(t - out.tone + 0.06, [-0.6, 0.6])), warmth: two(held(w - out.warmth, [-1, 1])), flush: two(held(red - LIPS[1] * out.lips, [-1, 1])) }; if (differ) { const l = skinTold(both[1], [t, w, f]); own.areas.right.lowerLip = own.areas.left.lowerLip = { tone: two(held(l[0] - t, [-0.6, 0.6])), warmth: two(held(l[1] - w, [-1, 1])), flush: two(held(l[2] - f, [-1, 1])) }; } if (apart(colour, madeOf([t, w, f])) > 6) out.lipColour = hexOf(colour); }
  }
  // (brows of their own colour where it has some, painted or as hairs; else as its hair)
  const painted = shown(brows), strands = shown(hair), hairs = painted.length > 20 ? painted : own2.right?.brows > 0.15 || own2.left?.brows > 0.15 || strands.length <= 20 ? byLight(brow).slice(0, Math.ceil(0.12 * brow.length)) : strands; if (hairs.length > 3) take(usual(hairs), ['hair', 'red'], (s) => colourOf({ ...s, hairColour: null }), 'hairColour', 10);
  // (in a picture one eye is lit otherwise than the other, and where its irises sit is where it looks: both are alike there, and look ahead)
  const [r, l] = pictured && irises ? Array(2).fill({ ...alike(irises.right, irises.left), irisWide: backTo(IRIS_SHARE, IRIS / (1000 * eyes[0].at[3])) }) : [irises?.right, irises?.left];
  const { base, sides } = bothSides({ ...own2.right, ...r }, { ...own2.left, ...l }), areas = own ? bothAreas(own.areas) : { areas: null, sides: null }; return { ...out, ...base, areas: areas.areas, sides: { right: { ...sides?.right, ...(areas.sides && { areas: areas.sides.right }) }, left: { ...sides?.left, ...(areas.sides && { areas: areas.sides.left }) } } };
}
// (places over triangles whose corners are `within`, `step` apart: use(their corners, how much of each))
export function closely(P, I, within, use, step = 0.001) {
  const at = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]], c = v.map(at); if (!c.some(within)) continue; const n = Math.min(64, Math.ceil(Math.max(...[0, 1, 2].map((k) => Math.hypot(...c[k].map((x, e) => x - c[(k + 1) % 3][e])))) / step)); for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) { const w = [(i + 1 / 3) / n, (j + 1 / 3) / n]; w.unshift(1 - w[0] - w[1]); const p = [0, 1, 2].map((e) => w.reduce((s, q, k) => s + q * c[k][e], 0)); if (within(p)) use(p, v, w); } }
}
export { hexOf, lit, scanned, SOFTER, usual };
