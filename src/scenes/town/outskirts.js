// The town's outskirts, around its ring of buildings (out through gates in it), place by place (PLACES): south, the street
// runs on down to a river with a bridge and stepping stones, a playground on the way, a farm across it and a lake with a
// jetty to the east; west, a forest on rolling hills below a cliff with a rock face and ledges to climb and a slope to
// clamber; north-west, a ruined castle; north, a quarry of terraced ledges and a high rock over a pool; north-east, a
// boulder field; east, a container yard and a building site. Laid with the town's builder (town.js) on the features of
// features.js; sizes are the motion library's (vaults of 0.6 to 1 m, climbs to 2 m, gaps to 3 m), and bigger where a
// wall or a pole is to be climbed.
import { sum, hill, plateau, channel, basin, roughness, outside, lake, river, smoothstep, alongLine } from '../features.js';

export const EXTENT = 110; // (m from the centre to the world's edge)
const TOWN = { x: [-27, 27], z: [-38, 26] }, ROAD = [[0, -38], [0, -60], [2, -66]];
const RIVER = [[-110, -72], [-60, -68], [-20, -71], [0, -70], [30, -74], [70, -72], [110, -76]], RIVER_LEVEL = [-3.2, -3.8];
const LAKE = { x: 62, z: -50, r: 16 }, POOL = { x: -34, z: 62, r: 7 };
// (the road's fall below the town's lower square, which the town's own ground already stands at: 3 cm a metre)
const roadFall = (z) => -0.03 * Math.max(0, -38 - z);
const ground = sum(
  outside(TOWN.x, TOWN.z, 8, sum(
    roughness(1.6, 14, 3), roughness(0.35, 3, 5),
    plateau([-95, -62], [-30, 20], 7, 2.5), // the west cliff: a 7 m rock wall facing the forest, its north end a slope
    plateau([-62, -50], [12, 20], 3.5, 6), // (its clamber up from the forest: 3.5 m over 6 m)
    hill(-45, -10, 3, 18), hill(-40, 30, 2.5, 14), // the forest's hills
    plateau([20, 50], [40, 60], 1.5, 0.3), plateau([24, 46], [44, 58], 1.5, 0.3), plateau([28, 42], [48, 56], 1.5, 0.3), // the quarry's terraces
    hill(-34, 72, 4, 6), // the high rock over the pool
    plateau([35, 100], [-25, 30], 0.2, 2), // the container yard's hard standing
  )),
  (x, z) => roadFall(z) * smoothstep(-38, -44, z), // the land falling south with the road
  channel(RIVER, 2.6, 7, 3), basin(LAKE.x, LAKE.z, 3, LAKE.r - 3, 5), basin(POOL.x, POOL.z, 2.5, POOL.r - 2, 2),
);
// the outskirts' ground over the town's (the road keeping its own fall through the rough ground, 6 m wide with 2 m shoulders)
export const outskirtsHeight = (x, z) => { const h = ground(x, z); if (z > -38) return h; const k = smoothstep(3, 5, alongLine(ROAD, x, z).distance); return roadFall(z) * (1 - k) + h * k; };
export const WATER = [river('river', RIVER, 8, ...RIVER_LEVEL), lake('lake', LAKE.x, LAKE.z, LAKE.r, -2.9), lake('pool', POOL.x, POOL.z, POOL.r, -1.6)];
// the ground's colour outside the town: sand by the water, rock on the cliff and in the quarry, asphalt on the road,
// concrete in the yard, grass elsewhere (null inside the town, which colours its own)
export function outskirtsColor(x, z) {
  if (x >= TOWN.x[0] && x <= TOWN.x[1] && z >= TOWN.z[0] && z <= TOWN.z[1]) return null;
  if (z < -38 && alongLine(ROAD, x, z).distance < 3) return [0.3, 0.3, 0.32];
  if (WATER.some((w) => w.contains(x, z)) || alongLine(RIVER, x, z).distance < 7 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 3) return [0.76, 0.7, 0.52];
  if ((x < -60 && x > -97 && z > -32 && z < 22) || (x > 18 && x < 52 && z > 38 && z < 62)) return [0.5, 0.48, 0.45];
  if (x > 33 && z > -27 && z < 32) return [0.52, 0.52, 0.5];
  return [0.34, 0.5, 0.28];
}

