// The body store's kernels: AVBD (Giles et al. 2025) over vertex block descent, one function per stage, each a pure
// function of its index and the store W (layout.js). Written in the flat kernel dialect (src/kernel/wgsl.js): the
// store's arrays hoisted into locals, scalar math, plain loops, no allocation, objects or recursion, 3x3 math inlined.
// The CPU calls them per index; the same source compiles to WebGPU compute, so the backends cannot drift.
// stages.js lists the order they run in.
import { int, float, atomicAdd, atomicGet, atomicSet } from "./intrinsics.js";
import { colliderNear } from "./colliders.js";

// (a row's first penalty and its floor, as a multiple of its point's own inertia m/h^2)
const PENALTY_MIN = 1.0;
// (an empty place in a grid cell)
const NONE = 2147483647;
// (the reference's ceiling, 1e10 for a unit mass at 60 Hz, as a multiple of a point's own inertia m/h^2)
const PENALTY_MAX = 2777777.8;
const PIVOT_FLOOR = 0.000001;
const MARGIN = 0.005;
// (m/s: the fastest a row takes back an error it starts a step with, as engines cap depenetration)
const DEPENETRATE = 1.0;
// (how much of its penalty a strand's contact keeps a step while it does not push. The reference's contacts are gone as they part; these are
// kept while a point is near, and one as steep as it had grown would hold the strand on that it should only hold off)
const FADES = 0.5;
// water, SI: its density and a textile fibre's (kg/m³), half its density times the drag of a face through it and along
// it, the water a face drags along as it speeds up (kg/m²), how far across its surface a point goes under (m), how long
// cloth takes to soak (s), how fast what it cannot hold drips (1/s) past HOLDS of it, how little wet is dry, and how
// hard wet cloth sticks to what it touches (Pa) and how far off it (m)
const WATER = 1000.0;
const FIBRE = 1400.0;
const FACE = 600.0;
const SKIN = 10.0;
const ALONG = 2.0;
const FILM = 0.02;
const SOAKS = 0.4;
const DRIPS = 0.15;
const HOLDS = 0.6;
const DRY = 0.005;
const STICKS = 15.0;
const TOUCHES = 0.005;
// (numbers a point of a strand keeps between its solve's way out and back)
export const STRAND = 19;
// air and water, SI: their densities and viscosities
const AIR = 1.2;
const THIN = 0.000018;
const THICK = 0.001;
// wind about a body: how far off it still shelters (m), how much of the wind the wake behind it lacks, and over how many of its
// radii that lasts
const SHELTER = 0.3;
const LEE = 0.8;
const WAKES = 3.0;
/** Seconds after which gusts come again: whole turns of each of their four. */
export const LOOP = 64;
/** Rows a point may hold: tether, backstop, collider contact, point contact, attachment. */
export const SLOTS = 5;

// ---- water: each point as wet as it has been under the surface about its instance, and as heavy as the water it holds
// and, under it, drags along. Under water it is as light as what it displaces leaves it and slowed by the water it moves
// through (still), hard across its face and little along it; wet out of it, it sticks to what it touched last step.
export function water(i, W) {
  const dt = timeOf(i, W);
  const instance = W.instance;
  const instanceAsleep = W.instanceAsleep;
  const instanceWater = W.instanceWater;
  const instanceShift = W.instanceShift;
  const instanceDensity = W.instanceDensity;
  const instanceAbsorbs = W.instanceAbsorbs;
  const instanceDries = W.instanceDries;
  const instanceFibre = W.instanceFibre;
  const instanceCarry = W.instanceCarry;
  const instanceFrame = W.instanceFrame;
  const mass = W.mass;
  const heft = W.heft;
  const wet = W.wet;
  const weighs = W.weighs;
  const normal = W.normal;
  const contactT = W.contactT;
  const contactN = W.contactN;
  const contactOffset = W.contactOffset;
  const x = W.x;
  const v = W.v;
  const n = instance[i];
  const o = 3 * i;
  if (mass[i] <= 0.0 || instanceAsleep[n] != 0 || dt == 0.0) return;
  const w = 3 * n;
  const px = x[o] + instanceShift[w];
  const py = x[o + 1] + instanceShift[w + 1];
  const pz = x[o + 2] + instanceShift[w + 2];
  const top = instanceWater[w] + instanceWater[w + 1] * px + instanceWater[w + 2] * pz;
  const deep = Math.min(1.0, Math.max(0.0, 0.5 + (top - py) / FILM));
  let soak = wet[i];
  if (deep > soak) soak = soak + (deep - soak) * (1.0 - Math.exp(-dt / SOAKS));
  else soak = soak * Math.exp(-dt * (1.0 - deep) * (instanceDries[n] + DRIPS * Math.max(0.0, soak - HOLDS)));
  if (soak < DRY) soak = 0.0;
  wet[i] = soak;
  const dry = instanceDensity[n];
  const held = instanceAbsorbs[n] * soak;
  const more = 1.0 + held + (deep * ALONG) / dry;
  heft[i] = mass[i] * more;
  // (a rod's fibres are slowed by their own round: drag)
  if (deep > 0.0 && instanceFibre[n] <= 0.0) {
    // (its speed in the world: its own, and the way its instance's frame carries it)
    const f = 12 * n;
    const by = instanceCarry[n] / dt;
    const ux = v[o] + (instanceFrame[f] * px + instanceFrame[f + 3] * py + instanceFrame[f + 6] * pz + instanceFrame[f + 9] - px) * by;
    const uy = v[o + 1] + (instanceFrame[f + 1] * px + instanceFrame[f + 4] * py + instanceFrame[f + 7] * pz + instanceFrame[f + 10] - py) * by;
    const uz = v[o + 2] + (instanceFrame[f + 2] * px + instanceFrame[f + 5] * py + instanceFrame[f + 8] * pz + instanceFrame[f + 11] - pz) * by;
    const un = ux * normal[o] + uy * normal[o + 1] + uz * normal[o + 2];
    const tx = ux - un * normal[o];
    const ty = uy - un * normal[o + 1];
    const tz = uz - un * normal[o + 2];
    const slows = (deep * dt) / (dry * more);
    const across = (1.0 / (1.0 + slows * FACE * Math.abs(un)) - 1.0) * un;
    const along = 1.0 / (1.0 + slows * SKIN * Math.sqrt(tx * tx + ty * ty + tz * tz)) - 1.0;
    v[o] = v[o] + across * normal[o] + along * tx;
    v[o + 1] = v[o + 1] + across * normal[o + 1] + along * ty;
    v[o + 2] = v[o + 2] + across * normal[o + 2] + along * tz;
  }
  weighs[i] = (1.0 + held * (1.0 - deep) - (deep * WATER) / FIBRE) / more;
  if (soak > 0.0 && deep < 1.0) {
    const off = (px - contactT[o]) * contactN[o] + (py - contactT[o + 1]) * contactN[o + 1] + (pz - contactT[o + 2]) * contactN[o + 2] - contactOffset[i];
    if (off < TOUCHES) {
      const stick = (dt * STICKS * soak * (1.0 - deep) * Math.min(1.0, 1.0 - off / TOUCHES)) / (dry * more);
      for (let e = 0; e < 3; e++) v[o + e] = v[o + e] - stick * contactN[o + e];
    }
  }
}
// ---- predict: each point moved with its owner's origin, then its step start and inertial target (Eq. 2) under
// external forces (gravity, a wind field), a kinematic point set to its target
export function predict(i, W) {
  const dt = timeOf(i, W);
  const gravityX = W.gravityX;
  const gravityY = W.gravityY;
  const gravityZ = W.gravityZ;
  const instance = W.instance;
  const instanceCarry = W.instanceCarry;
  const instanceFrame = W.instanceFrame;
  const instanceGravity = W.instanceGravity;
  const instanceWind = W.instanceWind;
  const instanceAir = W.instanceAir;
  const instanceAsleep = W.instanceAsleep;
  const instanceShift = W.instanceShift;
  const weighs = W.weighs;
  const mass = W.mass;
  const normal = W.normal;
  const target = W.target;
  const x = W.x;
  const x0 = W.x0;
  const xi = W.xi;
  const v = W.v;
  const vWas = W.vWas;
  const o = 3 * i;
  const n = instance[i];
  for (let e = 0; e < 3; e++) x[o + e] = x[o + e] + instanceShift[3 * n + e];
  if (instanceAsleep[n] != 0) {
    for (let e = 0; e < 3; e++) {
      x0[o + e] = x[o + e];
      v[o + e] = 0.0;
    }
    return;
  }
  if (dt == 0.0) return;
  // (carried first by the share of its instance's moving frame it rides along with: x and v by the frame's delta)
  const carry = instanceCarry[n];
  if (carry > 0.0 && mass[i] > 0.0) {
    const f = 12 * n;
    const px = x[o];
    const py = x[o + 1];
    const pz = x[o + 2];
    const vx = v[o];
    const vy = v[o + 1];
    const vz = v[o + 2];
    for (let e = 0; e < 3; e++) {
      const q =
        instanceFrame[f + e] * px +
        instanceFrame[f + 3 + e] * py +
        instanceFrame[f + 6 + e] * pz +
        instanceFrame[f + 9 + e];
      const u =
        instanceFrame[f + e] * vx +
        instanceFrame[f + 3 + e] * vy +
        instanceFrame[f + 6 + e] * vz;
      x[o + e] = x[o + e] + (q - x[o + e]) * carry;
      v[o + e] = v[o + e] + (u - v[o + e]) * carry;
    }
  }
  for (let e = 0; e < 3; e++) x0[o + e] = x[o + e];
  if (mass[i] <= 0.0) {
    for (let e = 0; e < 3; e++) {
      v[o + e] = (target[o + e] - x0[o + e]) / dt;
      x[o + e] = target[o + e];
      xi[o + e] = target[o + e];
    }
    return;
  }
  // external acceleration: gravity, and air pushing along the surface's normal by the wind past it
  const w = 3 * n;
  const push =
    instanceAir[n] *
    ((instanceWind[w] - v[o]) * normal[o] +
      (instanceWind[w + 1] - v[o + 1]) * normal[o + 1] +
      (instanceWind[w + 2] - v[o + 2]) * normal[o + 2]);
  const scale = instanceGravity[n] * weighs[i];
  const dt2 = dt * dt;
  xi[o] = x[o] + v[o] * dt + (gravityX * scale + push * normal[o]) * dt2;
  xi[o + 1] =
    x[o + 1] + v[o + 1] * dt + (gravityY * scale + push * normal[o + 1]) * dt2;
  xi[o + 2] =
    x[o + 2] + v[o + 2] * dt + (gravityZ * scale + push * normal[o + 2]) * dt2;
  // the first guess (adaptive warm start, Chen et al. 2024): gravity only as far as it accelerated the point last step
  const gl =
    Math.sqrt(gravityX * gravityX + gravityY * gravityY + gravityZ * gravityZ) *
    scale;
  let share = 0.0;
  if (gl > 0.0) {
    const along =
      ((v[o] - vWas[o]) * gravityX +
        (v[o + 1] - vWas[o + 1]) * gravityY +
        (v[o + 2] - vWas[o + 2]) * gravityZ) *
      scale;
    share = Math.min(1.0, Math.max(0.0, along / (gl * gl * dt)));
  }
  x[o] = x[o] + v[o] * dt + gravityX * scale * dt2 * share;
  x[o + 1] = x[o + 1] + v[o + 1] * dt + gravityY * scale * dt2 * share;
  x[o + 2] = x[o + 2] + v[o + 2] * dt + gravityZ * scale * dt2 * share;
  nearTarget(i, W);
}
// (a gust's speed beside its mean's share: four turns of 0.16 to 3.2 Hz, the slow the stronger, 1 rms)
function gustAt(t, k) {
  return 0.9 * Math.sin(0.9817477 * t + k) + 0.8 * Math.sin(2.6507188 * t + 2.3 * k) + 0.6 * Math.sin(7.3631078 * t + 4.1 * k) + 0.45 * Math.sin(19.9294785 * t + 6.7 * k);
}

