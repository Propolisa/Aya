// What the Atlas draws from an export, small enough to send whole: the clips, each cycle's place on the PCA map, and
// each clip's measures. The dev server makes it once from the export (server/atlas.js).
import { MEASURES } from './measures.js';
import { libraryKey } from '../motions/clip-keys.js';

const round = (v) => (Number.isFinite(v) ? +v.toPrecision(5) : null);

// each measure's mean over a clip's cycles or moves that have it, one value (or null) per clip
function measuresOf(x, index) {
  const items = { cycle: x.parts, move: x.events };
  return Object.fromEntries(MEASURES.map((m) => {
    const sum = new Float64Array(x.clips.length), count = new Uint32Array(x.clips.length);
    for (const item of items[m.of]) {
      const c = index.get(item.clip), v = m.value(item);
      if (c !== undefined && Number.isFinite(v)) { sum[c] += v; count[c]++; }
    }
    return [m.id, Array.from(sum, (s, c) => (count[c] ? round(s / count[c]) : null))];
  }));
}

// a map's clips found by library key where both sides know it, else by name: (key, name) => the clip's index
export function clipFinder(clips) {
  const byKey = new Map(clips.flatMap((c, i) => (c.key ? [[c.key, i]] : []))), byName = new Map(clips.map((c, i) => [c.name, i]));
  return (key, name) => (key ? byKey.get(key) : undefined) ?? byName.get(name);
}

// the export (src/training/exports.js, unpacked) as { clips (with their library keys), dots: { x, y, clip }, measures, explained }
export function atlasOf(x) {
  const index = new Map(x.clips.map((c, i) => [c.name, i])), dots = x.dots.filter((d) => index.has(d.clip));
  return {
    explained: x.explainedByMap ?? null,
    clips: x.clips.map((c) => ({ name: c.name, key: libraryKey(c), set: c.set ?? '100style', style: c.style, take: c.take })),
    dots: { x: dots.map((d) => round(d.map[0])), y: dots.map((d) => round(d.map[1])), clip: dots.map((d) => index.get(d.clip)) },
    measures: measuresOf(x, index),
  };
}