// the outskirts' things, place by place: each place is a function of the builder ({ box(x, z, width, depth, height over
// the ground, look, tags, yaw), markup, decor, heightAt, random }), so a new place is one more entry in PLACES
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clear = (x, z) => !WATER.some((w) => w.contains(x, z)) && alongLine(ROAD, x, z).distance > 6;
// (a bar between two uprights, laid as an anchor: the uprights are neither poles to climb nor beams)
const bar = ({ box, markup, heightAt }, name, [x0, z0], [x1, z1], h) => {
  const y = heightAt((x0 + x1) / 2, (z0 + z1) / 2) + h, upright = { deny: ['pole', 'beam'] };
  box(x0, z0, 0.1, 0.1, h, 'metal', upright); box(x1, z1, 0.1, 0.1, h, 'metal', upright);
  markup.anchor({ kind: 'bar', name, from: [x0, y, z0], to: [x1, y, z1], radius: 0.025 });
};
const PLACES = {
  // the bridge over the river (a deck 1.2 m over the water, railings to balance along) and stepping stones upstream
  river({ box, heightAt }) {
    const deck = RIVER_LEVEL[0] + 1.2 - heightAt(0, -70);
    box(0, -70, 4, 12, deck, 'wood'); box(-2.1, -70, 0.15, 12, deck + 1, 'wood'); box(2.1, -70, 0.15, 12, deck + 1, 'wood');
    for (let k = 0; k < 6; k++) { const x = -40 + (k % 2) * 0.5, z = -74.5 + k * 1.8; box(x, z, 0.8, 0.8, RIVER_LEVEL[0] + 0.3 - heightAt(x, z), 'rock'); }
  },
  // the lake: a jetty out over it (0.8 m over the water) to jump in from, a diving block at its end, a raft out on it
  lake({ box, heightAt }) {
    for (let k = 0; k < 6; k++) { const x = LAKE.x - LAKE.r + 2 + k * 2; box(x, LAKE.z, 2, 2.4, -2.9 + 0.8 - heightAt(x, LAKE.z), 'wood'); }
    box(LAKE.x - LAKE.r + 14, LAKE.z, 1, 1, -2.9 + 1.6 - heightAt(LAKE.x - LAKE.r + 14, LAKE.z), 'wood');
    box(LAKE.x + 5, LAKE.z + 5, 3, 3, -2.9 + 0.3 - heightAt(LAKE.x + 5, LAKE.z + 5), 'wood');
  },
  // the forest: trunks to climb (crowns drawn above), fallen logs to balance along, boulders to vault or climb
  forest({ box, decor, heightAt, random }) {
    for (let n = 0; n < 140; n++) {
      const x = -30 - random() * 62, z = -60 + random() * 110; if (!clear(x, z) || (x < -60 && z > -32 && z < 22)) continue;
      const t = 4 + random() * 6, w = 0.3 + random() * 0.3; box(x, z, w, w, t, 'bark'); decor({ shape: 'crown', at: [x, heightAt(x, z) + t + 1, z], size: 2.5 + random() * 2.5 });
    }
    for (let n = 0; n < 24; n++) { const x = -32 - random() * 55, z = -55 + random() * 100; if (clear(x, z)) box(x, z, 4 + random() * 5, 0.4, 0.45 + random() * 0.35, 'bark', null, random() * Math.PI); }
    for (let n = 0; n < 30; n++) { const x = -30 - random() * 58, z = -58 + random() * 105, s = 0.8 + random() * 1.8; if (clear(x, z)) box(x, z, s, s * (0.7 + random() * 0.6), 0.6 + random() * 1.8, 'rock', null, random() * Math.PI); }
  },
  // the west cliff: a rock face to climb along its foot, ledges up it 1.8 m apart, boulders fallen below
  cliff({ box, random }) {
    for (let z = -26; z <= 14; z += 8) box(-60.6, z, 1.2, 7.5, 7.2, 'rock', { climb: true });
    for (const [z, h] of [[-30, 1.8], [-29, 3.6], [-30, 5.4], [18, 1.8], [19, 3.6]]) box(-59.6, z, 0.8, 2, h, 'rock');
    for (let n = 0; n < 8; n++) { const z = -28 + random() * 44, s = 1 + random() * 1.5; box(-57 + random() * 3, z, s, s, 0.8 + random() * 1.2, 'rock', null, random() * Math.PI); }
  },
  // the quarry: its terrace walls are the ground's 1.5 m steps; loose blocks on its floor and a heap of them to climb
  quarry({ box }) {
    for (const [x, z, s, h] of [[30, 42, 1.2, 0.9], [36, 41, 1.6, 1.4], [44, 45, 1, 0.6], [22, 52, 1.4, 1.1], [33, 52, 2, 2], [35, 53.5, 1.4, 3]]) box(x, z, s, s, h, 'rock');
  },
  // the container yard: 2.4 x 6 x 2.6 m containers stacked one to three high, gaps of 1 to 2.5 m between rows, a pipe
  // rack to balance along, fences to vault, the water tower's legs to climb and its rail to swing from
  yard(ctx) {
    const { box, heightAt, markup } = ctx, looks = ['container', 'container2', 'container3'];
    [[42, -15, 1], [42, -7.4, 2], [45.5, -15, 1], [49.5, -10, 2], [53, -10, 1], [57, -2, 1], [57, 5.5, 2], [61, 5.5, 1], [66, -12, 2], [66, -4, 3], [70, -4, 1], [46, 4, 1], [46, 10.5, 2]]
      .forEach(([x, z, n], i) => box(x, z, 2.4, 6, 2.6 * n, looks[i % 3], i % 2 ? { climb: true } : null));
    for (const z of [16, 17]) box(48, z, 14, 0.3, 1, 'metal');
    for (const [x, z, l, yaw] of [[38, 22, 10, 0], [74, 0, 12, Math.PI / 2], [82, 18, 8, 0.4]]) box(x, z, l, 0.1, 1.1, 'metal', null, yaw);
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) box(78 + dx, -20 + dz, 0.3, 0.3, 8, 'metal');
    markup.anchor({ kind: 'bar', name: 'tower rail', from: [76, heightAt(78, -20) + 8.2, -22], to: [80, heightAt(78, -20) + 8.2, -22], radius: 0.03 });
  },
  // the playground, south-west of the town's gate: overhead bars, a climbing frame of poles, a zigzag of beams, stepping
  // posts rising and falling, a low wall to run along
  playground(ctx) {
    const { box } = ctx;
    for (let k = 0; k < 7; k++) bar(ctx, `overhead bar ${k + 1}`, [-20 + k * 0.45, -46], [-20 + k * 0.45, -44.8], 2.1);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) box(-12 + i * 1.2, -48 + j * 1.2, 0.08, 0.08, 2.6, 'metal');
    [[-18, -52, 0], [-15.6, -51, 0.8], [-13.4, -52.2, -0.7]].forEach(([x, z, yaw]) => box(x, z, 2.6, 0.15, 0.45, 'wood', null, yaw));
    [0.3, 0.5, 0.7, 0.9, 0.7, 0.5].forEach((h, k) => box(-22 + k * 0.9, -54, 0.35, 0.35, h, 'wood'));
    box(-9, -55, 8, 0.3, 0.8, 'brick');
  },
  // the ruined castle, north-west: curtain walls to climb (broken to different heights, their tops to walk along), two
  // towers with ledges up their sides, a row of fallen blocks in the bailey
  ruins({ box }) {
    for (const [x, z, w, d, h] of [[-70, 50, 20, 1, 4], [-70, 74, 20, 1, 3], [-80, 62, 1, 24, 4.5], [-60, 56, 1, 12, 2.4], [-60, 70.5, 1, 7, 3.2], [-62, 66, 4, 1, 1.2]]) box(x, z, w, d, h, 'stone', { climb: true });
    for (const [x, z] of [[-80, 50], [-80, 74]]) { box(x, z, 3, 3, 8, 'stone', { climb: true }); box(x + 1.8, z, 0.6, 1.2, 2, 'stone'); box(x + 1.8, z + 1.6, 0.6, 1.2, 4, 'stone'); }
    for (let k = 0; k < 6; k++) box(-74 + k * 2.5, 62, 1.2, 1.2, 0.5 + (k % 3) * 0.6, 'stone');
  },
  // the farm across the river: hay bales stacked to climb, fences to vault, a barn whose walls climb, a silo
  farm({ box, random }) {
    for (let n = 0; n < 12; n++) box(-20 + (n % 4) * 1.4, -90 - Math.floor(n / 4) * 1.4, 1.2, 1.2, n % 3 ? 1 : 2, 'hay');
    for (const [x, z, l, yaw] of [[-5, -86, 20, 0], [-15, -100, 16, Math.PI / 2], [5, -100, 16, Math.PI / 2]]) box(x, z, l, 0.12, 1.1, 'wood', null, yaw);
    box(18, -95, 10, 14, 6, 'barn', { climb: true }); box(26, -88, 3, 3, 9, 'metal');
    for (let n = 0; n < 6; n++) box(-8 + random() * 20, -104 - random() * 4, 1.2, 1.2, 1, 'hay');
  },
  // the boulder field, north-east: rocks of every size to vault, climb onto and jump between
  boulders({ box, random }) {
    for (let n = 0; n < 40; n++) { const x = 60 + random() * 40, z = 40 + random() * 50, s = 0.6 + random() * 2.6; box(x, z, s, s * (0.6 + random() * 0.8), 0.4 + random() * 2.4, 'rock', null, random() * Math.PI); }
  },
  // the building site, east of the yard: scaffold poles in pairs, a stack of pipes, a crane's mast with a rail to swing from
  site(ctx) {
    const { box } = ctx;
    for (let k = 0; k < 5; k++) { box(88 + k * 2, -34, 0.08, 0.08, 6, 'metal'); box(88 + k * 2, -32, 0.08, 0.08, 6, 'metal'); }
    for (const [z, h] of [[-36, 0.4], [-36.5, 0.8], [-37, 0.4]]) box(92, z, 10, 0.4, h, 'metal');
    box(100, -26, 0.6, 0.6, 14, 'metal'); bar(ctx, 'crane rail', [98, -24], [102, -24], 2.4);
  },
};
export function buildOutskirts(box, markup, decor, heightAt) {
  const random = seeded(17);
  for (const place of Object.values(PLACES)) place({ box, markup, decor, heightAt, random });
}