// ---- drag: a rod's point taken along by what goes past it, as a thin round fibre is: across it F = rho d u^2 / 2 (1 + 10 Re^-2/3)
// a metre (White's fit to cylinders, 1 < Re < 2e5), along it half its viscous part. Of its instance's fibre: how thick, how
// heavy, and how much of it stands open. In air, or in water below its instance's surface; wind and current by the point (flow).
// Its speed after the step as the drag at its speed now would leave it, so however thin, it is never thrown past the flow
export function drag(i, W) {
  const dt = timeOf(i, W);
  const instance = W.instance;
  const instanceAsleep = W.instanceAsleep;
  const instanceWind = W.instanceWind;
  const instanceWater = W.instanceWater;
  const instanceRound = W.instanceRound;
  const instanceGusts = W.instanceGusts;
  const instanceCollider = W.instanceCollider;
  const colliderBound = W.colliderBound;
  const shelter = W.shelter;
  const shelterGoes = W.shelterGoes;
  const instanceFibre = W.instanceFibre;
  const instanceFibreHeavy = W.instanceFibreHeavy;
  const instanceFibreOpen = W.instanceFibreOpen;
  const instanceCarry = W.instanceCarry;
  const instanceFrame = W.instanceFrame;
  const mass = W.mass;
  const rodAt = W.rodAt;
  const rodA = W.rodA;
  const rodOpen = W.rodOpen;
  const flow = W.flow;
  const x = W.x;
  const v = W.v;
  const n = instance[i];
  const r = rodAt[i];
  if (r < 0 || mass[i] <= 0.0 || instanceAsleep[n] != 0 || dt == 0.0) return;
  const w = 3 * n;
  const thin = instanceFibre[n];
  if (thin <= 0.0) return;
  const o = 3 * i;
  const a = 3 * rodA[r];
  const px = x[o];
  const py = x[o + 1];
  const pz = x[o + 2];
  let ex = px - x[a];
  let ey = py - x[a + 1];
  let ez = pz - x[a + 2];
  const el = Math.max(Math.sqrt(ex * ex + ey * ey + ez * ez), PIVOT_FLOOR);
  ex = ex / el;
  ey = ey / el;
  ez = ez / el;
  const deep = Math.min(1.0, Math.max(0.0, 0.5 + (instanceWater[w] + instanceWater[w + 1] * px + instanceWater[w + 2] * pz - py) / FILM));
  // (the wind there. Its gusts go by with it, so what is downstream or aside has them later)
  let ax = instanceWind[w];
  let ay = instanceWind[w + 1];
  let az = instanceWind[w + 2];
  const c = instanceCollider[n];
  const blows = Math.sqrt(ax * ax + ay * ay + az * az);
  if (instanceGusts[n] > 0.0 && blows > 0.01) {
    let sx = px;
    let sy = py;
    let sz = pz;
    if (c >= 0) {
      sx = px - colliderBound[4 * c];
      sy = py - colliderBound[4 * c + 1];
      sz = pz - colliderBound[4 * c + 2];
    }
    const down = (sx * ax + sy * ay + sz * az) / blows;
    const aside = (sz * ax - sx * az) / blows;
    const more = 1.0 + instanceGusts[n] * gustAt(W.time - (down + 0.6 * aside) / blows, 0.0);
    const turn = 0.8 * instanceGusts[n] * gustAt(W.time - (down - 0.5 * aside + 0.4 * sy) / blows, 1.7);
    const lift = 0.5 * instanceGusts[n] * gustAt(W.time - (down + 0.5 * sy) / blows, 3.9);
    const gx = ax * more - az * turn;
    const gz = az * more + ax * turn;
    ax = gx;
    ay = ay * more + blows * lift;
    az = gz;
  }
  // (and about the shapes it may touch, as its contact found them last step: round them as past a sphere, still before it and half as fast again beside it, slow
  // in the wake behind it, and slower to the skin through a layer 5 sqrt(nu L / u) thick, Blasius')
  const wide = instanceRound[n];
  if (wide > 0.0 && c >= 0 && deep < 1.0) {
    const d = Math.max(0.0, shelter[4 * i + 3]);
    if (d < SHELTER) {
      const bx = shelterGoes[o];
      const by0 = shelterGoes[o + 1];
      const bz = shelterGoes[o + 2];
      const rx = ax - bx;
      const ry = ay - by0;
      const rz = az - bz;
      const u = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (u > 0.01) {
        const nx = shelter[4 * i];
        const ny = shelter[4 * i + 1];
        const nz = shelter[4 * i + 2];
        const out = (rx * nx + ry * ny + rz * nz) / u;
        const near = wide / (wide + d);
        const round = 0.5 * near * near * near;
        const lee = Math.min(1.0, Math.max(0.0, (out + 0.1) / 0.6));
        const wake = LEE * lee * lee * (3.0 - 2.0 * lee) * Math.exp(-d / (WAKES * wide));
        const y = Math.min(1.0, d / (5.0 * Math.sqrt((2.0 * wide * THIN) / (AIR * u))));
        const goes0 = (1.5 * y - 0.5 * y * y * y) * (1.0 - wake);
        const turned = 3.0 * round * out * u;
        ax = bx + goes0 * (rx * (1.0 + round) - turned * nx);
        ay = by0 + goes0 * (ry * (1.0 + round) - turned * ny);
        az = bz + goes0 * (rz * (1.0 + round) - turned * nz);
      }
    }
  }
  // (its speed in the world: its own, and the way its instance's frame carries it)
  const f = 12 * n;
  const by = instanceCarry[n] / dt;
  const open = 1.0 - deep;
  const ux = flow[o] + open * ax - v[o] - (instanceFrame[f] * px + instanceFrame[f + 3] * py + instanceFrame[f + 6] * pz + instanceFrame[f + 9] - px) * by;
  const uy = flow[o + 1] + open * ay - v[o + 1] - (instanceFrame[f + 1] * px + instanceFrame[f + 4] * py + instanceFrame[f + 7] * pz + instanceFrame[f + 10] - py) * by;
  const uz = flow[o + 2] + open * az - v[o + 2] - (instanceFrame[f + 2] * px + instanceFrame[f + 5] * py + instanceFrame[f + 8] * pz + instanceFrame[f + 11] - pz) * by;
  const speed = Math.sqrt(ux * ux + uy * uy + uz * uz);
  if (speed < PIVOT_FLOOR) return;
  const dense = open * AIR + deep * WATER;
  const viscous = open * THIN + deep * THICK;
  const ut = ux * ex + uy * ey + uz * ez;
  const past = Math.max(Math.sqrt(Math.max(0.0, speed * speed - ut * ut)), PIVOT_FLOOR);
  const push = (0.5 * dt * dense * thin * Math.min(1.0, instanceFibreOpen[n] * rodOpen[r])) / instanceFibreHeavy[n];
  const goes = push * past * (1.0 + 10.0 * Math.pow((dense * past * thin) / viscous, -0.6666667));
  const slides = push * speed * 5.0 * Math.pow((dense * speed * thin) / viscous, -0.6666667);
  const across = goes / (1.0 + goes);
  const along = slides / (1.0 + slides) - across;
  v[o] = v[o] + across * ux + along * ut * ex;
  v[o + 1] = v[o + 1] + across * uy + along * ut * ey;
  v[o + 2] = v[o + 2] + across * uz + along * ut * ez;
}
// ---- aim: each point's target this step, eased (carried by the share of the frame's move, and the skin's own change
// beyond that move s of the way), else as given
export function aim(i, W) {
  const aimFrom = W.aimFrom;
  const aimTo = W.aimTo;
  const instance = W.instance;
  const instanceAim = W.instanceAim;
  const target = W.target;
  const o = 3 * i;
  const a = 25 * instance[i];
  const s = instanceAim[a + 24];
  if (s < 0.0) {
    for (let e = 0; e < 3; e++) target[o + e] = aimTo[o + e];
    return;
  }
  const fx = aimFrom[o];
  const fy = aimFrom[o + 1];
  const fz = aimFrom[o + 2];
  for (let e = 0; e < 3; e++) {
    const share = instanceAim[a + e] * fx + instanceAim[a + 3 + e] * fy + instanceAim[a + 6 + e] * fz + instanceAim[a + 9 + e];
    const whole = instanceAim[a + 12 + e] * fx + instanceAim[a + 15 + e] * fy + instanceAim[a + 18 + e] * fz + instanceAim[a + 21 + e];
    target[o + e] = share + s * (aimTo[o + e] - whole);
  }
}
// ---- keep: on a frame's first step, each point's place and target as the last step ended, moved into this step's
// origin (as predict moves the point), for drawing between the two
export function keep(i, W) {
  const instance = W.instance;
  const instanceShift = W.instanceShift;
  const target = W.target;
  const targetWas = W.targetWas;
  const x = W.x;
  const xWas = W.xWas;
  const o = 3 * i;
  const n = instance[i];
  for (let e = 0; e < 3; e++) {
    xWas[o + e] = x[o + e] + instanceShift[3 * n + e];
    targetWas[o + e] = target[o + e] + instanceShift[3 * n + e];
  }
}
// Max Distance on the step as predicted (NvCloth's motion constraint right after integration): the inertial position
// and the first guess kept within the radius of the target, so the move counts in the step's velocity
function nearTarget(i, W) {
  const radius = W.radius;
  const target = W.target;
  const xi = W.xi;
  const x = W.x;
  const r = radius[i];
  if (r < 0.0) return;
  const o = 3 * i;
  const ix = xi[o] - target[o];
  const iy = xi[o + 1] - target[o + 1];
  const iz = xi[o + 2] - target[o + 2];
  const il = Math.sqrt(ix * ix + iy * iy + iz * iz);
  if (il > r) {
    const k = r / il;
    xi[o] = target[o] + ix * k;
    xi[o + 1] = target[o + 1] + iy * k;
    xi[o + 2] = target[o + 2] + iz * k;
  }
  const gx = x[o] - target[o];
  const gy = x[o + 1] - target[o + 1];
  const gz = x[o + 2] - target[o + 2];
  const gl = Math.sqrt(gx * gx + gy * gy + gz * gz);
  if (gl > r) {
    const k = r / gl;
    x[o] = target[o] + gx * k;
    x[o + 1] = target[o + 1] + gy * k;
    x[o + 2] = target[o + 2] + gz * k;
  }
}

// ---- the point grid, for contacts between points: counted, offset, filled (cell of an instance's position, hashed,
// as wide as that instance's contact range, so a cell holds a handful of its points and the cells around a point hold
// every one of them it can touch. Points are kept relative to their owner's origin, and only an owner's own points touch)
function cellOf(px, py, pz, n, W) {
  const instanceContactRange = W.instanceContactRange;
  const cells = W.cells;
  const h = 1.0 / instanceContactRange[n];
  const cx = int(Math.floor(px * h));
  const cy = int(Math.floor(py * h));
  const cz = int(Math.floor(pz * h));
  const hashed = (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791) ^ (n * 50331653);
  const m = hashed % cells;
  if (m < 0) return m + cells;
  return m;
}
// ---- the point grid: each cell keeps the cellCapacity smallest point indices in it, layer by layer (the same on
// every backend, so all find the same neighbours); a cell with more counts as overflowing
export function gridClear(c, W) {
  const cellTaken = W.cellTaken;
  const cellCount = W.cellCount;
  const cellCursor = W.cellCursor;
  atomicSet(cellCount, c, 0);
  atomicSet(cellCursor, c, 0);
  if (c == 0) atomicSet(cellTaken, 0, 0);
}
export function gridCount(i, W) {
  const x = W.x;
  const cellCount = W.cellCount;
  const instance = W.instance;
  const o = 3 * i;
  atomicAdd(cellCount, cellOf(x[o], x[o + 1], x[o + 2], instance[i], W), 1);
}
// (each cell takes its stretch of the list as it comes: a running sum has one invocation wait on every cell)
export function gridOffsets(c, W) {
  const cellStart = W.cellStart;
  const cellEnd = W.cellEnd;
  const cellCount = W.cellCount;
  const cellTaken = W.cellTaken;
  const held = atomicGet(cellCount, c);
  let start = 0;
  if (held > 0) start = atomicAdd(cellTaken, 0, held);
  cellStart[c] = start;
  cellEnd[c] = start + held;
}
export function gridFill(i, W) {
  const x = W.x;
  const cellStart = W.cellStart;
  const cellPoint = W.cellPoint;
  const cellCursor = W.cellCursor;
  const instance = W.instance;
  const o = 3 * i;
  const c = cellOf(x[o], x[o + 1], x[o + 2], instance[i], W);
  cellPoint[cellStart[c] + atomicAdd(cellCursor, c, 1)] = i;
}

