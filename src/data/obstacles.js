// The clips' obstacle labels (src/corpus/obstacles: contacts, obstacles, warp targets, moves and quality per clip, GET
// /api/data/obstacles) and the owner's edits over them, kept in each clip's review: a clip's labels are the owner's
// obstacles where they set any, else the inferred ones. Plain functions, so tests and rules read them as the view does.
import { shallowRef } from 'vue';

export const obstacleIndex = shallowRef(null);
let loading = null;
export const loadObstacles = () => (loading ??= fetch('/api/data/obstacles').then(async (r) => {
  if (!r.ok) throw new Error(await r.text());
  obstacleIndex.value = Object.freeze(await r.json());
}).catch(() => { loading = null; }));

// the obstacle kinds a label may have, and what each holds
export const KINDS = { box: 'Box: a top to vault, mantle or stand on', wall: 'Wall: a face to run along or kick off', edge: 'Edge: a rail or lip to hang from' };

// a clip's labels with the owner's obstacles over the inferred ones; `owner` when they set them
export function labelsOf(inferred, review) {
  if (!inferred) return null;
  const own = review?.obstacles;
  return own ? { ...inferred, obstacles: own.list, owner: true, accepted: own.accepted } : { ...inferred, owner: false, accepted: false };
}

// an obstacle edited: its kind, top, depth (a box's along the way, its front face kept) or moved along the way
export function edited(o, { type, top, depth, shift = 0 }) {
  const out = { ...o, ...(type && { type }) }, u = [Math.sin(o.yaw ?? 0), Math.cos(o.yaw ?? 0)];
  if (top != null && o.top != null) { const bottom = o.centre[1] - o.size[1] / 2; out.top = top; out.size = [o.size[0], top - bottom, o.size[2]]; out.centre = [o.centre[0], (top + bottom) / 2, o.centre[2]]; }
  if (depth != null && o.size) { const grow = (depth - o.size[2]) / 2; out.size = [out.size[0], out.size[1], depth]; out.depth = depth; out.centre = [out.centre[0] + u[0] * grow, out.centre[1], out.centre[2] + u[1] * grow]; }
  if (shift) for (const k of ['centre', 'at']) if (out[k]) out[k] = [out[k][0] + u[0] * shift, out[k][1], out[k][2] + u[1] * shift];
  return out;
}

// a side view of labels along the way the clip travels: each point as [along, up] from its first contact
export function sideOf(labels) {
  const cs = labels.contacts, a = cs[0]?.at ?? [0, 0, 0], b = cs.at(-1)?.at ?? [0, 0, 1], h = Math.atan2(b[0] - a[0], b[2] - a[2]), u = [Math.sin(h), Math.cos(h)];
  const along = (p) => (p[0] - a[0]) * u[0] + (p[2] - a[2]) * u[1];
  const box = (o) => { const c = Math.cos(o.yaw), s = Math.sin(o.yaw), xs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => along([o.centre[0] + c * i * o.size[0] / 2 + s * j * o.size[2] / 2, 0, o.centre[2] - s * i * o.size[0] / 2 + c * j * o.size[2] / 2])); return [Math.min(...xs), Math.max(...xs)]; };
  return { along, box };
}
