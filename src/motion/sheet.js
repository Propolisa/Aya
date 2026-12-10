// The contact sheet: a grid of frames from two runs of the same scenarios, each a side view of the body over the level's
// profile along the scenario's way (as the World answered it when the poses were taken), what stands beside the way
// behind it, and any body part through the geometry (the intersection check) drawn over it as a capsule. Pure: tracks
// in, SVG markup out, coloured by the theme's tokens (CSS variables, so it follows the theme where it is shown).
import { checks, judge } from '../checks/index.js';

// FRAMES a row, over the window from BEFORE s ahead of the first move to AFTER s past its end (or a track's last LAST s);
// a tile shows SPAN m along the way and HEIGHT m up from FLOOR (over the ground where its row starts), at SCALE px a metre
const FRAMES = 6, BEFORE = 0.6, AFTER = 0.6, LAST = 2, SPAN = 3, HEIGHT = 4, FLOOR = -0.3, SCALE = 40, LABEL = 190, GAP = 4;
// AROUND: s between frames shown around a moment; BESIDE: m to either side of the way what stands there is drawn behind
// the body; STEPS: samples a metre of the level's profile
const AROUND = 0.15, BESIDE = 1, STEPS = 20;
const round = (v) => Math.round(v * 1000) / 1000;

// the frames a row shows: indices evenly over the window around the first move (a start or stop is the gait's own), or
// AROUND s apart about a frame `around`, it the fourth
const traversal = (f) => f.move && !/^(start|stop)$/.test(f.move.kind);
function sampled(frames, around = null, count = FRAMES) {
  const first = frames.findIndex(traversal), time = (i) => frames.slice(0, i).reduce((a, f) => a + f.dt, 0);
  const index = (t) => { let i = 0, s = 0; while (i < frames.length - 1 && s + frames[i].dt <= t) s += frames[i++].dt; return i; };
  if (around !== null) return Array.from({ length: count }, (_, k) => index(Math.max(0, time(around) + (k - 3) * AROUND)));
  let from, to;
  if (first < 0) { to = frames.length - 1; from = index(Math.max(0, time(to) - LAST)); }
  else { let end = first; while (end < frames.length - 1 && traversal(frames[end + 1])) end++; from = index(Math.max(0, time(first) - BEFORE)); to = index(time(end) + AFTER); }
  return Array.from({ length: count }, (_, k) => Math.round(from + (to - from) * k / (count - 1)));
}

// the parts of a frame through the world's geometry, kept small
const intersect = checks.get('intersect'), throughOf = (read, frame, prev, world) => (read(frame, prev, world)?.through ?? []).map(({ part, depth, into, at, ends, radius }) => ({ part, depth: round(depth), into, at: at.map(round), ends: ends.map((e) => e.map(round)), radius }));

// the level along the way through `at` (heading `heading`) as the World answers it: the ground under the way, the
// highest of it beside the way, and the items near (the frame's things where it has them, the rest where laid)
function profileOf(world, at, heading, things = {}) {
  const fx = Math.sin(heading), fz = Math.cos(heading), along = Array.from({ length: SPAN * STEPS + 1 }, (_, k) => -SPAN / 2 + k / STEPS);
  const ground = (a, v) => world.ground(at[0] + a * fx + v * fz, at[2] + a * fz - v * fx) ?? 0;
  const laid = (world.markup?.(at, SPAN) ?? []).filter((m) => m.tags.includes('item') && m.centre && !things[m.name]).map((m) => [m.name, { at: m.centre, yaw: m.yaw, size: m.size }]);
  const items = [...laid, ...Object.entries(things).filter(([, t]) => t.size)].map(([name, { at: [x, y, z], yaw = 0, size }]) => ({ name, x, z, width: size[0], depth: size[2], height: round(y + size[1] / 2), yaw }));
  return { ground: along.map((a) => round(ground(a, 0))), beside: along.map((a) => round(Math.max(...[-1, -0.5, 0.5, 1].map((v) => ground(a, v * BESIDE))))), items };
}