// ---- slots: each point's one-point rows (tether, backstop, collider, point contact, attachment) set up for the step. Each is
// an AVBD hard inequality row C >= 0: kind 1 radial (C = offset - |x - T|), 2 planar (C = N.(x - T) - offset), its
// multiplier and penalty warm-started while it holds (Eq. 19)
// (a slot's kind follows from which slot it is: the tether radial, the attachment a bound, the rest planar; a
// penalty of 0 marks no row)
function kindOf(s, W) {
  const slotPenalty = W.slotPenalty;
  if (slotPenalty[s] == 0.0) return 0;
  const j = s - SLOTS * int(s / SLOTS);
  if (j == 0) return 1;
  if (j == 4) return 3;
  return 2;
}
function clearSlot(s, W) {
  const slotLambda = W.slotLambda;
  const slotPenalty = W.slotPenalty;
  const slotFriction = W.slotFriction;
  slotLambda[s] = 0.0;
  slotPenalty[s] = 0.0;
  for (let e = 0; e < 3; e++) slotFriction[3 * s + e] = 0.0;
}
// a point's inertia m/h^2, the scale its rows' penalties ramp and stop at
function inertia(i, W) {
  const mass = W.mass;
  const dt = timeOf(i, W);
  return mass[i] / (dt * dt);
}
// the time a point's instance takes this step: all its own steps cover, 0 while it rests between two of them
function timeOf(i, W) {
  const instance = W.instance;
  const instanceCovers = W.instanceCovers;
  return W.dt * float(instanceCovers[instance[i]]);
}
function keepSlot(s, kind, W) {
  const rodAt = W.rodAt;
  const slotLambda = W.slotLambda;
  const slotPenalty = W.slotPenalty;
  const slotFriction = W.slotFriction;
  const alpha = W.alpha;
  const gamma = W.gamma;
  let keeps = gamma;
  if (rodAt[int(s / SLOTS)] >= 0 && slotLambda[s] == 0.0) keeps = FADES;
  const p = 3 * s;
  // (a radial row's multiplier is not carried: its direction turns with the point, and a force kept from the last
  // step would throw a point that now lies within its bound across its centre)
  if (slotPenalty[s] == 0.0 || kind == 1) {
    slotLambda[s] = 0.0;
    slotPenalty[s] = PENALTY_MIN * inertia(int(s / SLOTS), W);
    for (let e = 0; e < 3; e++) slotFriction[p + e] = 0.0;
  } else {
    slotLambda[s] = slotLambda[s] * alpha * gamma;
    for (let e = 0; e < 3; e++)
      slotFriction[p + e] = slotFriction[p + e] * alpha * gamma;
    slotPenalty[s] = Math.min(
      PENALTY_MAX * inertia(int(s / SLOTS), W),
      Math.max(PENALTY_MIN * inertia(int(s / SLOTS), W), slotPenalty[s] * keeps),
    );
  }
}
// each slot's friction penalty carried into the step, as its row's penalty is (Eq. 19): its floor for a row new
// last step or none
export function frictionPenalty(s, W) {
  const slotPenalty = W.slotPenalty;
  const slotPenaltyT = W.slotPenaltyT;
  const gamma = W.gamma;
  if (timeOf(int(s / SLOTS), W) == 0.0) return;
  const floor = PENALTY_MIN * inertia(int(s / SLOTS), W);
  if (slotPenalty[s] == 0.0) slotPenaltyT[s] = floor;
  else
    slotPenaltyT[s] = Math.min(
      PENALTY_MAX * inertia(int(s / SLOTS), W),
      Math.max(floor, slotPenaltyT[s] * gamma),
    );
}
// each slot of each point (s = SLOTS i + j), written by itself alone, as a fragment pass writes its own texel
export function slots(s, W) {
  const i = int(s / SLOTS);
  const j = s - SLOTS * i;
  if (timeOf(i, W) == 0.0) return;
  if (j == 0) tetherSlot(i, s, W);
  else if (j == 1) backstopSlot(i, s, W);
  else if (j == 4) attachmentSlot(i, s, W);
}
// the slot of a touching cloth's point, in a pass of its own only while some instance touches another: beside the rest a
// driver takes seconds to build it
export function pointSlots(s, W) {
  const i = int(s / SLOTS);
  if (timeOf(i, W) == 0.0) return;
  if (s - SLOTS * i == 3) pointSlot(i, s, W);
}
// each point's collider contact, in a pass of its own over the points, its slot taking it in the next (what each reads
// would not fit a phone's texture units beside the rest)
export function colliderPoints(i, W) {
  const mass = W.mass;
  if (timeOf(i, W) == 0.0) return;
  if (mass[i] > 0.0) colliderContact(i, W);
  else noContact(i, W);
}
function noContact(i, W) {
  const contactN = W.contactN;
  for (let e = 0; e < 3; e++) contactN[3 * i + e] = 0.0;
}
export function colliderSlots(s, W) {
  const i = int(s / SLOTS);
  if (timeOf(i, W) == 0.0) return;
  if (s - SLOTS * i == 2) colliderSlot(i, s, W);
}
// the collider slot holds the point's contact, if it has one
function colliderSlot(i, s, W) {
  const instance = W.instance;
  const instanceFriction = W.instanceFriction;
  const contactT = W.contactT;
  const contactTWas = W.contactTWas;
  const contactN = W.contactN;
  const contactOffset = W.contactOffset;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotN = W.slotN;
  const slotOffset = W.slotOffset;
  const slotMu = W.slotMu;
  const o = 3 * i;
  if (contactN[o] == 0.0 && contactN[o + 1] == 0.0 && contactN[o + 2] == 0.0) {
    clearSlot(s, W);
    return;
  }
  const q = 3 * s;
  for (let e = 0; e < 3; e++) {
    slotT[q + e] = contactT[o + e];
    slotTWas[q + e] = contactTWas[o + e];
    slotN[q + e] = contactN[o + e];
  }
  keepSlot(s, 2, W);
  slotOffset[s] = contactOffset[i];
  slotMu[s] = instanceFriction[instance[i]];
}
// tether: within radius of its target
function tetherSlot(i, s0, W) {
  const mass = W.mass;
  const radius = W.radius;
  const target = W.target;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotOffset = W.slotOffset;
  const slotMu = W.slotMu;
  const o = 3 * i;
  if (mass[i] > 0.0 && radius[i] >= 0.0) {
    keepSlot(s0, 1, W);
    for (let e = 0; e < 3; e++) {
      slotT[3 * s0 + e] = target[o + e];
      slotTWas[3 * s0 + e] = target[o + e];
    }
    slotOffset[s0] = radius[i];
    slotMu[s0] = 0.0;
  } else clearSlot(s0, W);
}
// backstop: never deeper than depth behind its target along its normal
function backstopSlot(i, s1, W) {
  const mass = W.mass;
  const depth = W.depth;
  const target = W.target;
  const normal = W.normal;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotN = W.slotN;
  const slotOffset = W.slotOffset;
  const slotMu = W.slotMu;
  const o = 3 * i;
  if (mass[i] > 0.0 && depth[i] >= 0.0) {
    keepSlot(s1, 2, W);
    for (let e = 0; e < 3; e++) {
      slotT[3 * s1 + e] = target[o + e];
      slotTWas[3 * s1 + e] = target[o + e];
      slotN[3 * s1 + e] = normal[o + e];
    }
    slotOffset[s1] = -depth[i];
    slotMu[s1] = 0.0;
  } else clearSlot(s1, W);
}
// attachment: within its length of another point (a long range attachment to a held one, so the cloth between
// cannot stretch past it however far the iterations reach), never nearer than its target lies, so it never pulls
// against its tether. A bound kept at the step's end, not a row: as a row its limit sits where the stretched springs
// balance, and the two chatter
function attachmentSlot(i, s4, W) {
  const mass = W.mass;
  const x = W.x;
  const attachTo = W.attachTo;
  const attachLength = W.attachLength;
  const target = W.target;
  const slotT = W.slotT;
  const slotOffset = W.slotOffset;
  const slotMu = W.slotMu;
  const o = 3 * i;
  const j = attachTo[i];
  if (mass[i] > 0.0 && j >= 0) {
    keepSlot(s4, 3, W);
    for (let e = 0; e < 3; e++) slotT[3 * s4 + e] = x[3 * j + e];
    const ax = target[o] - x[3 * j];
    const ay = target[o + 1] - x[3 * j + 1];
    const az = target[o + 2] - x[3 * j + 2];
    slotOffset[s4] = Math.max(
      attachLength[i],
      Math.sqrt(ax * ax + ay * ay + az * az),
    );
    slotMu[s4] = 0.0;
  } else clearSlot(s4, W);
}
// atan2(y, x) within 1e-5 rad, a polynomial on the first octant (Math.atan2 was half a hinge's cost)
function arc(y, x) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const a = Math.min(ax, ay) / Math.max(Math.max(ax, ay), 1e-30);
  const q = a * a;
  let r = a * (0.99997726 + q * (-0.33262347 + q * (0.19354346 + q * (-0.11643287 + q * (0.05265332 - 0.0117212 * q)))));
  if (ay > ax) r = 1.57079637 - r;
  if (x < 0.0) r = 3.14159274 - r;
  if (y < 0.0) r = -r;
  return r;
}
// component e of point p's place after a motion this step (3x4 column-major at m)
function moved(px, py, pz, m, e, W) {
  const motion = W.motion;
  return motion[m + e] * px + motion[m + 3 + e] * py + motion[m + 6 + e] * pz + motion[m + 9 + e];
}
// what shelters a point from the wind (drag), as its contact's query found it: `d` off a shape, whose way out is n and whose motion is at m
function sheltered(i, d, nx, ny, nz, m, W) {
  const shelter = W.shelter;
  const shelterGoes = W.shelterGoes;
  const x0 = W.x0;
  const o = 3 * i;
  const l = Math.max(Math.sqrt(nx * nx + ny * ny + nz * nz), PIVOT_FLOOR);
  shelter[4 * i] = nx / l;
  shelter[4 * i + 1] = ny / l;
  shelter[4 * i + 2] = nz / l;
  shelter[4 * i + 3] = d;
  for (let e = 0; e < 3; e++) shelterGoes[o + e] = (moved(x0[o], x0[o + 1], x0[o + 2], m, e, W) - x0[o + e]) / W.dt;
}
// its owner's collider, if its mask meets it and it lies within reach: kept off its surface by its thickness, but never
// further than its target lies (it may rest on the body where its skin does), and never deeper than it lay at the
// step's start, carried with the body (a body moving over a target grants no way in). The surface is its host's program: its
// distance, its nearest shape (whose motion this step carries the surface under the point, for friction, and bounds
// how far that surface came), and its gradient for the normal, from the same evaluation, taken as the surface was at
// the step's start where the point lay outside it then
function colliderContact(i, W) {
  const instanceRound = W.instanceRound;
  const shelter = W.shelter;
  const instance = W.instance;
  const passes = W.passes;
  const instanceThickness = W.instanceThickness;
  const instanceCollider = W.instanceCollider;
  const instanceMask = W.instanceMask;
  const instanceCovers = W.instanceCovers;
  const colliderProgram = W.colliderProgram;
  const colliderSlack = W.colliderSlack;
  const colliderBound = W.colliderBound;
  const colliderSweep = W.colliderSweep;
  const motion = W.motion;
  const x0 = W.x0;
  const v = W.v;
  const target = W.target;
  const contactT = W.contactT;
  const contactTWas = W.contactTWas;
  const contactN = W.contactN;
  const contactOffset = W.contactOffset;
  const o = 3 * i;
  const n = instance[i];
  const c = instanceCollider[n];
  if (c < 0 || (colliderProgram[3 * c + 2] & instanceMask[n]) == 0) {
    noContact(i, W);
    return;
  }
  const thickness = instanceThickness[n];
  const px = x0[o];
  const py = x0[o + 1];
  const pz = x0[o + 2];
  // (a surface as near as its shapes moved this step, or as the point goes at its speed, is taken before it is crossed)
  // (its shapes' motion is one step's: a set whose step covers more goes on by as many of them)
  const dt = timeOf(i, W);
  const covers = float(instanceCovers[n]);
  const swept = covers * colliderSweep[c];
  const travel = dt * Math.sqrt(v[o] * v[o] + v[o + 1] * v[o + 1] + v[o + 2] * v[o + 2]);
  const sweep = swept + travel;
  const bx = px - colliderBound[4 * c];
  const by = py - colliderBound[4 * c + 1];
  const bz = pz - colliderBound[4 * c + 2];
  // (only distances within its reach matter: beyond it the query answers a lower bound and walks no further)
  let reach = thickness + MARGIN + sweep;
  const shelters = instanceRound[n] > 0.0;
  if (shelters) {
    shelter[4 * i + 3] = SHELTER;
    reach = Math.max(reach, SHELTER);
  }
  const far = colliderBound[4 * c + 3] + reach;
  if (bx * bx + by * by + bz * bz >= far * far) {
    noContact(i, W);
    return;
  }
  const first = colliderProgram[3 * c];
  // (asked with its program's slack, so the query is exact within the reach)
  reach = reach + colliderSlack[c];
  // (its target asked with it: the distance there, lane 5, comes from the same walk of the program)
  let qx = target[o];
  let qy = target[o + 1];
  let qz = target[o + 2];
  const d = colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 0);
  if (shelters && d < SHELTER) sheltered(i, d, colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 1), colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 2), colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 3), 12 * (colliderProgram[3 * c + 1] + int(colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 4))), W);
  if (d - thickness - sweep >= MARGIN) {
    noContact(i, W);
    return;
  }
  const place = int(colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 4));
  if (place >= passes[i]) {
    noContact(i, W);
    return;
  }
  const m = 12 * (colliderProgram[3 * c + 1] + place);
  const cx = covers * (moved(px, py, pz, m, 0, W) - px);
  const cy = covers * (moved(px, py, pz, m, 1, W) - py);
  const cz = covers * (moved(px, py, pz, m, 2, W) - pz);
  const carry = Math.sqrt(cx * cx + cy * cy + cz * cz);
  // (of the point's own travel, only what heads into the surface: a point leaving it is no contact; of the surface's,
  // all its shapes' sweep, as another than the nearest may be the one coming)
  const toward = Math.max(
    0.0,
    -dt *
      (v[o] * colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 1) +
        v[o + 1] * colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 2) +
        v[o + 2] * colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 3)),
  );
  if (d - thickness - swept - toward >= MARGIN) {
    noContact(i, W);
    return;
  }
  // (its target lies at least as far off the surface as p does, less how far apart they are)
  const tx = qx - px;
  const ty = qy - py;
  const tz = qz - pz;
  let own = thickness;
  if (d - Math.sqrt(tx * tx + ty * ty + tz * tz) < thickness) own = colliderNear(W, first, px, py, pz, qx, qy, qz, reach, 5);
  // (the surface as it was at the step's start lies from p as the surface now lies from p carried this step, o: its
  // gradient there turned back through the motion, so p keeps the side it lay on, inside or out; where p lies further
  // out than the surface came, it lay outside then too, and the surface turned at p stands for it)
  let ox = px;
  let oy = py;
  let oz = pz;
  let turned = 0;
  // (how far off the surface p lay at the step's start, carried with the body: at least d less how far it came)
  let lay = d;
  if (d > carry) {
    turned = 1;
    lay = d - carry;
  } else if (carry > 0.0) {
    ox = px + cx;
    oy = py + cy;
    oz = pz + cz;
    qx = ox;
    qy = oy;
    qz = oz;
    turned = 1;
    reach = reach + carry;
    lay = colliderNear(W, first, ox, oy, oz, qx, qy, qz, reach, 0);
  }
  const gx = colliderNear(W, first, ox, oy, oz, qx, qy, qz, reach, 1);
  const gy = colliderNear(W, first, ox, oy, oz, qx, qy, qz, reach, 2);
  const gz = colliderNear(W, first, ox, oy, oz, qx, qy, qz, reach, 3);
  let nx = gx;
  let ny = gy;
  let nz = gz;
  if (turned == 1) {
    nx = motion[m] * gx + motion[m + 1] * gy + motion[m + 2] * gz;
    ny = motion[m + 3] * gx + motion[m + 4] * gy + motion[m + 5] * gz;
    nz = motion[m + 6] * gx + motion[m + 7] * gy + motion[m + 8] * gz;
  }
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  let ux = 0.0;
  let uy = 1.0;
  let uz = 0.0;
  if (l >= PIVOT_FLOOR) {
    ux = nx / l;
    uy = ny / l;
    uz = nz / l;
  }
  // (TWas lies where the surface under the point was, so T - TWas is the surface's motion there, turning too)
  // (the plane through T lies from p as the surface came this step along its normal, less how far p lay from it)
  let at = d;
  if (turned == 1 && d <= carry) at = lay - (cx * ux + cy * uy + cz * uz);
  contactT[o] = px - ux * at;
  contactT[o + 1] = py - uy * at;
  contactT[o + 2] = pz - uz * at;
  contactTWas[o] = contactT[o] - cx;
  contactTWas[o + 1] = contactT[o + 1] - cy;
  contactTWas[o + 2] = contactT[o + 2] - cz;
  contactN[o] = ux;
  contactN[o + 1] = uy;
  contactN[o + 2] = uz;
  contactOffset[i] = Math.min(thickness, Math.max(own, lay));
}
// the nearest point of another instance of its owner that its mask meets, within that instance's reach (searched in
// its own cells): kept on the outer side of it (along that point's normal) by its thickness, but never further than its
// own target lies
// whether point j of i's own cloth is one it keeps off: of a part far enough from it as cut that turns its outer side to it, as
// two parts of a garment do that meet, for the body is on the inner side of both. The wall across a sleeve does so too, away from
// it: crushed, the two would be pushed through each other. On the skin it lies behind by more than half the sleeve
function facesOwn(i, j, across, W) {
  const cut = W.cut;
  const normal = W.normal;
  const target = W.target;
  const o = 3 * i;
  const q = 3 * j;
  const cx = cut[4 * i] - cut[4 * j];
  const cy = cut[4 * i + 1] - cut[4 * j + 1];
  const cz = cut[4 * i + 2] - cut[4 * j + 2];
  if (cx * cx + cy * cy + cz * cz < 1.0) return false;
  if (normal[o] * normal[q] + normal[o + 1] * normal[q + 1] + normal[o + 2] * normal[q + 2] >= 0.0) return false;
  const out =
    (target[q] - target[o]) * normal[o] + (target[q + 1] - target[o + 1]) * normal[o + 1] + (target[q + 2] - target[o + 2]) * normal[o + 2];
  return out > -across;
}
function pointSlot(i, s, W) {
  const mass = W.mass;
  const instance = W.instance;
  const instanceCount = W.instanceCount;
  const instanceMask = W.instanceMask;
  const instanceGroup = W.instanceGroup;
  const instanceOwner = W.instanceOwner;
  const instanceLies = W.instanceLies;
  const instanceOwn = W.instanceOwn;
  const instanceAcross = W.instanceAcross;
  const instanceContactRange = W.instanceContactRange;
  const cut = W.cut;
  const radius = W.radius;
  const instanceThickness = W.instanceThickness;
  const instanceFriction = W.instanceFriction;
  const cellStart = W.cellStart;
  const cellEnd = W.cellEnd;
  const cellPoint = W.cellPoint;
  const x = W.x;
  const x0 = W.x0;
  const target = W.target;
  const normal = W.normal;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotN = W.slotN;
  const slotOffset = W.slotOffset;
  const slotMu = W.slotMu;
  const o = 3 * i;
  const n = instance[i];
  let best = -1;
  let bestD2 = 0.0;
  if (mass[i] > 0.0 && (instanceMask[n] != 0 || instanceOwn[n] > 0.0)) {
    for (let m = 0; m < instanceCount; m++) {
      if (m == n) {
        if (instanceOwn[n] == 0.0) continue;
      } else {
        if ((instanceGroup[m] & instanceMask[n]) == 0) continue;
        if (instanceOwner[m] != instanceOwner[n] && instanceOwner[m] != instanceLies[n]) continue;
      }
      const reach = instanceContactRange[m];
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const c = cellOf(
              x[o] + float(dx) * reach,
              x[o + 1] + float(dy) * reach,
              x[o + 2] + float(dz) * reach,
              m,
              W,
            );
            for (let k = cellStart[c]; k < cellEnd[c]; k++) {
              const j = cellPoint[k];
              if (j == NONE) break;
              if (instance[j] != m) continue;
              const q = 3 * j;
              const ex = x[o] - x[q];
              const ey = x[o + 1] - x[q + 1];
              const ez = x[o + 2] - x[q + 2];
              const d2 = ex * ex + ey * ey + ez * ez;
              if (d2 > reach * reach || (best >= 0 && d2 >= bestD2)) continue;
              if (m == n && !facesOwn(i, j, instanceAcross[n], W)) continue;
              best = j;
              bestD2 = d2;
            }
          }
    }
  }
  if (best < 0) {
    clearSlot(s, W);
    return;
  }
  keepSlot(s, 2, W);
  const q = 3 * best;
  const m = instance[best];
  const p = 3 * s;
  for (let e = 0; e < 3; e++) {
    slotN[p + e] = normal[q + e];
    slotT[p + e] = x[q + e];
    slotTWas[p + e] = x0[q + e];
  }
  const own =
    normal[q] * (target[o] - x[q]) +
    normal[q + 1] * (target[o + 1] - x[q + 1]) +
    normal[q + 2] * (target[o + 2] - x[q + 2]);
  // (no further out than its leash reaches from its target, or the two would pull against each other)
  let off = instanceThickness[n] + cut[4 * best + 3];
  if (radius[i] >= 0.0) off = Math.min(off, own + radius[i]);
  // (of itself, half the way each: the other goes the other half)
  if (m == n)
    off =
      0.5 *
      (instanceOwn[n] + normal[q] * (x[o] - x[q]) + normal[q + 1] * (x[o + 1] - x[q + 1]) + normal[q + 2] * (x[o + 2] - x[q + 2]));
  slotOffset[s] = off;
  slotMu[s] = Math.sqrt(instanceFriction[n] * instanceFriction[m]);
}

