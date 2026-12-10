// Clips drawn small as a pose, Blender's preview of an Action: each Clip by its weight at a share of its length (0 to 1),
// blended joint by joint, the body drawn from the front as an SVG picture. Cached by what it draws, so a preview is made
// again only when its Clips, weights or time change.
import { keptResolver } from './library.js';
import { clipLength } from './graph.js';
import { valuesAt } from '@/motions/assets.js';
import { bodyLines } from './thumbs.js';

const SIZE = 64, KEPT = 400, cache = new Map();
const round = (v) => Math.round(v * 50) / 50;

// (each bone's turn blended over the Clips by weight, hemispheres aligned)
function blended(data, refs, at) {
  const resolve = keptResolver(data), sum = {};
  for (const [id, w] of refs) {
    const clip = resolve(id); if (!clip || !w) continue;
    for (const [bone, q] of Object.entries(valuesAt(id, resolve, at * clipLength(clip, resolve)).body ?? {})) {
      const s = (sum[bone] ??= [0, 0, 0, 0]), sign = s[0] * q[0] + s[1] * q[1] + s[2] * q[2] + s[3] * q[3] < 0 ? -w : w;
      for (let k = 0; k < 4; k++) s[k] += q[k] * sign;
    }
  }
  return Object.fromEntries(Object.entries(sum).map(([bone, q]) => { const l = Math.hypot(...q) || 1; return [bone, q.map((v) => v / l)]; }));
}

// a picture's URL of Clips ([[id, weight]]) at a share of their length, on a skeleton; null without one
export function posePreview(data, refs, at, skeleton) {
  if (!skeleton || !refs.length) return null;
  const key = JSON.stringify([skeleton.names.length, refs.map(([id, w]) => [id, round(w)]), round(at)]);
  if (cache.has(key)) return cache.get(key);
  const lines = bodyLines(skeleton, blended(data, refs, round(at)), SIZE).map(([x1, y1, x2, y2]) => `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`).join('');
  const url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><path d="${lines}" stroke="#e8e8e8" stroke-width="2" stroke-linecap="round" fill="none"/></svg>`)}`;
  if (cache.size >= KEPT) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}