// a track's poses for the sheet, kept small: the sampled frames' joints to the millimetre, their time and move, and given
// the World the parts through its geometry and the level's profile along `heading` (the way the sheet shows it from);
// `around`: a frame to show the moments about
export function sheetPoses({ names, parents, frames }, world = null, { around = null, heading = 0 } = {}) {
  const times = frames.reduce((acc, f, i) => (acc.push((acc[i - 1] ?? 0) + (i ? f.dt : 0)), acc), []), skeleton = { names, parents };
  const read = world && intersect.read(intersect.settings.parse({})), framed = (i) => frames[i] && { ...frames[i], skeleton };
  return { names, parents, poses: sampled(frames, around).map((i) => ({ t: round(times[i]), at: frames[i].at.map(round), move: frames[i].move?.kind ?? null, joints: frames[i].joints.map((j) => j.map(round)), ...(read && { through: throughOf(read, framed(i), framed(i - 1) ?? null, world), profile: profileOf(world, frames[i].at, heading, frames[i].things) }) })) };
}

// a run's row about its deepest moment through the world's geometry, seen from the side its hips face: { scenario, run }
// for sheetSvg (its runtime the deepest part and depth), or null when it passes through nothing
export function throughRow(track, world, name) {
  const { summary: s } = judge(track, [{ id: 'intersect' }], world).intersect; if (!s.frames) return null;
  const j = track.frames[s.frame].joints, [l, r] = ['LeftHip', 'RightHip'].map((n) => j[track.names.indexOf(n)]);
  const heading = Math.atan2(r[2] - l[2], l[0] - r[0]);
  return { depth: s.depth, scenario: { id: name, name, heading }, run: { runtime: `${s.part} ${(s.depth * 100).toFixed(0)} cm, ${s.frames} frames`, poses: { [name]: sheetPoses(track, world, { around: s.frame, heading }) } } };
}

// a box's corners on the ground
const corners = (b) => { const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [b.x + i * b.width / 2 * c + k * b.depth / 2 * s, b.z - i * b.width / 2 * s + k * b.depth / 2 * c]); };