// ---- primal: one free point's 3x3 block (Eqs. 4-6), its rows stamped in, solved and applied
export function primal(k, W) {
  const alpha = W.alpha;
  const instance = W.instance;
  const instanceThickness = W.instanceThickness;
  const instanceAsleep = W.instanceAsleep;
  const colourOffset = W.colourOffset;
  const heft = W.heft;
  const targetStiffness = W.targetStiffness;
  const target = W.target;
  const x = W.x;
  const x0 = W.x0;
  const xi = W.xi;
  const adjStart = W.adjStart;
  const adjRow = W.adjRow;
  const springA = W.springA;
  const springB = W.springB;
  const springC = W.springC;
  const springD = W.springD;
  const springK = W.springK;
  const springRest = W.springRest;
  const slotN = W.slotN;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotOffset = W.slotOffset;
  const slotPenalty = W.slotPenalty;
  const slotLambda = W.slotLambda;
  const slotMu = W.slotMu;
  const slotFriction = W.slotFriction;
  const slotPenaltyT = W.slotPenaltyT;
  const i = colourOffset + k;
  const dt = timeOf(i, W);
  if (instanceAsleep[instance[i]] != 0 || dt == 0.0) return;
  const o = 3 * i;
  const m = heft[i] / (dt * dt);
  const px = x[o];
  const py = x[o + 1];
  const pz = x[o + 2];
  // H (symmetric: h00 h01 h02 h11 h12 h22) and the gradient g: inertia, and its target row at its finite stiffness
  const ks = targetStiffness[i];
  let h00 = m + ks;
  let h01 = 0.0;
  let h02 = 0.0;
  let h11 = m + ks;
  let h12 = 0.0;
  let h22 = m + ks;
  let gx = m * (px - xi[o]) + ks * (px - target[o]);
  let gy = m * (py - xi[o + 1]) + ks * (py - target[o + 1]);
  let gz = m * (pz - xi[o + 2]) + ks * (pz - target[o + 2]);
  for (let a = adjStart[i]; a < adjStart[i + 1]; a++) {
    const r = adjRow[a];
    if (springC[r] >= 0) {
      // hinge: E = k (theta - rest)^2 / 2 over the dihedral angle at the edge C to D between the triangles of its far
      // corners A and B (the discrete shell's bending, as Newton's VBD), with the Hessian k g g^T and, of its
      // force times the angle's own curvature, the part that is not negative: a sharp fold trembled without it
      const qa = 3 * springA[r];
      const qb = 3 * springB[r];
      const qc = 3 * springC[r];
      const qd = 3 * springD[r];
      const ex = x[qd] - x[qc];
      const ey = x[qd + 1] - x[qc + 1];
      const ez = x[qd + 2] - x[qc + 2];
      const acx = x[qc] - x[qa];
      const acy = x[qc + 1] - x[qa + 1];
      const acz = x[qc + 2] - x[qa + 2];
      const bdx = x[qd] - x[qb];
      const bdy = x[qd + 1] - x[qb + 1];
      const bdz = x[qd + 2] - x[qb + 2];
      // (the faces' normals, twice their areas long: A C D as (C - A) x e and B D C as e x (D - B))
      const n1x = acy * ez - acz * ey;
      const n1y = acz * ex - acx * ez;
      const n1z = acx * ey - acy * ex;
      const n2x = ey * bdz - ez * bdy;
      const n2y = ez * bdx - ex * bdz;
      const n2z = ex * bdy - ey * bdx;
      const a1 = n1x * n1x + n1y * n1y + n1z * n1z;
      const a2 = n2x * n2x + n2y * n2y + n2z * n2z;
      const ee = ex * ex + ey * ey + ez * ez;
      // (a face thinner than a hundredth of its edge bends no more: Newton's guard)
      if (ee < PIVOT_FLOOR * PIVOT_FLOOR || a1 < 0.0001 * ee * ee || a2 < 0.0001 * ee * ee) continue;
      const le = Math.sqrt(ee);
      // (the angle's cosine and sine, both times |n1| |n2|)
      const cos = n1x * n2x + n1y * n2y + n1z * n2z;
      const sin = ((n1y * n2z - n1z * n2y) * ex + (n1z * n2x - n1x * n2z) * ey + (n1x * n2y - n1y * n2x) * ez) / le;
      // its gradient at this corner (Bridson et al. 2003), from (C - A).e and (D - B).e
      const ae = acx * ex + acy * ey + acz * ez;
      const be = bdx * ex + bdy * ey + bdz * ez;
      let w1 = 0.0;
      let w2 = 0.0;
      if (springA[r] == i) w1 = -le / a1;
      else if (springB[r] == i) w2 = -le / a2;
      else if (springC[r] == i) {
        w1 = (ae + ee) / (le * a1);
        w2 = be / (le * a2);
      } else {
        w1 = -ae / (le * a1);
        w2 = (ee - be) / (le * a2);
      }
      const tx = w1 * n1x + w2 * n2x;
      const ty = w1 * n1y + w2 * n2y;
      const tz = w1 * n1z + w2 * n2z;
      const k = springK[r];
      const f = k * (arc(sin, cos) - springRest[r]);
      gx = gx + f * tx;
      gy = gy + f * ty;
      gz = gz + f * tz;
      h00 = h00 + k * tx * tx;
      h01 = h01 + k * tx * ty;
      h02 = h02 + k * tx * tz;
      h11 = h11 + k * ty * ty;
      h12 = h12 + k * ty * tz;
      h22 = h22 + k * tz * tz;
      // (that curvature is n u^T + u n^T a face, n its unit normal and u in it: how the corner's height over its side changes
      // and, at the edge's ends, how the edge does. One eigenvalue is |u|, the other its negative)
      for (let face = 0; face < 2; face++) {
        const first = face == 0;
        if (springA[r] == i ? !first : springB[r] == i && first) continue;
        const ln = Math.sqrt(first ? a1 : a2);
        const nx = (first ? n1x : n2x) / ln;
        const ny = (first ? n1y : n2y) / ln;
        const nz = (first ? n1z : n2z) / ln;
        const w = first ? w1 : w2;
        // (the side across the face from this corner, and what the edge's own length adds)
        let sx = first ? ex : -ex;
        let sy = first ? ey : -ey;
        let sz = first ? ez : -ez;
        let by = 0.0;
        if (springC[r] == i) {
          sx = first ? -acx - ex : bdx;
          sy = first ? -acy - ey : bdy;
          sz = first ? -acz - ez : bdz;
        } else if (springD[r] == i) {
          sx = first ? acx : ex - bdx;
          sy = first ? acy : ey - bdy;
          sz = first ? acz : ez - bdz;
        }
        if (springC[r] == i || springD[r] == i) by = (first ? 0.5 : -0.5) / (ee * le);
        // u = s x n w + n x e by
        const qx = w * sx - by * ex;
        const qy = w * sy - by * ey;
        const qz = w * sz - by * ez;
        const ux = qy * nz - qz * ny;
        const uy = qz * nx - qx * nz;
        const uz = qx * ny - qy * nx;
        const lu = Math.sqrt(ux * ux + uy * uy + uz * uz);
        if (lu == 0.0) continue;
        const bend = 0.5 * Math.abs(f) * lu;
        const way = f < 0.0 ? -1.0 : 1.0;
        const px = nx + (way * ux) / lu;
        const py = ny + (way * uy) / lu;
        const pz = nz + (way * uz) / lu;
        h00 = h00 + bend * px * px;
        h01 = h01 + bend * px * py;
        h02 = h02 + bend * px * pz;
        h11 = h11 + bend * py * py;
        h12 = h12 + bend * py * pz;
        h22 = h22 + bend * pz * pz;
      }
      continue;
    }
    // spring: C = |xi - xj| - L at its material stiffness k (AVBD's springs), force k C along n, with the geometric
    // Hessian's diagonal, taken positive, lumped in (Eq. 17)
    let j = springA[r];
    if (j == i) j = springB[r];
    const q = 3 * j;
    const dx = px - x[q];
    const dy = py - x[q + 1];
    const dz = pz - x[q + 2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < PIVOT_FLOOR) continue;
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    const pen = springK[r];
    const f = pen * (len - springRest[r]);
    gx = gx + f * nx;
    gy = gy + f * ny;
    gz = gz + f * nz;
    const lump = Math.abs(f / len);
    h00 = h00 + pen * nx * nx + lump * (1.0 - nx * nx);
    h01 = h01 + pen * nx * ny;
    h02 = h02 + pen * nx * nz;
    h11 = h11 + pen * ny * ny + lump * (1.0 - ny * ny);
    h12 = h12 + pen * ny * nz;
    h22 = h22 + pen * nz * nz + lump * (1.0 - nz * nz);
  }
  // its slots: F = min(0, k C + lambda) (Eq. 13), their stiffness in H even while F is clamped to 0 within the margin
  // of their bound (as the reference's contacts), friction within mu |F|
  for (let s = SLOTS * i; s < SLOTS * i + SLOTS; s++) {
    const kind = kindOf(s, W);
    if (kind == 0 || kind == 3) continue;
    const p = 3 * s;
    let jx = slotN[p];
    let jy = slotN[p + 1];
    let jz = slotN[p + 2];
    let c = 0.0;
    let curve = 0.0;
    if (kind == 1) {
      const dx = px - slotT[p];
      const dy = py - slotT[p + 1];
      const dz = pz - slotT[p + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < PIVOT_FLOOR) continue;
      jx = -dx / len;
      jy = -dy / len;
      jz = -dz / len;
      c = slotOffset[s] - len;
      curve = 1.0 / len;
    } else
      c =
        jx * (px - slotT[p]) +
        jy * (py - slotT[p + 1]) +
        jz * (pz - slotT[p + 2]) -
        slotOffset[s];
    // (a row's error at the step's start is left, alpha of it, to post-stabilization: AVBD's stabilization, past what
    // DEPENETRATE takes back this step)
    c = c - alpha * Math.min(0.0, rowStart(o, p, s, kind, W) + DEPENETRATE * dt);
    const pen = slotPenalty[s];
    const f = Math.min(0.0, pen * c + slotLambda[s]);
    // (a contact adds its stiffness within the margin of touching, as the reference's, so H moves as it comes to
    // touch, one found early for a fast point staying out of H till then; the tether while its point lies within the
    // thickness of its bound, so a point reaching it never steps past unchecked; the backstop, a limit the point
    // leans on, comes on smoothly within its thickness)
    const j = s - SLOTS * i;
    const margin = instanceThickness[instance[i]];
    let k = pen;
    if (f == 0.0 && ((j == 0 && c > margin) || (j == 2 && c > MARGIN))) continue;
    if (f == 0.0 && j == 1) {
      if (c > margin) continue;
      k = pen * (1.0 - c / margin);
    }
    gx = gx + f * jx;
    gy = gy + f * jy;
    gz = gz + f * jz;
    // (a radial row's curvature lumped onto the diagonal, as springs do)
    const lump = -f * curve;
    h00 = h00 + k * jx * jx + lump * (1.0 - jx * jx);
    h01 = h01 + k * jx * jy;
    h02 = h02 + k * jx * jz;
    h11 = h11 + k * jy * jy + lump * (1.0 - jy * jy);
    h12 = h12 + k * jy * jz;
    h22 = h22 + k * jz * jz + lump * (1.0 - jz * jz);
    const mu = slotMu[s];
    if (mu > 0.0 && f < 0.0) {
      // the slip over the surface this step: its own motion less the surface's under it
      let ux = px - x0[o] - (slotT[p] - slotTWas[p]);
      let uy = py - x0[o + 1] - (slotT[p + 1] - slotTWas[p + 1]);
      let uz = pz - x0[o + 2] - (slotT[p + 2] - slotTWas[p + 2]);
      const un = ux * jx + uy * jy + uz * jz;
      ux = ux - un * jx;
      uy = uy - un * jy;
      uz = uz - un * jz;
      // friction rows (AVBD's): the multiplier carried from the last steps plus their own penalty on this step's
      // slip, within Coulomb's bound; their stiffness in H while the contact pushes, as Coulomb allows no friction
      // without a normal force
      const kt = slotPenaltyT[s];
      const ln =
        slotFriction[p] * jx +
        slotFriction[p + 1] * jy +
        slotFriction[p + 2] * jz;
      let fx = slotFriction[p] - ln * jx + kt * ux;
      let fy = slotFriction[p + 1] - ln * jy + kt * uy;
      let fz = slotFriction[p + 2] - ln * jz + kt * uz;
      // (a point that lay inside the surface at the step's start has no grip: friction acts between surfaces touching)
      const most = rowStart(o, p, s, kind, W) + slotOffset[s] < 0.0 ? 0.0 : -mu * f;
      const size = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (size > most) {
        fx = (fx * most) / size;
        fy = (fy * most) / size;
        fz = (fz * most) / size;
      }
      gx = gx + fx;
      gy = gy + fy;
      gz = gz + fz;
      h00 = h00 + kt * (1.0 - jx * jx);
      h01 = h01 - kt * jx * jy;
      h02 = h02 - kt * jx * jz;
      h11 = h11 + kt * (1.0 - jy * jy);
      h12 = h12 - kt * jy * jz;
      h22 = h22 + kt * (1.0 - jz * jz);
    }
  }
  // H dx = g by LDL^T, with the pivot floor rigid bodies use
  const d0 = h00;
  const l10 = h01 / d0;
  const l20 = h02 / d0;
  const d1 = Math.max(h11 - l10 * l10 * d0, h11 * PIVOT_FLOOR);
  const l21 = (h12 - l20 * l10 * d0) / d1;
  const d2 = Math.max(h22 - l20 * l20 * d0 - l21 * l21 * d1, h22 * PIVOT_FLOOR);
  const y0 = gx;
  const y1 = gy - l10 * y0;
  const y2 = gz - l20 * y0 - l21 * y1;
  const z2 = y2 / d2;
  const z1 = y1 / d1 - l21 * z2;
  const z0 = y0 / d0 - l10 * z1 - l20 * z2;
  x[o] = px - z0;
  x[o + 1] = py - z1;
  x[o + 2] = pz - z2;
}

