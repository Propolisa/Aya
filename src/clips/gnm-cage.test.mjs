// GNM's head as a face cage mesh type, and faces carried between mesh types. Skipped without GNM's models in the cache.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gnmFile } from '../mocap/engines.js';
import { CANONICAL, MEDIAPIPE, cageFrame } from './face-cage.js';
import { gnmCage, gnmOffsets } from './gnm-cage.js';
import { cageBetween, offsetsBetween, pinnedCage } from './face-cage.js';

const CACHE = fileURLToPath(new URL('../../data/cache/mocap/', import.meta.url));
if (!existsSync(CACHE + gnmFile('gnm/gnm.bin'))) { console.log('gnm cage: skipped, no GNM models in data/cache/mocap'); process.exit(0); }
const read = async (name) => { const b = readFileSync(CACHE + name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const head = await gnmCage(read), near = (a, b, tol, what) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} vs ${b}`);

// (laid on the canonical face: unturned, an eye width across, near every MediaPipe point)
const frame = cageFrame(head.canonical, head);
near(frame.q[0], 1, 1e-3, 'unturned'); near(frame.size, 1, 0.08, 'an eye width across');
const off = CANONICAL.slice(0, 468).map((p) => Math.sqrt(Math.min(...head.canonical.map((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2)))).sort((a, b) => a - b);
assert.ok(off[234] < 0.04 && off[444] < 0.08, `near MediaPipe's face (median ${off[234]}, p95 ${off[444]})`);
assert.ok(gnmOffsets(head, new Float32Array(383)).every((v) => v === 0), 'no expression, no move');

// (a jaw dropped on MediaPipe drops GNM's chin, not its brow, and comes back)
const drop = Float32Array.from(CANONICAL.flatMap(([, y]) => [0, y < -0.9 ? -0.3 * Math.min(1, (-0.9 - y) / 0.4) : 0, 0]));
const g = offsetsBetween(drop, MEDIAPIPE, head), at = (p) => head.canonical.reduce((b, q, i) => ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < (head.canonical[b][0] - p[0]) ** 2 + (head.canonical[b][1] - p[1]) ** 2 + (head.canonical[b][2] - p[2]) ** 2 ? i : b), 0);
near(g[3 * at(CANONICAL[152]) + 1], drop[3 * 152 + 1], 0.04, 'the chin drops'); near(g[3 * at(CANONICAL[9]) + 1], 0, 1e-3, 'the brow stays');
near(offsetsBetween(g, head, MEDIAPIPE)[3 * 152 + 1], drop[3 * 152 + 1], 0.03, 'and back');

// (a cage switched to GNM keeps its place and shape)
const moved = CANONICAL.map(([x, y, z]) => [x * 0.1 + 1, y * 0.1 + 2, z * 0.1]), carried = cageBetween(moved, MEDIAPIPE, head);
assert.ok(carried.every((p, i) => Math.hypot(p[0] - (head.canonical[i][0] * 0.1 + 1), p[1] - (head.canonical[i][1] * 0.1 + 2), p[2] - head.canonical[i][2] * 0.1) < 1e-3), 'carried over');
// (pins: each pinned point where it is pinned, far points left, the lower lip not dragged by a pin on the upper)
const { size } = cageFrame(head.canonical, head), corner = head.from[61], upper = head.from[13], lower = head.from[17];
const pins = [{ point: corner, at: head.canonical[corner].map((v, k) => v + [0, 0.05, 0][k] * size) }, { point: upper, at: head.canonical[upper].map((v, k) => v + [0, 0.04, 0][k] * size) }];
const bent = pinnedCage(head.canonical, head, pins);
for (const { point, at } of pins) assert.ok(Math.hypot(...bent[point].map((v, k) => v - at[k])) < 1e-6 * size, 'pinned');
assert.ok(Math.hypot(...bent[head.from[10]].map((v, k) => v - head.canonical[head.from[10]][k])) < 1e-3 * size, 'far left');
const lifted = pinnedCage(head.canonical, head, pins.slice(1));
assert.ok(Math.abs(lifted[lower][1] - head.canonical[lower][1]) < 1e-3 * size, 'not across the lips');
console.log('gnm cage ok');
