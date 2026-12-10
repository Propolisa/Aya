// The town: a small town quarter laid out for every traversal the data has, at the
// sizes its takes were recorded at, among buildings that close it in. North, a raised terrace up a staircase of 15 cm
// risers (Camargo's) and a 7 degree ramp (within the lab's slopes), its front a 0.9 m ledge, a shop on it to climb by
// an annex and a crate; west, behind a garden wall (with a gate) to climb, a café courtyard with chairs, tables,
// benches and planters; east, a yard of rails to vault, blocks to step up, two to climb and a loading dock with its stairs;
// rooftops across gaps north of the dock; south, a street falling at 5 degrees to a lower square, parked cars along it and a grassy bank beside it;
// south-east, a corner for climbing, balancing and swinging: a climbing wall, a beam, a lamp post, a trunk, a bar and a crag.
// Gates in the ring of buildings lead out to the outskirts (outskirts.js), whose ground and things it adds to its own.
import { outskirtsHeight, outskirtsColor, buildOutskirts, WATER, EXTENT } from './outskirts.js';
export { WATER, EXTENT };
const PI = Math.PI, STREET = { top: -6, bottom: -26, grade: Math.tan(5 * PI / 180) }, RAMP = { x: [7, 9], z: [3, 10], rise: 0.9 };
const street = (z) => -STREET.grade * (STREET.top - Math.min(STREET.top, Math.max(z, STREET.bottom)));
const ramp = (x, z) => (x < RAMP.x[0] || x > RAMP.x[1] || z < RAMP.z[0] || z > RAMP.z[1] ? 0 : (z - RAMP.z[0]) / (RAMP.z[1] - RAMP.z[0]) * RAMP.rise);
const bank = (x, z) => 1.2 * Math.exp(-((x - 17) ** 2 + (z + 15) ** 2) / 18);
// (the crag: 2.4 m up over 3 m, some 38 degrees, too steep to walk and not yet a wall: clambered on hands and feet)
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const crag = (x, z) => 2.4 * smooth(19, 22, x) * smooth(-13, -12, z) * (1 - smooth(-8, -7, z));
const coreHeight = (x, z) => street(z) + ramp(x, z) + bank(x, z) + crag(x, z);
export const townHeight = (x, z) => coreHeight(x, z) + outskirtsHeight(x, z);
// the ground's colour: paving, the street's asphalt, the courtyard's gravel, grass on the bank
export const townColor = (x, z) => outskirtsColor(x, z) ?? (bank(x, z) > 0.05 ? [0.36, 0.52, 0.3] : x < -11 && x > -23 && z > -6 && z < 10 ? [0.66, 0.6, 0.5] : z < STREET.top && z > STREET.bottom && Math.abs(x) < 4 ? [0.3, 0.3, 0.32] : [0.6, 0.59, 0.56]);
export const TOWN_START = [0, 0, 0];

// where the ground steps and a coarser grid would slope (the ramp's sides): a finer patch; elsewhere a cell's size by place
export const TOWN_PATCHES = [{ x: [6.5, 9.5], z: [2.5, 10], cell: 0.05 }];
export const townCell = (x, z) => (Math.abs(x) < 32 && z > -44 && z < 30 ? 0.25 : 0.5);