// ---- orient: each rod segment's orientation at rest among its neighbours' with the points held, in closed form: it
// weighs too little for its spin to count (Stable Cosserat Rods, Hsu et al. 2025, Eq. 18 and 22). A held one turns with
// its instance's frame
export function orient(k, W) {
  const colourOffset = W.colourOffset;
  const instanceAsleep = W.instanceAsleep;
  const instanceCovers = W.instanceCovers;
  const instanceTurn = W.instanceTurn;
  const rodInstance = W.rodInstance;
  const rodQ = W.rodQ;
  const rodPose = W.rodPose;
  const rodRest = W.rodRest;
  const rodBend = W.rodBend;
  const rodStretch = W.rodStretch;
  const rodLength = W.rodLength;
  const rodA = W.rodA;
  const rodB = W.rodB;
  const rodBefore = W.rodBefore;
  const rodAfter = W.rodAfter;
  const x = W.x;
  const r = colourOffset + k;
  const n = rodInstance[r];
  if (instanceAsleep[n] != 0 || instanceCovers[n] == 0) return;
  const o = 4 * r;
  if (rodStretch[r] <= 0.0) {
    const t = 4 * n;
    const tx = instanceTurn[t];
    const ty = instanceTurn[t + 1];
    const tz = instanceTurn[t + 2];
    const tw = instanceTurn[t + 3];
    const sx = rodPose[o];
    const sy = rodPose[o + 1];
    const sz = rodPose[o + 2];
    const sw = rodPose[o + 3];
    rodQ[o] = tw * sx + tx * sw + ty * sz - tz * sy;
    rodQ[o + 1] = tw * sy - tx * sz + ty * sw + tz * sx;
    rodQ[o + 2] = tw * sz + tx * sy - ty * sx + tz * sw;
    rodQ[o + 3] = tw * sw - tx * sx - ty * sy - tz * sz;
    return;
  }
  const qx = rodQ[o];
  const qy = rodQ[o + 1];
  const qz = rodQ[o + 2];
  const qw = rodQ[o + 3];
  // (where its neighbours' rest turns would have it, each on its own side of the double cover)
  let bx = 0.0;
  let by = 0.0;
  let bz = 0.0;
  let bw = 0.0;
  const before = rodBefore[r];
  if (before >= 0) {
    const p = 4 * before;
    const px = rodQ[p];
    const py = rodQ[p + 1];
    const pz = rodQ[p + 2];
    const pw = rodQ[p + 3];
    const sx = rodRest[p];
    const sy = rodRest[p + 1];
    const sz = rodRest[p + 2];
    const sw = rodRest[p + 3];
    const wx = pw * sx + px * sw + py * sz - pz * sy;
    const wy = pw * sy - px * sz + py * sw + pz * sx;
    const wz = pw * sz + px * sy - py * sx + pz * sw;
    const ww = pw * sw - px * sx - py * sy - pz * sz;
    let c = rodBend[before];
    if (wx * qx + wy * qy + wz * qz + ww * qw < 0.0) c = -c;
    bx = c * wx;
    by = c * wy;
    bz = c * wz;
    bw = c * ww;
  }
  const next = rodAfter[r];
  if (next >= 0) {
    const p = 4 * next;
    const px = rodQ[p];
    const py = rodQ[p + 1];
    const pz = rodQ[p + 2];
    const pw = rodQ[p + 3];
    const sx = -rodRest[o];
    const sy = -rodRest[o + 1];
    const sz = -rodRest[o + 2];
    const sw = rodRest[o + 3];
    const wx = pw * sx + px * sw + py * sz - pz * sy;
    const wy = pw * sy - px * sz + py * sw + pz * sx;
    const wz = pw * sz + px * sy - py * sx + pz * sw;
    const ww = pw * sw - px * sx - py * sy - pz * sz;
    let c = rodBend[r];
    if (wx * qx + wy * qy + wz * qz + ww * qw < 0.0) c = -c;
    bx = bx + c * wx;
    by = by + c * wy;
    bz = bz + c * wz;
    bw = bw + c * ww;
  }
  const a = 3 * rodA[r];
  const b = 3 * rodB[r];
  const pull = 2.0 * rodStretch[r] * rodLength[r];
  const vx = pull * (x[b] - x[a]);
  const vy = pull * (x[b + 1] - x[a + 1]);
  const vz = pull * (x[b + 2] - x[a + 2]);
  const l = Math.sqrt(vx * vx + vy * vy + vz * vz) + Math.sqrt(bx * bx + by * by + bz * bz + bw * bw);
  // (l b + v b e3 conjugate)
  const ox = l * bx + vx * bz - vy * bw - vz * bx;
  const oy = l * by + vx * bw + vy * bz - vz * by;
  const oz = l * bz + vx * bx + vy * by + vz * bz;
  const ow = l * bw + vx * by - vy * bx + vz * bw;
  const size = Math.sqrt(ox * ox + oy * oy + oz * oz + ow * ow);
  if (size < 1e-30) return;
  rodQ[o] = ox / size;
  rodQ[o + 1] = oy / size;
  rodQ[o + 2] = oz / size;
  rodQ[o + 3] = ow / size;
}
// ---- twists: each strand's segments turned about their own ways to where their joints' twists balance, all at once: from
// segment to segment a turn at the root would take as many iterations as there are segments. One Newton step of
// bend (1 - <q of the next, q r>) in those turns, a row a segment
export function twists(k, W) {
  const instanceAsleep = W.instanceAsleep;
  const instanceCovers = W.instanceCovers;
  const rodInstance = W.rodInstance;
  const rodQ = W.rodQ;
  const rodRest = W.rodRest;
  const rodBend = W.rodBend;
  const rodBefore = W.rodBefore;
  const rodAfter = W.rodAfter;
  const strandFirst = W.strandFirst;
  const strandAt = W.strandAt;
  const rows = W.strandRows;
  const first = strandFirst[k];
  if (instanceAsleep[rodInstance[first]] != 0 || instanceCovers[rodInstance[first]] == 0) return;
  let at = STRAND * strandAt[k];
  let last = first;
  // (the segment before's pivot and what is asked of it, as far as its own joints say)
  let pivot = 0.0;
  let asks = 0.0;
  for (let r = first; r >= 0; r = rodAfter[r]) {
    const before = rodBefore[r];
    let own = 0.0;
    let asked = 0.0;
    if (before >= 0) {
      const o = 4 * before;
      const p = 4 * r;
      const sx = rodRest[o];
      const sy = rodRest[o + 1];
      const sz = rodRest[o + 2];
      const sw = rodRest[o + 3];
      const px = rodQ[o];
      const py = rodQ[o + 1];
      const pz = rodQ[o + 2];
      const pw = rodQ[o + 3];
      const qx = rodQ[p];
      const qy = rodQ[p + 1];
      const qz = rodQ[p + 2];
      const qw = rodQ[p + 3];
      // (q r, and q turned a half about its own z then r)
      const ax = pw * sx + px * sw + py * sz - pz * sy;
      const ay = pw * sy - px * sz + py * sw + pz * sx;
      const az = pw * sz + px * sy - py * sx + pz * sw;
      const aw = pw * sw - px * sx - py * sy - pz * sz;
      const bx = -pz * sx + py * sw - px * sz - pw * sy;
      const by = -pz * sy - py * sz - px * sw + pw * sx;
      const bz = -pz * sz + py * sy + px * sx + pw * sw;
      const bw = -pz * sw - py * sx + px * sy - pw * sz;
      let stiff = rodBend[before];
      const holds = qx * ax + qy * ay + qz * az + qw * aw;
      if (holds < 0.0) stiff = -stiff;
      // (what one's turn is worth in the other's is less where the rod bends between them, and its own is never less than
      // that, however far it is bent, so the strand's turns have one balance)
      const cross = 0.25 * stiff * (qy * bx - qx * by + qw * bz - qz * bw);
      own = Math.max(0.25 * stiff * holds, Math.abs(cross));
      asked = 0.5 * stiff * (qy * ax - qx * ay + qw * az - qz * aw);
      if (r != first) {
        pivot = Math.max(pivot + own, 1e-30);
        asks = asks + 0.5 * stiff * (qx * bx + qy * by + qz * bz + qw * bw);
        rows[at - STRAND] = -cross / pivot;
        rows[at - STRAND + 1] = asks / pivot;
        own = Math.max(own - (cross * cross) / pivot, own * PIVOT_FLOOR);
        asked = asked + (cross * asks) / pivot;
      }
    }
    pivot = own;
    asks = asked;
    last = r;
    at = at + STRAND;
  }
  let turn = 0.0;
  if (pivot > 0.0) turn = asks / pivot;
  for (let r = last; r >= 0; r = rodBefore[r]) {
    at = at - STRAND;
    if (r != last) turn = rows[at + 1] - rows[at] * turn;
    // (q turned by it about its own z)
    const o = 4 * r;
    const z = 0.5 * turn;
    const size = Math.sqrt(1.0 + z * z);
    const x = rodQ[o];
    const y = rodQ[o + 1];
    const c = rodQ[o + 2];
    const w = rodQ[o + 3];
    rodQ[o] = (x + y * z) / size;
    rodQ[o + 1] = (y - x * z) / size;
    rodQ[o + 2] = (c + w * z) / size;
    rodQ[o + 3] = (w - c * z) / size;
    if (r == first) return;
  }
}

