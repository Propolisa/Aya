// How wet a head's hair is where no strand of the solver's carries it: points all over the head, in its own space, that soak, drip and dry by the solver's own rule for a point (avbd/kernels.js water), and show it as a strand's do.
import { water as soaked } from '../cloth/avbd/kernels.js';

const B = () => globalThis.BABYLON;
// (points a side, 3 cm apart on a head; how far across the water's surface its film comes, m, and a height it is never at; how soon the salt in a hair is as much as in the water it is under, s: as fast as it soaks, so the sea leaves its own there and a river takes it out)
const SIDE = 8, FILM = 0.01, STEEPS = 0.4;
export const DRY = -1e6;

/** what `count` points show of the water they had: shown(i, soak, y) for one soaked so far at a height, { film, dried, salt } each 0 to 1; about({ over, salt, past }) first: the water's height, its salt and how long since last, s; `been` holds the wettest each has been, then how wet each is, then its salt */
export function showing(count) {
  const been = new Float32Array(3 * count); let over = DRY, salted = 0, steeped = 0;
  return { been, about(now) { over = now.over; salted = now.salt; steeped = steepedIn(now.past); }, shown(i, soak, y) { const air = airAt(y, over), s = 2 * count + i; been[i] = Math.max(been[i], soak); been[count + i] = soak; been[s] += (salted - been[s]) * steeped * (1 - air); return { film: soak * air, dried: been[i] * (1 - soak), salt: been[s] }; } };
}
export const steepedIn = (past) => 1 - Math.exp(-past / STEEPS), airAt = (y, over) => Math.min(1, Math.max(0, 0.5 + (y - over) / FILM));
/** the same in WGSL, how much of a point at a height is in the air */
export const airCode = (y, over) => `clamp(0.5 + (${y} - ${over}) / ${FILM}, 0.0, 1.0)`;

/** the head's hair in a cube of its space, `middle` and `half` its side: { texture, middle, half }, which hair-shade.js reads; step(dt, place, about) with that space's place (a matrix by columns), comb(), drop() */
export function soaksOf(view, { middle, half }, { absorbs, dries, density }) {
  const n = SIDE ** 3, C = B().Constants, bytes = new Uint8Array(4 * n), shows = showing(n), one = (v) => new Float32Array(1).fill(v);
  const at = Float32Array.from({ length: 3 * n }, (_, k) => middle[k % 3] + half * ((2 * (Math.floor(Math.floor(k / 3) / SIDE ** (k % 3)) % SIDE) + 1) / SIDE - 1));
  const texture = Object.assign(new (B().RawTexture3D)(bytes, SIDE, SIDE, SIDE, C.TEXTUREFORMAT_RGBA, view, false, false, C.TEXTURE_BILINEAR_SAMPLINGMODE, C.TEXTURETYPE_UNSIGNED_BYTE), { wrapU: 0, wrapV: 0, wrapR: 0 });
  const W = { dt: 0, instance: new Uint32Array(n), instanceCovers: one(1), instanceAsleep: one(0), instanceWater: new Float32Array(3), instanceShift: new Float32Array(3), instanceDensity: one(density), instanceAbsorbs: one(absorbs), instanceDries: one(1 / dries), instanceFibre: one(1), instanceCarry: one(0), instanceFrame: new Float32Array(12), mass: new Float32Array(n).fill(1), heft: new Float32Array(n), wet: new Float32Array(n), weighs: new Float32Array(n), contactOffset: new Float32Array(n), ...Object.fromEntries(['normal', 'contactT', 'contactN', 'x', 'v'].map((k) => [k, new Float32Array(3 * n)])) };
  return {
    texture, middle, half,
    step(dt, M, { water = null, salt = 0 }) {
      const over = water ?? DRY; if (over === DRY && !shows.been.some((v) => v > 0)) return; W.dt = dt; W.instanceWater[0] = over; shows.about({ over, salt, past: dt });
      for (let i = 0; i < n; i++) { for (let r = 0; r < 3; r++) W.x[3 * i + r] = M[r] * at[3 * i] + M[4 + r] * at[3 * i + 1] + M[8 + r] * at[3 * i + 2] + M[12 + r]; soaked(i, W); const { film, dried, salt: left } = shows.shown(i, W.wet[i], W.x[3 * i + 1]); bytes.set([255 * film + 0.5, 255 * dried + 0.5, 255 * left + 0.5], 4 * i); } texture.update(bytes);
    },
    comb() { shows.been.fill(0, 0, n); }, drop() { this.half = 0; texture.dispose(); },
  };
}
