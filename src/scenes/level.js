// A gym level as a scene (gym.js Level): its boxes, chairs, things to touch and items on flat ground carved by its pools.
import { basin, lake, sum } from './features.js';

// the traversal kinds a box's tags allow (markup.js); a mantle is a climb onto or up
const KINDS = ['vault', 'onto', 'climb', 'down', 'gap'], ALIASES = { mantle: ['onto', 'climb'] };
const markupOf = (tags) => {
  if (tags.includes('no-parkour')) return { parkour: false };
  const allow = tags.flatMap((t) => ALIASES[t] ?? (KINDS.includes(t) ? [t] : []));
  return allow.length ? { allow } : null;
};
// a gym's level (gym.js Level, tags as words) in the scene's own form, which levelScene lays out
export const sceneLevel = ({ boxes, start, chairs = [], touches = [], items = [], water = [] }) => ({
  start, chairs, touches, water, items: items.map(({ name, x, z, size }) => ({ name, x, z, size })),
  boxes: boxes.map(({ x, z, width, depth, height, yaw, tags }) => ({ x, z, width, depth, height, yaw, look: 'stone', tags: markupOf(tags) })),
});

export const levelScene = ({ boxes = [], start = [0, 0, 0], chairs = [], touches = [], items = [], water = [] } = {}) => ({
  id: 'level', name: 'Gym Level', describe: 'A level a gym lays out', look: 'outdoors', extent: 70, start,
  terrain: sum(...water.map((p) => basin(p.x, p.z, p.depth, p.radius, p.bank))),
  water: water.map((p) => lake(p.name, p.x, p.z, p.radius + p.bank, p.level)),
  build({ box, chair, touch, item }) {
    for (const b of boxes) box(b.x, b.z, b.width, b.depth, b.height, b.look, b.tags, b.yaw);
    for (const c of chairs) chair(c.x, c.z, c.yaw);
    touches.forEach((t) => touch({ ...t })); items.forEach((t) => item({ ...t }));
  },
});
