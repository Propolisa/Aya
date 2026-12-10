// Pictures of the pose-fix layers as stick figures: each layer kind off (grey) and on (blue) over the same moment, the
// preset stacks along a tape, and the cost table (cost.mjs --out) as a table. SVG drawn here, made PNG by Playwright's
// Chromium. Usage: node src/motion/pictures.mjs <out folder> [cost.json]
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { play } from './tapes.js';
import { PRESETS } from './presets.js';
import { boneOf } from './bones.js';
import { Pose, inBone, rotate } from './kinematics.js';
import './layers.js';

const [out, costFile] = process.argv.slice(2);
const { bytes } = await fixtureModel(), model = loadModel(bytes), low = loadModel(bytes, { tier: 'low' }), { skeleton } = model;
const head = boneOf(skeleton, 'head'), facing = inBone(skeleton, head, [0, 0, 1]);

const flat = () => 0, standing = (ground = flat, seconds = 1.5) => ({ duration: seconds, world: { ground }, intent: () => ({ velocity: [0, 0] }) });
const going = (velocity, seconds, ground = flat, facing) => ({ duration: seconds, world: { ground }, intent: () => ({ velocity, ...(facing !== undefined && { facing }) }) });
const step = (x) => (x < 0 ? 0.12 : 0), crossSlope = (x) => -0.3 * x;

// the joints at time t, and where the head looks (a short line from it)
function shot(tape, layers, t, m = model) {
  const { state } = play(createCharacter(m, { layers: layers.map((l, i) => ({ name: `${l.kind}.${i}`, settings: {}, ...l })) }), { ...tape, duration: t + 1 / 60 }).at(-1);
  const pose = new Pose(skeleton).update(state.channels, { heading: state.heading, position: [state.position[0], 0, state.position[2]], base: state.joints[0][1] - state.channels[3] });
  const nose = rotate(new Float64Array(3), pose.turned[head], facing).map((v, k) => state.joints[head][k] + v * 0.25);
  return { joints: state.joints, nose, marks: state.marks };
}