// how steep the force of a contact that slides is: Coulomb's bound over how far it has slipped this step, never steeper than its
// penalty (the paper's Eq. 14; its demos leave the penalty in, and what it grew to while the contact held then holds it still)
function slidesAt(kt, most, sx, sy, sz, jx, jy, jz) {
  const sn = sx * jx + sy * jy + sz * jz;
  return Math.min(kt, most / Math.max(Math.sqrt(Math.max(0.0, sx * sx + sy * sy + sz * sz - sn * sn)), PIVOT_FLOOR));
}
// ---- strands: each strand's points moved together, one Newton step of all its rows at once. A pull at its root reaches
// its end within the step, which colours of points hand on a segment at a time, so rods' points are in no colour. Its
// matrix: each point's inertia, its target's stiffness and its contacts' along their normals; each segment's stretch
// along it and its pull across it; each joint's bending as the second difference of its points. A point is coupled to the
// two before it, so three are held at a time, a, b and c, and a is eliminated as c is read; what gives a back from b
// and c is kept in its row. In scalars, as a card waits long on a store it reads what it just wrote in.
// (a pass of WebGL 2 writes a row alone, so rods are not solved there: their world steps on the CPU)
export function strands(k, W) {
  const alpha = W.alpha;
  const instance = W.instance;
  const instanceAsleep = W.instanceAsleep;
  const heft = W.heft;
  const targetStiffness = W.targetStiffness;
  const target = W.target;
  const x = W.x;
  const xi = W.xi;
  const x0 = W.x0;
  const slotN = W.slotN;
  const slotT = W.slotT;
  const slotTWas = W.slotTWas;
  const slotOffset = W.slotOffset;
  const slotPenalty = W.slotPenalty;
  const slotLambda = W.slotLambda;
  const slotMu = W.slotMu;
  const slotFriction = W.slotFriction;
  const slotPenaltyT = W.slotPenaltyT;
  const rodA = W.rodA;
  const rodB = W.rodB;
  const rodQ = W.rodQ;
  const rodBefore = W.rodBefore;
  const rodAfter = W.rodAfter;
  const rodBend = W.rodBend;
  const rodStretch = W.rodStretch;
  const rodLength = W.rodLength;
  const strandFirst = W.strandFirst;
  const strandAt = W.strandAt;
  const rows = W.strandRows;
  const first = strandFirst[k];
  const strandSize = W.strandSize;
  const size = strandSize[k];
  const dt = timeOf(rodB[first], W);
  if (instanceAsleep[instance[rodB[first]]] != 0 || dt == 0.0) return;
  // (none yet: points that ask nothing and are coupled to none)
  let a00 = 1.0;
  let a01 = 0.0;
  let a02 = 0.0;
  let a11 = 1.0;
  let a12 = 0.0;
  let a22 = 1.0;
  let ag0 = 0.0;
  let ag1 = 0.0;
  let ag2 = 0.0;
  let b00 = 1.0;
  let b01 = 0.0;
  let b02 = 0.0;
  let b11 = 1.0;
  let b12 = 0.0;
  let b22 = 1.0;
  let bg0 = 0.0;
  let bg1 = 0.0;
  let bg2 = 0.0;
  // (b by a, a row of three a line)
  let ba00 = 0.0;
  let ba01 = 0.0;
  let ba02 = 0.0;
  let ba10 = 0.0;
  let ba11 = 0.0;
  let ba12 = 0.0;
  let ba20 = 0.0;
  let ba21 = 0.0;
  let ba22 = 0.0;
  let r = first;
  let last = first;
  let at = STRAND * strandAt[k] - 2 * STRAND;
  // (two past the end, to see the last two out)
  for (let n = 0; n < size + 2; n++) {
    let c00 = 1.0;
    let c01 = 0.0;
    let c02 = 0.0;
    let c11 = 1.0;
    let c12 = 0.0;
    let c22 = 1.0;
    let cg0 = 0.0;
    let cg1 = 0.0;
    let cg2 = 0.0;
    let cb00 = 0.0;
    let cb01 = 0.0;
    let cb02 = 0.0;
    let cb10 = 0.0;
    let cb11 = 0.0;
    let cb12 = 0.0;
    let cb20 = 0.0;
    let cb21 = 0.0;
    let cb22 = 0.0;
    let ca = 0.0;
    if (n < size) {
      const i = rodB[r];
      const o = 3 * i;
      const px = x[o];
      const py = x[o + 1];
      const pz = x[o + 2];
      const m = heft[i] / (dt * dt);
      const ks = targetStiffness[i];
      c00 = m + ks;
      c11 = m + ks;
      c22 = m + ks;
      cg0 = m * (xi[o] - px) + ks * (target[o] - px);
      cg1 = m * (xi[o + 1] - py) + ks * (target[o + 1] - py);
      cg2 = m * (xi[o + 2] - pz) + ks * (target[o + 2] - pz);
      for (let s = SLOTS * i + 2; s < SLOTS * i + 4; s++) {
        const kind = kindOf(s, W);
        if (kind != 2) continue;
        const p = 3 * s;
        const jx = slotN[p];
        const jy = slotN[p + 1];
        const jz = slotN[p + 2];
        const start = rowStart(o, p, s, kind, W);
        const c = jx * (px - slotT[p]) + jy * (py - slotT[p + 1]) + jz * (pz - slotT[p + 2]) - slotOffset[s] - alpha * Math.min(0.0, start + DEPENETRATE * dt);
        const f = Math.min(0.0, slotPenalty[s] * c + slotLambda[s]);
        if (f == 0.0 && c > MARGIN) continue;
        // (its friction as primal's: the multiplier and its penalty on this step's slip, within Coulomb's bound)
        let kt = 0.0;
        if (slotMu[s] > 0.0 && f < 0.0) {
          kt = slotPenaltyT[s];
          let tx = slotFriction[p] + kt * (px - x0[o] - (slotT[p] - slotTWas[p]));
          let ty = slotFriction[p + 1] + kt * (py - x0[o + 1] - (slotT[p + 1] - slotTWas[p + 1]));
          let tz = slotFriction[p + 2] + kt * (pz - x0[o + 2] - (slotT[p + 2] - slotTWas[p + 2]));
          const tn = tx * jx + ty * jy + tz * jz;
          tx = tx - tn * jx;
          ty = ty - tn * jy;
          tz = tz - tn * jz;
          const most = start + slotOffset[s] < 0.0 ? 0.0 : -slotMu[s] * f;
          const slip = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (slip > most) {
            tx = (tx * most) / slip;
            ty = (ty * most) / slip;
            tz = (tz * most) / slip;
            kt = slidesAt(kt, most, px - x0[o] - (slotT[p] - slotTWas[p]), py - x0[o + 1] - (slotT[p + 1] - slotTWas[p + 1]), pz - x0[o + 2] - (slotT[p + 2] - slotTWas[p + 2]), jx, jy, jz);
          }
          cg0 = cg0 - tx;
          cg1 = cg1 - ty;
          cg2 = cg2 - tz;
        }
        cg0 = cg0 - f * jx;
        cg1 = cg1 - f * jy;
        cg2 = cg2 - f * jz;
        const kn = slotPenalty[s] - kt;
        c00 = c00 + kt + kn * jx * jx;
        c01 = c01 + kn * jx * jy;
        c02 = c02 + kn * jx * jz;
        c11 = c11 + kt + kn * jy * jy;
        c12 = c12 + kn * jy * jz;
        c22 = c22 + kt + kn * jz * jz;
      }
      // (its segment from the point before: k along it, its pull over its length across it)
      const from = 3 * rodA[r];
      const ex = px - x[from];
      const ey = py - x[from + 1];
      const ez = pz - x[from + 2];
      const ee = Math.max(ex * ex + ey * ey + ez * ez, PIVOT_FLOOR * PIVOT_FLOOR);
      const stretch = rodStretch[r];
      const rest = rodLength[r];
      const qx = rodQ[4 * r];
      const qy = rodQ[4 * r + 1];
      const qz = rodQ[4 * r + 2];
      const qw = rodQ[4 * r + 3];
      const fx = stretch * (ex - rest * 2.0 * (qx * qz + qw * qy));
      const fy = stretch * (ey - rest * 2.0 * (qy * qz - qw * qx));
      const fz = stretch * (ez - rest * (1.0 - 2.0 * (qx * qx + qy * qy)));
      const pull = Math.max(0.0, fx * ex + fy * ey + fz * ez) / ee;
      const more = (stretch - pull) / ee;
      const k00 = pull + more * ex * ex;
      const k01 = more * ex * ey;
      const k02 = more * ex * ez;
      const k11 = pull + more * ey * ey;
      const k12 = more * ey * ez;
      const k22 = pull + more * ez * ez;
      c00 = c00 + k00;
      c01 = c01 + k01;
      c02 = c02 + k02;
      c11 = c11 + k11;
      c12 = c12 + k12;
      c22 = c22 + k22;
      cg0 = cg0 - fx;
      cg1 = cg1 - fy;
      cg2 = cg2 - fz;
      if (n > 0) {
        b00 = b00 + k00;
        b01 = b01 + k01;
        b02 = b02 + k02;
        b11 = b11 + k11;
        b12 = b12 + k12;
        b22 = b22 + k22;
        bg0 = bg0 + fx;
        bg1 = bg1 + fy;
        bg2 = bg2 + fz;
        cb00 = -k00;
        cb01 = -k01;
        cb02 = -k02;
        cb10 = -k01;
        cb11 = -k11;
        cb12 = -k12;
        cb20 = -k02;
        cb21 = -k12;
        cb22 = -k22;
      }
      // (the joint before it: rigidity over length on the turn between the segments' ways)
      const before = rodBefore[r];
      if (before >= 0) {
        const own = 1.0 / rest;
        const was = 1.0 / rodLength[before];
        const stiff = 0.25 * rodBend[before];
        const cc = stiff * own * own;
        c00 = c00 + cc;
        c11 = c11 + cc;
        c22 = c22 + cc;
        if (n > 0) {
          const cbs = -stiff * own * (own + was);
          const bb = stiff * (own + was) * (own + was);
          cb00 = cb00 + cbs;
          cb11 = cb11 + cbs;
          cb22 = cb22 + cbs;
          b00 = b00 + bb;
          b11 = b11 + bb;
          b22 = b22 + bb;
        }
        if (n > 1) {
          ca = stiff * own * was;
          const bas = -stiff * was * (own + was);
          const aa = stiff * was * was;
          ba00 = ba00 + bas;
          ba11 = ba11 + bas;
          ba22 = ba22 + bas;
          a00 = a00 + aa;
          a11 = a11 + aa;
          a22 = a22 + aa;
        }
      }
      last = r;
      r = rodAfter[r];
    }
    // (a eliminated: its inverse, with the pivot floor primal uses, and b and c less what it bears of them)
    const l10 = a01 / a00;
    const l20 = a02 / a00;
    const d1 = Math.max(a11 - l10 * a01, a11 * PIVOT_FLOOR);
    const l21 = (a12 - l20 * a01) / d1;
    const d2 = Math.max(a22 - l20 * a02 - l21 * l21 * d1, a22 * PIVOT_FLOOR);
    const m20 = l10 * l21 - l20;
    const i22 = 1.0 / d2;
    const i12 = -l21 * i22;
    const i02 = m20 * i22;
    const i11 = 1.0 / d1 - l21 * i12;
    const i01 = -l10 / d1 - l21 * i02;
    const i00 = 1.0 / a00 + (l10 * l10) / d1 + m20 * i02;
    const t00 = ba00 * i00 + ba01 * i01 + ba02 * i02;
    const t01 = ba00 * i01 + ba01 * i11 + ba02 * i12;
    const t02 = ba00 * i02 + ba01 * i12 + ba02 * i22;
    const t10 = ba10 * i00 + ba11 * i01 + ba12 * i02;
    const t11 = ba10 * i01 + ba11 * i11 + ba12 * i12;
    const t12 = ba10 * i02 + ba11 * i12 + ba12 * i22;
    const t20 = ba20 * i00 + ba21 * i01 + ba22 * i02;
    const t21 = ba20 * i01 + ba21 * i11 + ba22 * i12;
    const t22 = ba20 * i02 + ba21 * i12 + ba22 * i22;
    if (at >= STRAND * strandAt[k]) {
      rows[at] = i00;
      rows[at + 1] = i01;
      rows[at + 2] = i02;
      rows[at + 3] = i11;
      rows[at + 4] = i12;
      rows[at + 5] = i22;
      rows[at + 6] = ag0;
      rows[at + 7] = ag1;
      rows[at + 8] = ag2;
      rows[at + 9] = ba00;
      rows[at + 10] = ba01;
      rows[at + 11] = ba02;
      rows[at + 12] = ba10;
      rows[at + 13] = ba11;
      rows[at + 14] = ba12;
      rows[at + 15] = ba20;
      rows[at + 16] = ba21;
      rows[at + 17] = ba22;
      rows[at + 18] = ca;
    }
    at = at + STRAND;
    a00 = b00 - t00 * ba00 - t01 * ba01 - t02 * ba02;
    a01 = b01 - t00 * ba10 - t01 * ba11 - t02 * ba12;
    a02 = b02 - t00 * ba20 - t01 * ba21 - t02 * ba22;
    a11 = b11 - t10 * ba10 - t11 * ba11 - t12 * ba12;
    a12 = b12 - t10 * ba20 - t11 * ba21 - t12 * ba22;
    a22 = b22 - t20 * ba20 - t21 * ba21 - t22 * ba22;
    const ng0 = bg0 - t00 * ag0 - t01 * ag1 - t02 * ag2;
    const ng1 = bg1 - t10 * ag0 - t11 * ag1 - t12 * ag2;
    const ng2 = bg2 - t20 * ag0 - t21 * ag1 - t22 * ag2;
    ba00 = cb00 - ca * t00;
    ba01 = cb01 - ca * t10;
    ba02 = cb02 - ca * t20;
    ba10 = cb10 - ca * t01;
    ba11 = cb11 - ca * t11;
    ba12 = cb12 - ca * t21;
    ba20 = cb20 - ca * t02;
    ba21 = cb21 - ca * t12;
    ba22 = cb22 - ca * t22;
    b00 = c00 - ca * ca * i00;
    b01 = c01 - ca * ca * i01;
    b02 = c02 - ca * ca * i02;
    b11 = c11 - ca * ca * i11;
    b12 = c12 - ca * ca * i12;
    b22 = c22 - ca * ca * i22;
    bg0 = cg0 - ca * (i00 * ag0 + i01 * ag1 + i02 * ag2);
    bg1 = cg1 - ca * (i01 * ag0 + i11 * ag1 + i12 * ag2);
    bg2 = cg2 - ca * (i02 * ag0 + i12 * ag1 + i22 * ag2);
    ag0 = ng0;
    ag1 = ng1;
    ag2 = ng2;
  }
  // (back from the end, each from the two past it)
  let bx = 0.0;
  let by = 0.0;
  let bz = 0.0;
  let cx = 0.0;
  let cy = 0.0;
  let cz = 0.0;
  at = STRAND * (strandAt[k] + size);
  for (let q = last; q >= 0; q = rodBefore[q]) {
    at = at - STRAND;
    const near = rows[at + 18];
    const g0 = rows[at + 6] - rows[at + 9] * bx - rows[at + 12] * by - rows[at + 15] * bz - near * cx;
    const g1 = rows[at + 7] - rows[at + 10] * bx - rows[at + 13] * by - rows[at + 16] * bz - near * cy;
    const g2 = rows[at + 8] - rows[at + 11] * bx - rows[at + 14] * by - rows[at + 17] * bz - near * cz;
    const dx = rows[at] * g0 + rows[at + 1] * g1 + rows[at + 2] * g2;
    const dy = rows[at + 1] * g0 + rows[at + 3] * g1 + rows[at + 4] * g2;
    const dz = rows[at + 2] * g0 + rows[at + 4] * g1 + rows[at + 5] * g2;
    const o = 3 * rodB[q];
    x[o] = x[o] + dx;
    x[o + 1] = x[o + 1] + dy;
    x[o + 2] = x[o + 2] + dz;
    if (q == first) return;
    cx = bx;
    cy = by;
    cz = bz;
    bx = dx;
    by = dy;
    bz = dz;
  }
}