// the layout, through the world's box(x, z, width, depth, height over the ground at the centre, look, tags, yaw),
// chair(x, z, yaw), markup (zone, link, touch, item, anchor: traversal.js, affordances.js) and decor (drawn only);
// heights at the centre, so a box on the terrace counts the terrace's 0.9 m
export function buildTown(box, chair, markup, decor) {
  const T = 0.9; // the terrace
  // north: the staircase (6 risers, 0.3 m treads), the terrace and its wings either side of the stairs
  for (let i = 0; i < 6; i++) box(0, 10 + 0.15 + i * 0.3, 6, 0.3, 0.15 * (i + 1), 'stone');
  box(0, 16.9, 20, 10.2, T, 'stone'); box(-6.5, 10.9, 7, 1.8, T, 'stone'); box(6.5, 10.9, 7, 1.8, T, 'stone');
  // the shop on the terrace (a 2 m roof over it), its annex (1.4 m) and a crate (0.6 m) before it, the taller house beside
  box(-4, 19, 12, 6, T + 2, 'brick'); box(-8, 14.8, 4, 2.4, T + 1.4, 'roof'); box(1, 15.4, 0.8, 0.8, T + 0.6, 'wood');
  box(6, 19, 8, 6, T + 3.5, 'plaster');
  // a crate to pick up and carry, on the plaza by the stairs
  markup.item({ name: 'crate', x: 3, z: 6, size: [0.7, 0.4, 0.45] });
  // things to reach and touch: the house's intercom by its door, a parcel on a café table, a sign's hook on the dock
  markup.touch({ name: 'intercom', x: 6.6, y: T + 1.35, z: 15.97 }); markup.touch({ name: 'parcel', x: -15, y: 0.82, z: 0.25 }); markup.touch({ name: 'hook', x: 14.2, y: 1.95, z: 8.47 });
  // a raised hand on a post by the start, to high five (Aya's High Five behaviour; tagged so touching passes it by)
  markup.touch({ name: 'raised hand', x: 2.5, y: 1.55, z: -2, tags: ['high-five'], post: true });
  // west: the garden wall (1.8 m, a gate at z 0 to 2), the courtyard's tables (each with a chair beside it), benches,
  // planters and a low wall
  box(-11, -3, 0.3, 6, 1.8, 'brick'); box(-11, 6, 0.3, 8, 1.8, 'brick');
  for (const [x, z] of [[-15, 4], [-15, 0], [-19, 4], [-19, 0]]) { box(x, z, 0.7, 0.7, 0.75, 'wood'); chair(x + 1, z, -PI / 2); chair(x - 1, z, PI / 2); }
  markup.zone({ name: 'café tables', x: [-20.6, -13.4], z: [-0.8, 4.8], parkour: false }); // (people dine there: walked through, never vaulted)
  box(-17, 8, 2, 0.4, 0.45, 'wood'); box(-17, -4, 2, 0.4, 0.45, 'wood');
  box(-13, -4.5, 1.2, 1.2, 0.5, 'stone'); box(-21.5, 7.5, 1.2, 1.2, 0.5, 'stone');
  box(-21, -2, 0.3, 4, 0.9, 'stone');
  // east: rails to vault (0.6, 0.9, 1 m), blocks stepping up 0.4 at a time, two to climb (1.6 and 2 m) and the
  // loading dock (1.2 m) with its stairs at its west end
  box(13, -1, 3, 0.15, 0.6, 'metal'); box(13, 2, 3, 0.15, 0.9, 'metal'); box(13, 5, 3, 0.15, 1, 'metal');
  [0.4, 0.8, 1.2].forEach((h, i) => box(18, -2 + i * 1.6, 1.6, 1.6, h, 'concrete'));
  box(19, -5, 1.2, 1.2, 1.6, 'concrete'); box(15, -5, 1.2, 1.2, 2, 'concrete');
  box(17, 10.5, 8, 4, 1.2, 'concrete'); for (let i = 0; i < 8; i++) box(10.75 + i * 0.3, 10, 0.3, 2, 0.15 * (i + 1), 'concrete');
  // north of the dock, rooftops across gaps: 1.5 m to a roof level with it, then 2 m to one 0.4 m higher, that one up to
  // the building behind (no slot to fall into)
  box(17, 15.25, 6, 2.5, 1.2, 'roof'); box(17, 20.25, 6, 3.5, 1.6, 'roof');
  // south: cars parked down the street (1.4 m)
  for (const [x, z] of [[-5.5, -10], [-5.5, -16.5], [5.5, -13]]) box(x, z, 1.8, 4.2, 1.4, 'car');
  // south-east, past the bank: a climbing wall (4 m, tagged to climb), a beam (0.2 m wide, 0.5 m up), a lamp post and a
  // tree's trunk to climb, a bar between two uprights to swing from (laid by hand: nothing overhead has a shape), and the
  // crag north of them (the terrain's)
  box(21, -20, 3, 0.5, 4, 'brick', { climb: true }); box(12.5, -21, 4, 0.2, 0.5, 'wood');
  box(9, -18, 0.2, 0.2, 3.5, 'metal'); box(9.5, -23, 0.4, 0.4, 4.5, 'bark');
  const barY = townHeight(14, -17) + 2.2; box(13, -17, 0.1, 0.1, 2.2, 'metal', { deny: ['pole'] }); box(15, -17, 0.1, 0.1, 2.2, 'metal', { deny: ['pole'] });
  markup.anchor({ kind: 'bar', name: 'bar', from: [13, barY, -17], to: [15, barY, -17], radius: 0.025 });
  // the buildings around (too tall to climb), with a gate out each way: north between the house and the dock's
  // rooftops (not behind them: a run across the roofs would run on through it), west from the
  // courtyard, east from the yard, south where the street runs on
  for (const [x, z, w, d, h] of [[-7.5, 24, 35, 4, 9], [18.5, 24, 13, 4, 9], [-25, -3.5, 4, 31, 7], [-25, 21, 4, 12, 7], [25, 14, 4, 26, 8], [25, -11, 4, 16, 8],
    [-16, -18, 16, 20, 6], [14, -28, 16, 6, 6], [-14, -36, 22, 4, 8], [14, -36, 22, 4, 8]]) box(x, z, w, d, h, 'plaster');
  buildOutskirts(box, markup, decor, townHeight);
}

export const town = {
  id: 'town', name: 'Town', describe: 'A town quarter laid out for every traversal, with outskirts, water and woods around it', look: 'outdoors',
  extent: EXTENT, start: TOWN_START, terrain: townHeight, color: townColor, cell: townCell, patches: TOWN_PATCHES, water: WATER,
  build: ({ box, chair, decor, ...markup }) => buildTown(box, chair, markup, decor),
};
