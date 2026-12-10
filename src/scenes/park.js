// The park, the main demo's world: rolling terrain, flat around the start, a 10 degree ramp and a staircase of the
// takes' 15 cm risers behind it, a staircase of blocks, 26 platforms scattered by the same seed, two barriers to vault
// beside the start and two chairs.
const PI = Math.PI, TAU = 2 * PI;
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const spawnCalm = (x, z) => Math.min(1, Math.hypot(Math.max(0, Math.abs(x) - 4), Math.max(0, z - 10, -3 - z)) / 6) ** 2;
const RAMP = { x: -2.25, halfWidth: 0.75, from: 4, to: 8, landing: 9.5, grade: Math.tan(10 * PI / 180) };
const rampHeight = (x, z) => (Math.abs(x - RAMP.x) > RAMP.halfWidth || z < RAMP.from || z > RAMP.landing ? 0 : Math.min(z, RAMP.to) - RAMP.from);
const terrain = (x, z) => rampHeight(x, z) * RAMP.grade + spawnCalm(x, z) * (1.6 * Math.sin(x * 0.11 + 0.7) * Math.cos(z * 0.09 + 0.3) + 0.7 * Math.sin(x * 0.27 + z * 0.19) + 0.25 * Math.sin(x * 0.63 - z * 0.51));

export const park = {
  id: 'park', name: 'Park', describe: 'Rolling terrain with a ramp, stairs, scattered platforms and barriers to vault', look: 'outdoors',
  extent: 70, start: [0, 0, 0], terrain,
  build({ box, chair }) {
    for (let i = 0; i < 5; i++) box(6 + i * 1.4, 4, 1.4, 3, 0.4 * (i + 1));
    for (let i = 0; i < 8; i++) box(2.25, 4.15 + i * 0.3, 1.5, 0.3, 0.15 * (i + 1));
    box(2.25, 6.4 + 0.75, 1.5, 1.5, 1.2);
    // (the same field on every load, as the main demo's)
    const place = seeded(11);
    for (let i = 0; i < 26; i++) { const angle = place() * TAU, dist = 10 + place() * 40; box(Math.cos(angle) * dist, Math.sin(angle) * dist, 2 * (0.8 + place() * 2.2), 2 * (0.8 + place() * 2.2), 0.4 + place() * 0.8); }
    box(-6, 5, 1.4, 0.4, 0.5); box(-6, 9, 1.4, 0.4, 0.9);
    chair(2.5, -2.5, PI); chair(3.4, -2.5, PI);
  },
};