// ---- dual: each slot's multiplier, bounded to F <= 0, and its penalty ramped while it pushes (Eqs. 11, 16), in
// units of its point's inertia
export function slotDual(s, W) {
  const alpha = W.alpha;
  const instance = W.instance;
  const instanceRamp = W.instanceRamp;
  const x = W.x;
  const slotN = W.slotN;
  const slotT = W.slotT;
  const slotOffset = W.slotOffset;
  const slotPenalty = W.slotPenalty;
  const slotLambda = W.slotLambda;
  const slotMu = W.slotMu;
  const slotFriction = W.slotFriction;
  const slotTWas = W.slotTWas;
  const slotPenaltyT = W.slotPenaltyT;
  const x0 = W.x0;
  const kind = kindOf(s, W);
  const dt = timeOf(int(s / SLOTS), W);
  if (kind == 0 || kind == 3 || dt == 0.0) return;
  const o = 3 * int(s / SLOTS);
  const p = 3 * s;
  const ramp = instanceRamp[instance[int(s / SLOTS)]];
  let c = 0.0;
  if (kind == 1) {
    const dx = x[o] - slotT[p];
    const dy = x[o + 1] - slotT[p + 1];
    const dz = x[o + 2] - slotT[p + 2];
    c = slotOffset[s] - Math.sqrt(dx * dx + dy * dy + dz * dz);
  } else
    c =
      slotN[p] * (x[o] - slotT[p]) +
      slotN[p + 1] * (x[o + 1] - slotT[p + 1]) +
      slotN[p + 2] * (x[o + 2] - slotT[p + 2]) -
      slotOffset[s];
  c = c - alpha * Math.min(0.0, rowStart(o, p, s, kind, W) + DEPENETRATE * dt);
  const pen = slotPenalty[s];
  const lambda = Math.min(0.0, pen * c + slotLambda[s]);
  slotLambda[s] = lambda;
  // the friction multiplier: the tangential force its penalty on this step's slip asks, within Coulomb's bound; its
  // penalty ramped while it holds (Eq. 16, as the reference's friction rows)
  const mu = slotMu[s];
  if (mu > 0.0 && lambda < 0.0) {
    const jx = slotN[p];
    const jy = slotN[p + 1];
    const jz = slotN[p + 2];
    let ux = x[o] - x0[o] - (slotT[p] - slotTWas[p]);
    let uy = x[o + 1] - x0[o + 1] - (slotT[p + 1] - slotTWas[p + 1]);
    let uz = x[o + 2] - x0[o + 2] - (slotT[p + 2] - slotTWas[p + 2]);
    const un = ux * jx + uy * jy + uz * jz;
    const ln =
      slotFriction[p] * jx +
      slotFriction[p + 1] * jy +
      slotFriction[p + 2] * jz;
    const kt = slotPenaltyT[s];
    const sx = ux - un * jx;
    const sy = uy - un * jy;
    const sz = uz - un * jz;
    let fx = slotFriction[p] - ln * jx + kt * sx;
    let fy = slotFriction[p + 1] - ln * jy + kt * sy;
    let fz = slotFriction[p + 2] - ln * jz + kt * sz;
    const most = rowStart(o, p, s, kind, W) + slotOffset[s] < 0.0 ? 0.0 : -mu * lambda;
    const size = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (size > most) {
      fx = (fx * most) / size;
      fy = (fy * most) / size;
      fz = (fz * most) / size;
    } else
      slotPenaltyT[s] = Math.min(
        PENALTY_MAX * inertia(int(o / 3), W),
        kt + ramp * Math.sqrt(sx * sx + sy * sy + sz * sz),
      );
    slotFriction[p] = fx;
    slotFriction[p + 1] = fy;
    slotFriction[p + 2] = fz;
  } else for (let e = 0; e < 3; e++) slotFriction[p + e] = 0.0;
  if (lambda < 0.0)
    slotPenalty[s] = Math.min(
      PENALTY_MAX * inertia(int(o / 3), W),
      pen + ramp * Math.abs(c),
    );
}