// ---- drawing: a view maps world points to the picture (front: x and y, side: z and y, top: x and z)
const VIEWS = { front: ([x, y]) => [-x, -y], side: ([, y, z]) => [z, -y], top: ([x, , z]) => [-x, -z] };
const SIZE = 240;
const placer = (view, centre, zoom) => (p) => { const [u, v] = VIEWS[view](p); return [(u - centre[0]) * zoom + SIZE / 2, (v - centre[1]) * zoom + SIZE / 2]; };
// (off drawn wide and grey under on, so a grey edge shows where they meet and grey alone where they part)
const figure = (s, at, on) => {
  const bones = skeleton.parents.map((p, b) => (p < 0 ? '' : `<line x1="${at(s.joints[p])[0]}" y1="${at(s.joints[p])[1]}" x2="${at(s.joints[b])[0]}" y2="${at(s.joints[b])[1]}"/>`)).join('');
  const nose = `<line x1="${at(s.joints[head])[0]}" y1="${at(s.joints[head])[1]}" x2="${at(s.nose)[0]}" y2="${at(s.nose)[1]}" stroke-dasharray="3 2"/>`;
  const marks = on ? (s.marks ?? []).filter((m) => m.kind === 'target').slice(-1).map((m) => `<circle cx="${at(m.at)[0]}" cy="${at(m.at)[1]}" r="4" fill="#d33" stroke="none"/>`).join('') : '';
  return `<g stroke="${on ? '#2f6fd6' : '#b4b8bd'}" stroke-width="${on ? 2 : 6}" stroke-linecap="round">${bones}${nose}</g>${marks}`;
};
// the ground's profile across the view, through the focus (none from above)
const groundLine = (ground, view, focus, at) => {
  if (view === 'top') return '';
  const points = Array.from({ length: 121 }, (_, i) => { const d = (i / 60 - 1) * 2, p = view === 'front' ? [focus[0] + d, 0, focus[2]] : [focus[0], 0, focus[2] + d]; p[1] = ground(p[0], p[2]); return at(p); });
  return `<polyline points="${points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#7a6a55" stroke-width="2"/>`;
};
// a tile centred on the middle of some joints (the body's middle by default) at `zoom` px a metre
const tile = ({ title, view, ground = flat, shots, focus = [0], zoom = 110 }, x, y) => {
  const j = shots[0].joints, middle = [0, 1, 2].map((k) => focus.reduce((a, b) => a + j[b][k], 0) / focus.length), body = focus.length === 1 && focus[0] === 0 && view !== 'top';
  const centre = VIEWS[view](body ? [middle[0], middle[1] - 0.1, middle[2]] : middle), at = placer(view, centre, zoom);
  return `<g transform="translate(${x},${y})"><svg width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#fff"/>${groundLine(ground, view, middle, at)}${shots.map((s, i) => figure(s, at, i > 0)).join('')}</svg><rect width="${SIZE}" height="${SIZE + 22}" fill="none" stroke="#ddd"/><text x="8" y="${SIZE + 15}" font-size="12" font-family="sans-serif" fill="#333">${title}</text></g>`;
};
const sheet = (tiles, columns) => {
  const rows = Math.ceil(tiles.length / columns), w = columns * (SIZE + 8) + 8, h = rows * (SIZE + 30) + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="background:#f4f4f2">${tiles.map((t, i) => tile(t, 8 + (i % columns) * (SIZE + 8), 8 + Math.floor(i / columns) * (SIZE + 30))).join('')}</svg>`;
};
const offOn = (title, view, tape, layers, t, { ground, m, focus, zoom } = {}) => ({ title, view, ground, focus, zoom, shots: [shot(tape, [], t, m), shot(tape, layers, t, m)] });
const feet = ['right_leg', 'left_leg'].map((c) => boneOf(skeleton, c)), heads = [head], FEET = { focus: feet, zoom: 380 }, HEAD = { focus: heads, zoom: 380 };

// ---- each layer kind off and on
const kinds = [
  offOn('two-bone IK: hand to a target', 'side', standing(), [{ kind: 'two-bone-ik' }], 1.4),
  offOn('chain IK (FABRIK): collar to hand', 'front', standing(), [{ kind: 'chain-ik', settings: { target: [0.45, 1.7, 0.3] } }], 1.4),
  offOn('foot placement: a step under a foot', 'front', standing(step), [{ kind: 'foot-placement' }], 1.4, { ground: step, ...FEET }),
  offOn('slope warping: across a slope', 'front', standing(crossSlope), [{ kind: 'slope-warp' }], 1.4, { ground: crossSlope, ...FEET }),
  offOn('look-at: a point ahead and aside, from above', 'top', standing(), [{ kind: 'look-at', settings: { target: [1.5, 1.6, 1.2] } }], 1.4, HEAD),
  offOn('stride warping: strides 1.35 times', 'side', going([0, 1.4], 2), [{ kind: 'stride-warp', settings: { scale: 1.35, match: false } }], 1.9),
  offOn('orientation warping: strafe, walk-only', 'top', going([1.2, 0], 2, flat, 0), [{ kind: 'orientation-warp', settings: { source: 'asked' } }], 1.9, { m: low }),
  offOn('spring bones: just after a stop', 'side', { ...going([0, 3.5], 3), intent: (t) => ({ velocity: t < 2.4 ? [0, 3.5] : [0, 0] }) }, [{ kind: 'spring-bones', settings: { inertia: 1, halflife: 0.1 } }], 2.55, HEAD),
  offOn('pose by hand: head and arm', 'front', standing(), [{ kind: 'pose', settings: { bones: { head: [0, 25, 0], RightShoulder: [0, 0, 60] } } }], 1.4),
  offOn('lean: circling at 4 m/s, from behind', 'front', { duration: 8, world: { ground: flat }, intent: (t) => ({ velocity: [4 * Math.sin(0.8 * t), 4 * Math.cos(0.8 * t)] }) }, [{ kind: 'lean', settings: { most: 20 } }], 7.85),
  offOn('copy bone: head turns as the chest', 'side', standing(), [{ kind: 'copy-bone' }], 1.4, HEAD),
  offOn('transform bone: head 45 degrees, above', 'top', standing(), [{ kind: 'transform-bone', settings: { rotation: [0, 45, 0] } }], 1.4, HEAD),
];

// ---- the presets along a tape: off and on at four moments each
const along = (title, view, tape, layers, times, options = {}) => times.map((t, i) => ({ ...offOn('', view, tape, layers, t, options), title: i ? `${t.toFixed(1)} s` : `${title}, ${t.toFixed(1)} s` }));
const steps = (x, z) => (z > 2 && z < 4 ? 0.1 : 0), ramp = (x, z) => Math.max(0, (z - 2) * 0.25);
const presets = [
  ...along('grounded walker onto a step', 'side', going([0, 1.4], 4, steps), PRESETS['grounded-walker'].layers, [1.3, 1.5, 1.7, 1.9], { ground: steps }),
  ...along('looks around, from above', 'top', going([0, 1.2], 4), PRESETS['looks-around'].layers, [0.5, 1.5, 2.5, 3.5], { focus: [head], zoom: 300 }),
  ...along('carries', 'side', going([0, 1.2], 4), PRESETS.carries.layers, [0.5, 1.5, 2.5, 3.5]),
  ...along('hill walker on a ramp', 'side', going([0, 1.4], 6, ramp), PRESETS['hill-walker'].layers, [2.5, 3.5, 4.5, 5.5], { ground: ramp }),
];

// ---- the cost table
const costHtml = (table) => {
  const rows = (where) => table[where].map((r) => `<tr><td>${r.stack}</td><td>${r.interpreted.toFixed(0)}</td><td>${r.compiled.toFixed(0)}</td><td>${(r.interpreted / r.compiled).toFixed(1)}x</td></tr>`).join('');
  const part = (where, label) => (table[where] ? `<h3>${label}</h3><table><tr><th>stack</th><th>interpreted µs</th><th>compiled µs</th><th>faster</th></tr>${rows(where)}</table>` : '');
  return `<div id="cost" style="font:13px sans-serif;padding:12px;background:#fff;width:max-content"><style>td,th{padding:3px 10px;text-align:right}td:first-child{text-align:left}tr:nth-child(even){background:#f2f2f2}h3{margin:6px 0}</style><h2 style="margin:0 0 6px">Cost per character per frame (named tapes, 60 fps)</h2>${part('node', 'Node')}${part('chromium', 'Chromium, CPU 4x slower')}</div>`;
};

const { realBrowser } = await import('../../scripts/browser.mjs');
const { browser, page } = await realBrowser({ headless: true });
mkdirSync(out, { recursive: true });
const picture = async (markup, file, selector = 'body > svg') => { await page.setContent(`<body style="margin:0">${markup}</body>`); await page.locator(selector).screenshot({ path: path.join(out, file) }); console.log(path.join(out, file)); };
try {
  await picture(sheet(kinds, 4), 'layers-1.png');
  await picture(sheet(presets, 4), 'layers-2.png');
  if (costFile) await picture(costHtml(JSON.parse(readFileSync(costFile, 'utf8'))), 'layers-3.png', '#cost');
} finally { await browser.close(); }
