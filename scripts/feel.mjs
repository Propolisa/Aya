// node scripts/feel.mjs [--character runner|<a Character preset>] [--baseline tracks.json] [--before '{stage: settings, layers: {kind: settings|null}}'] [--sheet eight-run] [--pictures prefix]:
// the parkour project's feel gym played in Node on a Character as it is ("after") and with the stage and layer settings
// of --before ("before", by default the stages in use before standing cycles, facing along curves and met turns; a layer
// kind null is dropped), beside a baseline run's tracks (scripts/gym.mjs - with TRACKS=file, the gym on stdin); the feel
// measures as a table, the corpus's lean and step share beside them, and with --pictures five PNGs: the idle's seams,
// lean against turn rate (a gait the corpus never turns at against the run's lean carried on to its speed), the --sheet
// figure-eight's contact sheet, the table and planted foot slide through each figure-eight.
import { readFileSync, writeFileSync } from 'node:fs';
import { readProject, projectRoot } from '../server/blocks.js';
import { Gym, generate, tapeOf } from '../src/motion/gym.js';
import '../src/motion/gyms/feel.js';
import { recordCharacterBlock, pipelineOf } from '../src/motion/runtimes/pipeline.js';
import { useNodeRuntime, nodeModelFile } from '../src/motion/runtimes/node.mjs';
import { loadModel } from '../src/motion/model.js';
import { levelWorld } from '../src/engines/babylon/index.js';
import { pathOf, leanOf, seamsOf, turningOf, turnFrames, leanCurve, dataLean, dataSteps } from '../src/motion/feel.js';
import { createDoc } from '../src/core/doc.js';
import { call } from '../src/core/commands.js';
import '../src/motion/traversal/presets.commands.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BEFORE = { ground: { stand: false, landed: 'kept', pivot: false }, synthesis: { idle: 'latent' }, travel: { curve: 'strafe', turn: 'asked' }, flight: { meets: 0 } };
// (the figure-eights' gaits: the speeds the corpus's cycles are compared at, m/s either side)
const GAITS = { walk: 1.4, run: 3.5, sprint: 6 }, NEAR = 1, BIN = 0.25;

// the project, with the Character asked made from its preset when the project has none of that id
function projectWith(project, character) {
  const doc = createDoc(); doc.load(project);
  if (!doc.get(['characters', character])) call({ doc }, 'character.from_preset', { preset: character });
  return doc.data;
}
const data = projectWith(readProject(projectRoot('parkour')), arg('character', 'runner')), kept = data.gyms.feel, gym = Gym.schema.parse({ id: 'feel', name: 'feel', ...(kept.scenarios.length ? kept : { ...kept, ...generate(kept) }) });
const block = data.characters[arg('character', 'runner')], world = await levelWorld(gym.level);
useNodeRuntime({ say: console.log });
const model = loadModel(await nodeModelFile(pipelineOf(data, block.pipeline)), { tier: block.detail });
const pipeline = data.pipelines[block.pipeline], settled = (v, over) => (over === undefined ? [v] : over === null ? [] : [{ ...v, settings: { ...v.settings, ...over } }]);
const withSettings = ({ layers = {}, ...stages }) => ({ project: { ...data, pipelines: { ...data.pipelines, [block.pipeline]: { ...pipeline, stages: Object.fromEntries(Object.entries(pipeline.stages).map(([k, v]) => [k, settled(v, stages[k] ?? {})[0]])) } } },
  character: { ...block, layers: block.layers.flatMap((l) => settled(l, layers[l.kind])) } });
const playAll = async ({ project, character }) => Object.fromEntries(await Promise.all(gym.scenarios.map(async (s) => [s.id, (await recordCharacterBlock(character, project, [tapeOf(s)], world))[0]])));
const runs = { ...(arg('rig') && { rig: JSON.parse(readFileSync(arg('rig'), 'utf8')) }), before: await playAll(withSettings(JSON.parse(arg('before', 'null')) ?? BEFORE)), after: await playAll({ project: data, character: block }) };