// a row's C at the step's start, against where its surface or anchor was then (its motion since is this step's to
// solve, as the reference's C(x-) of both bodies)
function rowStart(o, p, s, kind, W) {
  const x0 = W.x0;
  const slotN = W.slotN;
  const slotTWas = W.slotTWas;
  const slotOffset = W.slotOffset;
  const dx = x0[o] - slotTWas[p];
  const dy = x0[o + 1] - slotTWas[p + 1];
  const dz = x0[o + 2] - slotTWas[p + 2];
  if (kind == 1) return slotOffset[s] - Math.sqrt(dx * dx + dy * dy + dz * dz);
  return slotN[p] * dx + slotN[p + 1] * dy + slotN[p + 2] * dz - slotOffset[s];
}

// ---- finalize: an attachment, a bound with no row, kept first so the velocity sees it (as a projection's does);
// then velocities from the step (BDF1), damped; then the tether's radial bound kept exactly by post-stabilization
// (what the iterations left over), which moves it without changing its velocity
function keepWithin(o, s, W) {
  const slotT = W.slotT;
  const slotOffset = W.slotOffset;
  const x = W.x;
  const p = 3 * s;
  const dx = x[o] - slotT[p];
  const dy = x[o + 1] - slotT[p + 1];
  const dz = x[o + 2] - slotT[p + 2];
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len <= slotOffset[s]) return;
  const k = slotOffset[s] / len;
  x[o] = slotT[p] + dx * k;
  x[o + 1] = slotT[p + 1] + dy * k;
  x[o + 2] = slotT[p + 2] + dz * k;
}
// a point as reduce() reads it: the most its springs stretch (length over rest), how deep it lies past its contact's
// surface (m, 0 with none), its speed and how far it lies from its target
export function measure(i, W) {
  const x = W.x;
  const v = W.v;
  const adjStart = W.adjStart;
  const adjRow = W.adjRow;
  const springA = W.springA;
  const springB = W.springB;
  const springC = W.springC;
  const springRest = W.springRest;
  const contactT = W.contactT;
  const contactN = W.contactN;
  const measured = W.measured;
  const target = W.target;
  const away = W.away;
  const o = 3 * i;
  let most = 0.0;
  for (let a = adjStart[i]; a < adjStart[i + 1]; a++) {
    const r = adjRow[a];
    if (springC[r] < 0 && springRest[r] > 0.0) {
      const p = 3 * springA[r];
      const q = 3 * springB[r];
      const dx = x[q] - x[p];
      const dy = x[q + 1] - x[p + 1];
      const dz = x[q + 2] - x[p + 2];
      most = Math.max(most, Math.sqrt(dx * dx + dy * dy + dz * dz) / springRest[r]);
    }
  }
  const along =
    (x[o] - contactT[o]) * contactN[o] + (x[o + 1] - contactT[o + 1]) * contactN[o + 1] + (x[o + 2] - contactT[o + 2]) * contactN[o + 2];
  measured[o] = most;
  measured[o + 1] = Math.max(0.0, -along);
  measured[o + 2] = Math.sqrt(v[o] * v[o] + v[o + 1] * v[o + 1] + v[o + 2] * v[o + 2]);
  const tx = x[o] - target[o];
  const ty = x[o + 1] - target[o + 1];
  const tz = x[o + 2] - target[o + 2];
  away[i] = Math.sqrt(tx * tx + ty * ty + tz * tz);
}
export function finalize(i, W) {
  const dt = timeOf(i, W);
  const mass = W.mass;
  const instance = W.instance;
  const instanceAsleep = W.instanceAsleep;
  const instanceDamping = W.instanceDamping;
  const instanceCarry = W.instanceCarry;
  const instanceFrame = W.instanceFrame;
  const x = W.x;
  const x0 = W.x0;
  const v = W.v;
  const vWas = W.vWas;
  const n = instance[i];
  if (mass[i] <= 0.0 || instanceAsleep[n] != 0 || dt == 0.0) return;
  const o = 3 * i;
  for (let s = SLOTS * i; s < SLOTS * i + SLOTS; s++)
    if (kindOf(s, W) == 3) keepWithin(o, s, W);
  // (damped against its instance's moving frame, as the inner friction it stands for is: going along with the frame, by
  // the share it was not carried, costs a point nothing)
  const keep = Math.exp(-instanceDamping[n] * dt);
  const f = 12 * n;
  const free = 1.0 - instanceCarry[n];
  const px = x0[o];
  const py = x0[o + 1];
  const pz = x0[o + 2];
  for (let e = 0; e < 3; e++) {
    const along =
      (instanceFrame[f + e] * px +
        instanceFrame[f + 3 + e] * py +
        instanceFrame[f + 6 + e] * pz +
        instanceFrame[f + 9 + e] -
        x0[o + e]) *
      free;
    vWas[o + e] = v[o + e];
    v[o + e] = (along + (x[o + e] - x0[o + e] - along) * keep) / dt;
  }
  for (let s = SLOTS * i; s < SLOTS * i + SLOTS; s++)
    if (kindOf(s, W) == 1) keepWithin(o, s, W);

}