const side = (name) => (/^Left/.test(name) ? 'var(--left)' : /^Right/.test(name) ? 'var(--right)' : 'var(--mid)');
const attrs = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(' ');
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// one tile: what stands beside the way, the ground profile and the body seen from its side, centred on the root, the way
// running to the right, and each part through the geometry as a capsule with its depth
function tile({ names, parents }, pose, heading, x0, y0, scale, floor) {
  const fx = Math.sin(heading), fz = Math.cos(heading), u = (p) => (p[0] - pose.at[0]) * fx + (p[2] - pose.at[2]) * fz, v = (p) => (p[0] - pose.at[0]) * fz - (p[2] - pose.at[2]) * fx;
  const px = (along) => (x0 + (along + SPAN / 2) * scale).toFixed(1), py = (up) => (y0 + (HEIGHT + FLOOR + floor - up) * scale).toFixed(1);
  const { ground: under = [], beside: behind = [], items = [] } = pose.profile ?? {}, line = (heights) => Array.from({ length: SPAN * STEPS + 1 }, (_, k) => `${px(-SPAN / 2 + k / STEPS)},${py(heights[k] ?? floor)}`);
  const outline = (heights, style) => `<polygon ${attrs({ points: [`${px(-SPAN / 2)},${py(floor + FLOOR)}`, ...line(heights), `${px(SPAN / 2)},${py(floor + FLOOR)}`].join(' '), style })}/>`;
  const beside = items.flatMap((b) => {
    const c = corners(b), us = c.map(([x, z]) => u([x, 0, z])), vs = c.map(([x, z]) => v([x, 0, z])), lo = Math.max(Math.min(...us), -SPAN / 2), hi = Math.min(Math.max(...us), SPAN / 2);
    if (lo >= hi || Math.min(...vs) > BESIDE || Math.max(...vs) < -BESIDE) return [];
    return [`<rect ${attrs({ x: px(lo), y: py(b.height), width: ((hi - lo) * scale).toFixed(1), height: ((b.height - floor - FLOOR) * scale).toFixed(1), style: 'fill:var(--ground);opacity:0.45' })}/>`];
  });
  const bones = parents.flatMap((p, j) => (p < 0 ? [] : [`<line ${attrs({ x1: px(u(pose.joints[p])), y1: py(pose.joints[p][1]), x2: px(u(pose.joints[j])), y2: py(pose.joints[j][1]), style: `stroke:${side(names[j])}` })}/>`]));
  const through = (pose.through ?? []).map((t) => `<line ${attrs({ x1: px(u(t.ends[0])), y1: py(t.ends[0][1]), x2: px(u(t.ends[1])), y2: py(t.ends[1][1]), 'stroke-width': Math.max(5, 2 * t.radius * scale).toFixed(1), style: 'stroke:var(--fail);opacity:0.55' })}/>`
    + `<circle ${attrs({ cx: px(u(t.at)), cy: py(t.at[1]), r: 7, style: 'fill:none;stroke:var(--fail);stroke-width:2' })}/>`);
  const deepest = (pose.through ?? []).reduce((a, t) => (!a || t.depth > a.depth ? t : a), null), head = pose.joints[names.indexOf('Head')];
  return [
    `<rect ${attrs({ x: x0, y: y0, width: SPAN * scale, height: HEIGHT * scale, style: 'fill:var(--card)' })}/>`, outline(behind, 'fill:var(--ground);opacity:0.45'), ...beside,
    outline(under, 'fill:var(--ground)'),
    `<g stroke-linecap="round">${through.join('')}</g>`,
    `<g stroke-width="2.5" stroke-linecap="round">${bones.join('')}</g>`,
    head ? `<circle ${attrs({ cx: px(u(head)), cy: py(head[1]), r: 5, style: 'fill:var(--mid)' })}/>` : '',
    `<text ${attrs({ x: x0 + 4, y: y0 + 12 })}>${pose.t.toFixed(2)} s${pose.move ? ` ${escape(pose.move)}` : ''}</text>`,
    deepest ? `<text ${attrs({ x: x0 + 4, y: y0 + 26, style: 'fill:var(--fail)' })}>${escape(deepest.part)} ${(deepest.depth * 100).toFixed(0)} cm</text>` : '',
  ].join('');
}

// the sheet: per scenario a row for each run (runs: [{ runtime, poses: { [scenario id]: sheetPoses } }]), FRAMES tiles a row,
// `zoom` times the usual size
export function sheetSvg({ scenarios, runs, zoom = 1 }) {
  const scale = SCALE * zoom, w = SPAN * scale, h = HEIGHT * scale, rows = scenarios.flatMap((s) => runs.map((r) => [s, r]));
  const width = LABEL + FRAMES * (w + GAP), height = rows.length * (h + GAP);
  const row = ([s, r], k) => {
    const y = k * (h + GAP), poses = r.poses[s.id], label = `<text ${attrs({ x: 6, y: y + 18, 'font-weight': 600 })}>${escape(s.name)}</text><text ${attrs({ x: 6, y: y + 34 })}>${escape(r.runtime)}</text>`;
    if (!poses) return `${label}<text ${attrs({ x: LABEL + 6, y: y + 18 })}>not run</text>`;
    // (each tile framed on the ground under its pose, so a body that drops off a height stays in view)
    const floorOf = (p) => Math.min(p.profile?.ground[SPAN * STEPS / 2] ?? p.at[1], ...p.joints.map((j) => j[1]));
    return label + poses.poses.map((p, i) => tile(poses, p, s.heading ?? 0, LABEL + i * (w + GAP), y, scale, floorOf(p))).join('');
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" ${attrs({ width, height, viewBox: `0 0 ${width} ${height}`, 'font-size': 11, style: 'fill:var(--foreground);font-family:var(--font-sans)' })}>${rows.map(row).join('')}</svg>`;
}
