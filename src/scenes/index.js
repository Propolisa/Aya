// Scenes: the worlds a Character plays in, each a module of plain data and functions with no engine in it, so the 3D
// Viewport (src/viewport/world.js) and headless runs (engines/babylon/index.js) lay out the same world. To add one,
// write a module like park.js and list it in SCENES.
//   id, name, describe: as the Scene > World menu shows it
//   look: 'outdoors' (sky, sun, shadows, gridded ground) or 'studio' (a wireframe floor)
//   extent: m from the centre to its edge; start: [x, y, z] where a Character starts
//   terrain(x, z): the ground's height; color(x, z): its colour, [r, g, b] (gridded grass when left out)
//   cell(x, z), patches: m between the ground's points by place, and finer patches (1 m when left out)
//   water: bodies of water, { name, level(x, z), contains(x, z) } (features.js lake, river)
//   build({ box, chair, zone, link, touch, item, anchor, decor }): lays it out; box(x, z, width, depth, height over the
//     ground at its centre, look, tags, yaw), look one of LOOKS, tags its markup (markup.js); chair(x, z, yaw); the rest
//     markup the traversal reads (zone, link), things to touch, carry or hang from, and decor drawn only
import { park } from './park.js';
import { studio } from './studio.js';
import { town } from './town/town.js';
import { levelScene } from './level.js';
import { pool } from './pool.js';

export const SCENES = [park, studio, town, pool];
// a scene by id; 'level' is a gym's level, laid from its data
export const sceneOf = (id, level) => (id === 'level' ? levelScene(level ?? undefined) : SCENES.find((s) => s.id === id) ?? park);

// the boxes' colours by look
export const LOOKS = { stone: [0.62, 0.6, 0.56], brick: [0.6, 0.33, 0.26], roof: [0.42, 0.3, 0.28], wood: [0.52, 0.38, 0.24], plaster: [0.8, 0.76, 0.66], concrete: [0.55, 0.55, 0.55], metal: [0.32, 0.36, 0.4], car: [0.25, 0.4, 0.6], bark: [0.36, 0.27, 0.2], rock: [0.5, 0.48, 0.45], container: [0.62, 0.22, 0.16], container2: [0.18, 0.36, 0.55], container3: [0.3, 0.5, 0.3], hay: [0.85, 0.75, 0.4], barn: [0.55, 0.18, 0.14] };

// the ground laid as meshes: TILE m tiles, each the scene's cell at its centre m between points, its patches finer
const TILE = 40;
export function tilesOf({ extent, cell = () => 1, patches = [] }) {
  const tiles = [];
  for (let x0 = -extent; x0 < extent; x0 += TILE) for (let z0 = -extent; z0 < extent; z0 += TILE) {
    const x = [x0, Math.min(x0 + TILE, extent)], z = [z0, Math.min(z0 + TILE, extent)], at = cell((x[0] + x[1]) / 2, (z[0] + z[1]) / 2);
    const patch = patches.find((p) => p.x[0] >= x[0] && p.x[1] <= x[1] && p.z[0] >= z[0] && p.z[1] <= z[1]);
    const around = patch ? [{ x: [x[0], patch.x[0]], z }, { x: [patch.x[1], x[1]], z }, { x: patch.x, z: [z[0], patch.z[0]] }, { x: patch.x, z: [patch.z[1], z[1]] }] : [{ x, z }];
    tiles.push(...(patch ? [patch] : []), ...around.filter((t) => t.x[1] > t.x[0] && t.z[1] > t.z[0]).map((t) => ({ ...t, cell: at })));
  }
  return tiles;
}