// the corpus's lean into a turn, at a speed: its cycles within NEAR m/s, by turn rate bin, 10th to 90th percentile
const corpus = dataLean(model), steps = dataSteps(model);
const into = (rate, lean) => [Math.abs(rate), lean * Math.sign(rate || 1)];
const binsOf = (points) => { const bins = new Map(); for (const [r, l] of points) { const b = Math.floor(r / BIN); bins.set(b, [...(bins.get(b) ?? []), l]); } return bins; };
const q = (v, p) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))];
const corpusBins = (speed) => [...binsOf(corpus.filter((c) => Math.abs(c.speed - speed) < NEAR).map((c) => into(c.rate, c.lean)))].filter(([, v]) => v.length >= 5).map(([b, v]) => ({ rate: (b + 0.5) * BIN, lo: q(v, 0.1), mid: q(v, 0.5), hi: q(v, 0.9) })).sort((a, b) => a.rate - b.rate);
// the run's cycles' lean as a share of the angle balancing their turn, atan(speed times turn rate over g), 10th to 90th
// percentile: carried on to a speed the corpus never turns at
const balancing = (speed, rate) => Math.atan(speed * Math.abs(rate) / 9.81) * 180 / Math.PI;
const shares = corpus.filter((c) => Math.abs(c.speed - GAITS.run) < NEAR && Math.abs(c.rate) > 0.3).map((c) => into(c.rate, c.lean)[1] / balancing(c.speed, c.rate));
const extended = (speed) => Array.from({ length: 8 }, (_, b) => { const rate = (b + 0.5) * BIN, a = balancing(speed, rate); return { rate, lo: q(shares, 0.1) * a, mid: q(shares, 0.5) * a, hi: q(shares, 0.9) * a, extended: true }; });
const dataBins = (speed) => { const bins = corpusBins(speed); return bins.length > 1 ? bins : extended(speed); };
const trackBins = (track) => [...binsOf(leanCurve(track).map(([r, l]) => into(r, l)))].filter(([, v]) => v.length >= 10).map(([b, v]) => ({ rate: (b + 0.5) * BIN, lean: v.reduce((a, x) => a + x, 0) / v.length })).sort((a, b) => a.rate - b.rate);
// a track's lean against the corpus's at its speed: the bins it has data for, those within its range, the most past it
function leanJudged(track, speed) {
  const range = dataBins(speed), mine = trackBins(track), judged = mine.flatMap((m) => { const d = range.find((r) => Math.abs(r.rate - m.rate) < 1e-6); return d ? [{ ...m, ...d }] : []; });
  return { bins: judged.length, within: judged.filter((j) => j.lean >= j.lo - 0.5 && j.lean <= j.hi + 0.5).length, over: +Math.max(0, ...judged.map((j) => j.lean - j.hi)).toFixed(1), mean: +(mine.reduce((a, m) => a + m.lean, 0) / (mine.length || 1)).toFixed(1) };
}

const rows = Object.fromEntries(Object.entries(runs).map(([runtime, tracks]) => [runtime, Object.fromEntries(gym.scenarios.filter((s) => tracks[s.id]?.frames).map((s) => {
  const t = tracks[s.id], gait = s.id.split('-').at(-1);
  return [s.id, s.id === 'idle' ? seamsOf(t) : { ...turningOf(t), ...(GAITS[gait] && s.id.startsWith('eight') && { lean: leanJudged(t, GAITS[gait]) }) }];
}))]));
for (const s of gym.scenarios) for (const [runtime, r] of Object.entries(rows)) if (r[s.id]) console.log(s.id.padEnd(14), runtime.padEnd(7), JSON.stringify({ ...r[s.id], atLoop: undefined }));
console.log('corpus step share', JSON.stringify(steps));


// ---- pictures: dark surface, the validated categorical slots (rig, before, after), the corpus in neutral grey
const INK = { surface: '#1a1a19', text: '#f0efec', muted: '#c3c2b7', grid: '#3a3a37', data: '#8a8983' };
const SERIES = { after: '#3987e5', rig: '#d95926', before: '#199e70' }, NAMES = { rig: "rig (today's)", before: 'before', after: 'after' };
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="system-ui, sans-serif" font-size="12" style="background:${INK.surface}">${body}</svg>`;
const text = (x, y, s, { size = 12, fill = INK.text, anchor = 'start', weight = 400 } = {}) => `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${s}</text>`;
const line = (pts, color, width = 2, dash = '') => `<polyline fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${dash && `stroke-dasharray="${dash}"`} points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>`;
const legend = (x, y, keys) => keys.map((k, i) => `<rect x="${x + i * 150}" y="${y - 9}" width="14" height="4" rx="2" fill="${SERIES[k] ?? INK.data}"/>${text(x + i * 150 + 20, y - 3, NAMES[k] ?? k, { fill: INK.muted })}`).join('');
// a plot's frame: x and y ranges onto a box, its ticks and labels
function axes({ x0, y0, w, h, xs, ys, xLabel, yLabel, title }) {
  const X = (v) => x0 + (v - xs[0]) / (xs[1] - xs[0]) * w, Y = (v) => y0 + h - (v - ys[0]) / (ys[1] - ys[0]) * h, ticks = (r, n) => Array.from({ length: n + 1 }, (_, i) => r[0] + (r[1] - r[0]) * i / n);
  const body = [...ticks(ys, 4).map((v) => `<line x1="${x0}" x2="${x0 + w}" y1="${Y(v)}" y2="${Y(v)}" stroke="${INK.grid}"/>${text(x0 - 6, Y(v) + 4, +v.toFixed(1), { anchor: 'end', fill: INK.muted, size: 11 })}`),
    ...ticks(xs, 4).map((v) => text(X(v), y0 + h + 16, +v.toFixed(1), { anchor: 'middle', fill: INK.muted, size: 11 })),
    text(x0 + w / 2, y0 + h + 32, xLabel, { anchor: 'middle', fill: INK.muted }), `<text transform="translate(${x0 - 40},${y0 + h / 2}) rotate(-90)" fill="${INK.muted}" font-size="12" text-anchor="middle">${yLabel}</text>`, text(x0, y0 - 10, title, { weight: 600 })].join('');
  return { X, Y, body };
}

// the idle: the left ankle's way from where it first stood and the head's sway off the hips, over 20 s, loops marked
function seamPicture(all) {
  const W = 900, H = 520, keys = Object.keys(all), seconds = 20;
  const series = (track, of) => { const f = track.frames, n = Math.round(seconds / (f[0].dt || 1 / 30)), from = Math.round(1 / (f[0].dt || 1 / 30)); return f.slice(from, from + n).map((fr, i) => [i * (fr.dt || 1 / 30), of(track, fr, f[from])]); };
  const ankle = (t, fr, first) => { const a = t.names.indexOf('LeftAnkle'); return Math.hypot(fr.joints[a][0] - first.joints[a][0], fr.joints[a][2] - first.joints[a][2]) * 100; };
  const sway = (t, fr) => { const h = t.names.indexOf('Head'), p = t.names.indexOf('Hips'); return (fr.joints[h][0] - fr.joints[p][0]) * 100; };
  const panels = [['Left ankle: cm from where it first stood', ankle, [0, 30]], ['Head: sideways off the hips, cm', sway, [-8, 8]]];
  const body = panels.map(([title, of, ys], k) => {
    const a = axes({ x0: 70, y0: 60 + k * 230, w: 800, h: 160, xs: [0, seconds], ys, xLabel: 's standing (from the first second)', yLabel: 'cm', title });
    const loops = (all.after.idle.frames.flatMap((f, i, fr) => (i > 30 && f.phase < fr[i - 1].phase - Math.PI ? [(i - 30) * (f.dt || 1 / 30)] : []))).filter((t) => t < seconds);
    return a.body + loops.map((t) => `<line x1="${a.X(t)}" x2="${a.X(t)}" y1="${a.Y(ys[1])}" y2="${a.Y(ys[0])}" stroke="${SERIES.after}" stroke-opacity="0.35" stroke-dasharray="3 3"/>`).join('')
      + keys.map((key) => line(series(all[key].idle, of).map(([t, v]) => [a.X(t), a.Y(Math.max(ys[0], Math.min(ys[1], v)))]), SERIES[key])).join('');
  }).join('');
  return svg(W, H, body + legend(70, 26, keys) + text(520, 23, "dashed: the after run's loops", { fill: INK.muted }));
}

// lean into the turn against turn rate, a panel a figure-eight: the corpus's cycles at its speed (dots, 10th to 90th
// percentile band), each runtime's mean a turn rate bin
function leanPicture(all) {
  const W = 1000, H = 400, keys = Object.keys(all), panels = Object.entries(GAITS);
  const body = panels.map(([gait, speed], k) => {
    const carried = dataBins(speed)[0]?.extended, a = axes({ x0: 60 + k * 320, y0: 70, w: 260, h: 260, xs: [0, 2], ys: [-5, 25], xLabel: 'turn rate, rad/s', yLabel: 'lean into the turn, degrees', title: `${gait} (${speed} m/s)${carried ? ", band: the run's carried on" : ''}` });
    const dots = corpus.filter((c) => Math.abs(c.speed - speed) < NEAR).map((c) => into(c.rate, c.lean)).filter(([r, l]) => r <= 2 && l >= -5 && l <= 25).map(([r, l]) => `<circle cx="${a.X(r)}" cy="${a.Y(l)}" r="1.6" fill="${INK.data}" fill-opacity="0.45"/>`).join('');
    const band = dataBins(speed).filter((b) => b.rate <= 2).map((b) => ({ ...b, lo: Math.max(-5, b.lo), hi: Math.min(25, b.hi) })), area = band.length > 1 ? `<polygon fill="${INK.data}" fill-opacity="0.18" ${carried ? `stroke="${INK.data}" stroke-dasharray="4 3"` : ''} points="${[...band.map((b) => [a.X(b.rate), a.Y(b.hi)]), ...band.reverse().map((b) => [a.X(b.rate), a.Y(b.lo)])].map((p) => p.join(',')).join(' ')}"/>` : '';
    return a.body + area + dots + keys.map((key) => { const pts = trackBins(all[key][`eight-${gait}`]).filter((b) => b.rate <= 2); return line(pts.map((b) => [a.X(b.rate), a.Y(Math.max(-5, Math.min(25, b.lean)))]), SERIES[key], 2.5) + pts.map((b) => `<circle cx="${a.X(b.rate)}" cy="${a.Y(Math.max(-5, Math.min(25, b.lean)))}" r="4" fill="${SERIES[key]}" stroke="${INK.surface}" stroke-width="2"/>`).join(''); }).join('');
  }).join('');
  return svg(W, H, body + legend(60, 26, keys) + `<circle cx="${60 + keys.length * 150 + 7}" cy="19" r="3" fill="${INK.data}"/>` + text(60 + keys.length * 150 + 16, 23, 'corpus cycles, band 10th to 90th percentile', { fill: INK.muted }));
}

// a figure-eight from behind: a row a runtime, frames evenly over its two loops, each seen along its travel
function sheetPicture(all, id) {
  const keys = Object.keys(all), N = 8, T = 110, W = 120 + N * T, H = 60 + keys.length * (T + 34);
  const body = keys.map((key, row) => {
    const t = all[key][id], p = pathOf(t), lean = leanOf(t, p), start = t.frames.findIndex((_, i) => i > 60 && Math.abs(p.rate[i]) > 0.3), end = t.frames.length - 1, y0 = 50 + row * (T + 34);
    return text(10, y0 + T / 2, NAMES[key], { fill: SERIES[key], weight: 600 }) + Array.from({ length: N }, (_, k) => {
      const i = Math.round(start + (end - start) * (k + 0.5) / N), f = t.frames[i], h = p.heading[i], c = Math.cos(h), s = Math.sin(h), hips = f.joints[t.names.indexOf('Hips')], x0 = 110 + k * T;
      // (seen from behind: across the heading to the right of the picture is the body's right)
      const at = (j) => [x0 + T / 2 - ((j[0] - hips[0]) * c - (j[2] - hips[2]) * s) * 52, y0 + T - 8 - j[1] * 52];
      const bones = t.parents.flatMap((par, j) => (par < 0 ? [] : [`<line x1="${at(f.joints[par])[0]}" y1="${at(f.joints[par])[1]}" x2="${at(f.joints[j])[0]}" y2="${at(f.joints[j])[1]}" stroke="${SERIES[key]}" stroke-width="2.5" stroke-linecap="round"/>`])).join('');
      return `<rect x="${x0 + 2}" y="${y0}" width="${T - 4}" height="${T}" rx="4" fill="#232322"/><line x1="${x0 + 6}" x2="${x0 + T - 6}" y1="${y0 + T - 8}" y2="${y0 + T - 8}" stroke="${INK.grid}"/>${bones}${text(x0 + 6, y0 + T + 14, `${(p.rate[i]).toFixed(1)} rad/s`, { size: 10, fill: INK.muted })}${text(x0 + T - 6, y0 + T + 14, `${lean[i].toFixed(0)}°`, { size: 10, fill: INK.muted, anchor: 'end' })}`;
    }).join('');
  }).join('');
  return svg(W, H, text(10, 24, `${gym.scenarios.find((s) => s.id === id)?.name ?? id}, from behind (turn rate, + left; lean, + left)`, { weight: 600 }) + body);
}

// planted foot slide through each figure-eight: a panel a gait, a line a runtime, the 90th percentile of its planted feet's
// slide over the second around each moment it turns (as the table reads the whole), the whole's in the legend
function slidePicture(all) {
  const keys = Object.keys(all), gaits = Object.keys(GAITS), W = 1000, H = 330, top = 0.4;
  const body = gaits.map((gait, k) => {
    const series = keys.map((key) => {
      const t = all[key][`eight-${gait}`], dt = t.frames[0].dt || 1 / 30, frames = turnFrames(t), from = frames.findIndex(Boolean), half = Math.round(0.5 / dt);
      const slides = frames.map((f) => (f ? f.flatMap((foot) => (foot.slide === null ? [] : [foot.slide])) : null));
      return { key, t, points: frames.flatMap((f, i) => { if (!f || i < from) return []; const near = slides.slice(Math.max(0, i - half), i + half + 1).flatMap((v) => v ?? []); return near.length ? [[(i - from) * dt, q(near, 0.9)]] : []; }) };
    });
    const seconds = Math.max(...series.map((s) => s.points.at(-1)?.[0] ?? 0)), a = axes({ x0: 60 + k * 320, y0: 70, w: 260, h: 190, xs: [0, Math.ceil(seconds)], ys: [0, top], xLabel: 's from the first turn', yLabel: 'slide, m/s (90th pct over 1 s)', title: `figure-eight ${gait}` });
    return a.body + series.map(({ key, points }) => line(points.map(([t, v]) => [a.X(t), a.Y(Math.min(top, v))]), SERIES[key], 2)).join('')
      + series.map(({ key, t }, i) => text(a.X(0) + 4, a.Y(top) + 14 + i * 14, `${NAMES[key]}: ${turningOf(t).slide90} m/s at the 90th pct`, { size: 11, fill: INK.muted })).join('');
  }).join('');
  return svg(W, H, body + legend(60, 26, keys));
}

// the gym table: a row a measure, a column a runtime
function tablePicture(all) {
  const keys = Object.keys(all), get = (id, f) => keys.map((k) => (all[k][id] ? f(all[k][id]) : '')), cells = [
    ['idle: worst joint acceleration at a loop, m/s²', get('idle', (r) => r.seam)], ['idle: velocity jump at a loop, m/s', get('idle', (r) => r.kink)],
    ['idle: pops over 60 s (snap rule)', get('idle', (r) => r.pops)], ['idle: hardest joint acceleration, m/s²', get('idle', (r) => r.peak)], ['idle: drift over 60 s, m', get('idle', (r) => r.drift)],
    ...['walk', 'run', 'sprint'].map((g) => [`figure-eight ${g}: mean lean into the turn, degrees`, get(`eight-${g}`, (r) => r.lean?.mean)]),
    ...['walk', 'run', 'sprint'].map((g) => [`figure-eight ${g}: turn-rate bins in the corpus's range (or the run's carried on)`, get(`eight-${g}`, (r) => r.lean && `${r.lean.within} of ${r.lean.bins}${r.lean.over ? ` (${r.lean.over}° over)` : ''}`)]),
    ...gym.scenarios.filter((s) => s.id !== 'idle').map((s) => [`${s.name}: planted foot slide, m/s (90th pct)`, get(s.id, (r) => `${r.slide} (${r.slide90})`)]),
    ...gym.scenarios.filter((s) => s.id !== 'idle').map((s) => [`${s.name}: share of the turn stepped`, get(s.id, (r) => r.steps)]),
    [`corpus: share of the turn stepped (walk, jog, run)`, keys.map(() => Object.values(steps).join(', '))],
  ];
  const th = (s, color = INK.text) => `<th style="text-align:left;padding:4px 14px;color:${color};border-bottom:1px solid ${INK.grid}">${s}</th>`;
  return `<table style="font:12px system-ui,sans-serif;color:${INK.text};background:${INK.surface};border-collapse:collapse;padding:8px"><tr>${th('Feel gym')}${keys.map((k) => th(NAMES[k], SERIES[k])).join('')}</tr>${cells.map(([label, vals]) => `<tr><td style="padding:3px 14px;color:${INK.muted}">${label}</td>${vals.map((v) => `<td style="padding:3px 14px;font-variant-numeric:tabular-nums">${v ?? ''}</td>`).join('')}</tr>`).join('')}</table>`;
}

if (arg('json')) writeFileSync(arg('json'), JSON.stringify(rows));
const prefix = arg('pictures');
if (prefix) {
  const { realBrowser } = await import('./browser.mjs'), { browser } = await realBrowser({ headless: true }), page = await browser.newPage({ deviceScaleFactor: 2 });
  const shoot = async (html, file) => { await page.setContent(`<body style="margin:0;background:${INK.surface}">${html}</body>`); await page.locator('body > *').first().screenshot({ path: file }); console.log(`picture: ${file}`); };
  await shoot(seamPicture(runs), `${prefix}1.png`);
  await shoot(leanPicture(runs), `${prefix}2.png`);
  await shoot(sheetPicture(runs, arg('sheet', 'eight-run')), `${prefix}3.png`);
  await shoot(tablePicture(rows), `${prefix}4.png`);
  await shoot(slidePicture(runs), `${prefix}5.png`);
  await browser.close();
}
