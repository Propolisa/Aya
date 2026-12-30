// Play's follow camera, as third-person games keep one: a spring arm from a pivot over the character (eased after it,
// offset to a shoulder and a height) as long as the player's zoom asks (the nominal distance), its end a probe that keeps
// the camera out of solids, and a way of handling what comes between the camera and the character: see through it,
// pull in front of it, come in at the same height, or leave it. As Unreal's SpringArm (probe, lag) and Cinemachine's
// Deoccluder (strategies, minimum occlusion time, thin obstacles, damping in and out). Engine-neutral: it asks the World
// (contracts.js) and answers where the camera goes and whether what stands between is to be drawn see-through.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { partNamed } from './bones.js';
import { springTo } from './spring.js';
import { waterOver } from './waters.js';

// what the follow camera can turn and zoom about; the character's parts as it stands, crouches or crawls
export const PIVOTS = { head: "The character's head", torso: "The character's torso", body: "The middle of the character's whole body, feet to head", ground: 'Height over the ground the character stands on' };
export const STRATEGIES = {
  'see-through': 'Keep the distance and draw what stands between in the look chosen',
  'pull-in': 'Come in front of what stands between, down to the closest allowed',
  'preserve-height': 'Come in at the same height until the character shows, down to the closest allowed',
  off: 'Ignore it: the camera keeps its distance and draws it as it is',
};
export const LOOKS = {
  fade: 'Dithered see-through, its opacity kept',
  wireframe: 'Only its wireframe',
  outline: 'Only its outline',
  blueprint: 'A flat blue tint with its outline',
  solid: 'As it is',
};
// how Play shows more than one player, as local co-op games do
export const PLAYER_VIEWS = {
  shared: 'One camera frames every player, standing back as far as Zoom Out allows',
  vertical: "Split screen side by side, each player with a follow camera of their own",
  horizontal: "Split screen one over the other, each player with a follow camera of their own",
};
const Metres = (title, description, min, max, step = 0.05) => z.number().min(min).max(max).meta({ title, description, step, precision: 2 });
const Seconds = (title, description) => z.number().min(0).max(5).meta({ title, description, step: 0.05, precision: 2 });

export const Camera = defineType({
  name: 'Camera', collection: 'cameras',
  describe: "Play's follow camera: its distance and zoom, its pivot, its collision probe and how it handles what comes between it and the character",
  doc: 'Play follows the character with the project\'s first Camera (cameras["play"] once a preset is applied), or the Default preset in a project without one. The wheel and a pinch zoom: the distance they set is kept on this device, within the zoom range. camera.preset_apply links a preset (Default, Classic Spring Arm, Blueprint, Cinematic, No Occlusion Handling).',
  schema: z.object({
    distance: Metres('Distance', 'The nominal distance from the pivot (m) until the player zooms', 0.5, 30, 0.1).default(5),
    nearest: Metres('Zoom In', 'The closest the player can zoom (m): near enough to see a face', 0.1, 30, 0.05).default(0.3),
    farthest: Metres('Zoom Out', 'The farthest the player can zoom (m)', 0.5, 60, 0.1).default(12),
    pivot: z.enum(Object.keys(PIVOTS)).default('torso').meta({ title: 'Pivot', description: 'What the camera turns and zooms about', descriptions: PIVOTS }),
    height: Metres('Height', 'The pivot over the ground the character stands on, with Pivot set to ground (m)', -2, 5).default(0.9),
    shoulder: Metres('Shoulder', "The pivot to the camera's right of the character (m), left when negative", -2, 2).default(0),
    lag: Seconds('Lag', 'How long the pivot takes to come half way to the character (s)').default(0.15),
    patience: Seconds('Patience', 'How long the camera takes to believe a change of pace (s): it glides at the average pace, so a stroke or a stride surges ahead of it and it eases after, hurrying only as the character gets far from it; 0 follows by Lag alone').default(0),
    probe: Metres('Probe Radius', 'How far the camera keeps out of solids (m); 0 lets it pass into them', 0, 1, 0.01).default(0.2),
    occlusion: z.enum(Object.keys(STRATEGIES)).default('see-through').meta({ title: 'Occlusion', description: 'What the camera does about what stands between it and the character', descriptions: STRATEGIES }),
    closest: z.number().min(0).max(1).default(0.7).meta({ title: 'Closest', description: 'The closest the camera comes to clear the view or keep out of solids, as a share of the distance', step: 0.05, precision: 2 }),
    closestMetres: Metres('Closest (m)', 'Nor closer than this (m)', 0, 10).default(0.5),
    minOcclusion: Seconds('Minimum Occlusion', 'How long the view stays blocked before the camera reacts (s), so a moment behind a ledge moves nothing').default(0.25),
    thin: Metres('Thin Obstacles', 'What is thinner than this along the view is ignored (m)', 0, 2).default(0.3),
    dampIn: Seconds('Damping In', 'How long the camera takes to come half way in (s)').default(0.2),
    dampOut: Seconds('Damping Out', 'How long the camera takes to go half way back out (s)').default(0.6),
    look: z.enum(Object.keys(LOOKS)).default('fade').meta({ title: 'Occluders', description: 'How what stands between the camera and the character is drawn', descriptions: LOOKS }),
    fade: Seconds('Fade', 'How long an occluder takes to change its look (s)').default(0.2),
    opacity: z.number().min(0).max(1).default(0.3).meta({ title: 'Opacity', description: 'How much of a faded occluder still shows', step: 0.05, precision: 2 }),
    under: z.number().min(0).max(80).nullable().default(null).meta({ title: 'Lowest Eye', description: 'How far under level the player may tilt the eye (deg), looking up at the character, far under for swimmers and fliers (none: as the framing keeps it)', step: 1, precision: 0 }),
    recentre: Seconds('Recentre', 'How long after the player last turned the view it swings back behind the way the character goes, up and down too, as flight and swim games follow (s); 0 never').default(0),
    recentreLag: Seconds('Recentre Lag', 'How long a recentring view takes to come half way behind (s)').default(0.6),
    over: z.number().min(0).max(80).default(0).meta({ title: 'Over', description: 'How far over the way it aims the eye stands behind a moving character (deg), looking down along its back; the character still goes the way aimed', step: 1, precision: 0 }),
    speedZoom: z.number().min(0).max(1).default(0).meta({ title: 'Speed Zoom', description: 'How much wider the view opens at Full Speed, as a share of its field of view', step: 0.05, precision: 2 }),
    fullSpeed: Metres('Full Speed', 'The speed the view opens fully at (m/s)', 0.1, 20, 0.1).default(6),
    bank: z.number().min(0).max(45).default(0).meta({ title: 'Bank', description: 'The most the view rolls into a turn (deg), as a flier or swimmer leans', step: 1, precision: 0 }),
    players: z.enum(Object.keys(PLAYER_VIEWS)).default('shared').meta({ title: 'Players', description: 'How Play shows two or more players', descriptions: PLAYER_VIEWS }),
  }),
});

// each lists what it changes from Default, the schema's defaults
export const CAMERA_PRESETS = {
  default: { name: 'Default', describe: 'Keeps its distance and draws what stands between see-through' },
  'spring-arm': { name: 'Classic Spring Arm', describe: 'Pulls in front of what stands between, with damping', occlusion: 'pull-in', closest: 0.1, closestMetres: 0.3, minOcclusion: 0, dampIn: 0.08, dampOut: 0.5 },
  blueprint: { name: 'Blueprint', describe: 'Draws what stands between as a blueprint', look: 'blueprint' },
  cinematic: { name: 'Cinematic', describe: 'Sees through what stands between, easing slowly', lag: 0.45, dampIn: 0.6, dampOut: 1.5, minOcclusion: 0.5, fade: 0.5 },
  shoulder: { name: 'Over the Shoulder', describe: 'Close behind the right shoulder, so what the screen centre aims at shows beside the character', distance: 2.8, nearest: 1.2, shoulder: 0.6, pivot: 'head', lag: 0.08 },
  swim: { name: 'Swim', describe: 'Follows a swimmer or flier every way it goes: swings back behind it, looks up at it from beneath and opens with speed', pivot: 'body', distance: 3.8, patience: 1.4, under: 75, over: 30, closest: 0.5, recentre: 1, recentreLag: 0.9, speedZoom: 0.3, fullSpeed: 1.6, bank: 14 },
  off: { name: 'No Occlusion Handling', describe: 'Still follows, but ignores what stands between: the view may be blocked. For a camera that stops following, use the Free view', occlusion: 'off', look: 'solid' },
};
const presets = new Map();
export const cameraPreset = (id) => presets.get(id) ?? presets.set(id, Camera.schema.parse({ id, ...CAMERA_PRESETS[id] })).get(id);
// the camera Play follows with: the project's first, else Default
// (one a Character's mode names is that mode's)
export const playCameraId = (data) => { const theirs = new Set(Object.values(data.characters ?? {}).flatMap((c) => (c.modes ?? []).map((m) => m.camera))); return Object.keys(data.cameras ?? {}).find((id) => !theirs.has(id)) ?? 'play'; };
// (a package made before a setting was added lacks it: its default)
const whole = new WeakMap();
const wholeOf = (c) => whole.get(c) ?? whole.set(c, Camera.schema.parse(c)).get(c);
const named = (data, id) => (data.cameras?.[id] ? wholeOf(data.cameras[id]) : CAMERA_PRESETS[id] ? cameraPreset(id) : null);
export const playCamera = (data) => named(data, playCameraId(data)) ?? cameraPreset('default');
// the camera of a Character's mode by name, or Play's own
export const modeCamera = (data, character, mode) => (mode && named(data, character?.modes?.find((m) => m.name === mode)?.camera)) || playCamera(data);
// Play's camera as a Character goes from mode to mode, over GOES s each time from the view as it is: every number eased, what is no
// number changed half way, and the distance the player zoomed to scaled as the two stand off. (data, character, mode, dt) answers its settings
const GOES = 1.2;
export function cameraOver() {
  let to = null, from = null, now = null, t = 0;
  return (data, character, mode, dt) => {
    const own = playCamera(data), goal = modeCamera(data, character, mode), told = { ...goal, under: goal.under ?? ((FRAMED.highest - Math.PI / 2) * 180) / Math.PI, scale: goal.distance / own.distance };
    if (goal !== to) { from = now; to = goal; t = 0; } t += dt; const u = from ? Math.min(1, t / GOES) : 1, k = u * u * (3 - 2 * u);
    now = Object.fromEntries(Object.keys(told).map((key) => [key, k < 1 && typeof told[key] === 'number' && typeof from[key] === 'number' ? from[key] + (told[key] - from[key]) * k : k < 0.5 ? from[key] : told[key]]));
    return now;
  };
}

// What the view makes of the way a character goes, from where it was (`s`, kept between frames; {} at first) and is, `dt` s
// on: { behind ({ alpha, beta } of an eye straight behind its way, up and down too; null while it hardly
// moves), zoom (the field of view's share, Speed Zoom) and bank (rad, all of Bank at `turning` rad/s) }. All eased, the
// slower the more Patience, so a stroke's surge never shakes the view.
const WAY = { ease: 0.25, bank: 0.35, moving: 0.2, turning: 1.2 };
export function wayView(s, at, dt, c) {
  const slow = Math.max(1, (c.patience ?? 0) / WAY.ease), k = (half) => 1 - Math.exp(-dt / (half * slow)), was = s.velocity ?? [0, 0, 0];
  s.velocity = was.map((v, i) => v + ((s.at && dt > 0 ? (at[i] - s.at[i]) / dt : 0) - v) * k(WAY.ease)); s.at = [...at];
  const [x, y, z] = s.velocity, speed = Math.hypot(x, y, z), across = Math.hypot(x, z);
  const turn = dt > 0 && across > WAY.moving && Math.hypot(was[0], was[2]) > WAY.moving ? Math.atan2(was[2] * x - was[0] * z, was[0] * x + was[2] * z) / dt : 0;
  s.bank = (s.bank ?? 0) + (Math.max(-1, Math.min(1, turn / WAY.turning)) * (c.bank * Math.PI) / 180 - (s.bank ?? 0)) * (1 - Math.exp(-dt / Math.max(WAY.bank, 0.6 * (c.patience ?? 0))));
  const behind = speed < WAY.moving ? null : { alpha: Math.atan2(-z, -x), beta: Math.min(Math.PI - 0.1, Math.max(0.1, Math.acos(Math.max(-1, Math.min(1, -y / speed))))) };
  return { behind, zoom: 1 + c.speedZoom * Math.min(1, speed / c.fullSpeed), bank: s.bank };
}
// an eye about the pivot `at` kept SUBMERGED m under the water the pivot is in: { beta, reach }, the tilt asked and how far
// off it may stand there (m), its tilt lowered only once it is as near as `nearest`; null out of water, and
// with the pivot near its surface, seen from over it: deep enough to stand over it there too, it goes under DEEP[1] m down and comes out DEEP[0] m down (`was` it under)
const SUBMERGED = 0.35, DIVES = 1, DEEP = [1.3, 1.8];
export function submerged(world, at, beta, nearest, was = true) {
  const surface = waterOver(world, at); if (surface === null || surface - at[1] < DEEP[was ? 0 : 1]) return null;
  const room = surface - SUBMERGED - at[1], tilt = Math.max(beta, Math.acos(Math.max(-1, Math.min(1, room / nearest)))), rise = Math.cos(tilt);
  return { beta: tilt, reach: rise > 1e-3 ? Math.max(nearest, room / rise) : Infinity };
}
// an angle eased toward another the short way round
export const swung = (a, b, by) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * by;

// The view a follow camera leads the player's with, the same in the app and an exported game: a while after they last turned it
// it swings behind the way the character goes (Recentre), stands over it while it moves (Over), goes under water with a
// pivot well under it, opens with speed and banks into turns. The tilt the player aims by (`player`) is theirs alone, so a character
// steered by it holds its way. `turned()`: the player turned the view. `update` answers { alpha, beta: the tilt the eye
// takes, reach: how far off it may stand (m), zoom: the field of view's share, bank: rad the view rolls }
export function leadView() {
  const way = {}, wet = [0, 0]; let unturned = 0, off = 0, sunk = null, under = false;
  return {
    turned() { unturned = 0; },
    update(dt, { position, alpha, player, pivot, distance, world, c }) {
      const { behind, zoom, bank } = wayView(way, position, dt, c); unturned += dt;
      const k = 1 - Math.exp(-dt / c.recentreLag), follows = c.recentre && unturned >= c.recentre && behind;
      if (follows) alpha = swung(alpha, behind.alpha, k);
      off += ((follows ? behind.beta - player : 0) - (behind ? (c.over * Math.PI) / 180 : 0) - off) * k;
      // (into the water with its pivot and out again over DIVES s, as it was last held while it leaves)
      const asked = Math.max(Math.min(player, FRAMED.lowest), player + off), kept = submerged(world, pivot, asked, c.closest * distance, under); under = !!kept; springTo(wet, kept ? 1 : 0, DIVES / 4, dt); sunk = kept ?? (wet[0] > 1e-3 ? sunk : null);
      const share = Math.min(1, wet[0]), beta = sunk ? asked + (Math.max(asked, sunk.beta) - asked) * share : asked, reach = sunk && sunk.reach < distance ? distance + (sunk.reach - distance) * share : Infinity;
      return { alpha, beta, reach, zoom, bank };
    },
  };
}
// the way a view looks, turned to alpha and beta, and what is up in it, rolled by `bank` about that way
export const lookOf = (alpha, beta) => wayOf(alpha, beta).map((v) => -v);
export function upOf(alpha, beta, bank) {
  const [x, y, z] = lookOf(alpha, beta), s = Math.sin(-bank), k = 1 - Math.cos(bank), c = Math.cos(bank); return [k * x * y - s * z, c + k * y * y, k * y * z + s * x];
}

// (VERTICAL: how many times the lag the pivot takes to follow the character up and down, so a step's bob or a landing's
// settle never reaches the view while a jump or a fall still carries it, as Unreal's spring arm lags height apart)
const VERTICAL = 2.5;
const ease = (dt, half) => (half > 0 ? 1 - Math.exp(-dt * Math.LN2 / half) : 1);
const along = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// the way from the pivot to the camera for the view's turn (alpha) and its tilt from straight up (beta), a sphere's angles
export const wayOf = (alpha, beta) => [Math.cos(alpha) * Math.sin(beta), Math.cos(beta), Math.sin(alpha) * Math.sin(beta)];
// the ground-plane way a view looks
export const aheadOf = (alpha) => [-Math.cos(alpha), -Math.sin(alpha)];

// rad/s a full push of Look turns the view; the view's field of view (rad) and the range a zoom keeps it in
export const LOOK = 2.5, FOV = { normal: 0.8, least: 0.35, most: 1.4 };
// (rad from straight up: the follow view's first tilt and the tilts a player may turn it to)
export const FRAMED = { beta: 1.35, lowest: 0.3, highest: 2 };
// (a Camera's Lowest Eye, deg under level, lowers the highest tilt)
export const tilted = (beta, c) => Math.min(c?.under != null ? Math.PI / 2 + (c.under * Math.PI) / 180 : FRAMED.highest, Math.max(FRAMED.lowest, beta));
export const lookedBy = ({ alpha, beta }, look, dt) => ({ alpha: alpha - look[0] * LOOK * dt, beta: beta + look[1] * LOOK * dt });

// a Character's parts over the ground it stands on (m): its head, its torso (between its hips and shoulders) and its
// whole body's middle (between its lowest and highest joints); null without a skeleton or joints
const TORSO = ['LeftHip', 'RightHip', 'LeftShoulder', 'RightShoulder'];
export function aimsOf(skeleton, joints, ground) {
  if (!skeleton?.names || !joints) return null;
  const torso = TORSO.map((n) => joints[partNamed(skeleton, n)]), ys = joints.map((j) => j[1]), top = Math.max(...ys);
  return { head: (joints[partNamed(skeleton, 'Head')]?.[1] ?? top) - ground, torso: torso.every(Boolean) ? torso.reduce((y, j) => y + j[1], 0) / 4 - ground : null, body: (Math.min(...ys) + top) / 2 - ground };
}
// (rad: the steepest the camera rises to, from straight up; m: how finely a free place is found; m the character may jump in a
// frame before the camera cuts to it; m a pull-in steps by; rad a rise steps by)
const STEEPEST = 0.15, FINE = 0.01, CUT = 3, PULL = 0.1, RISE = 0.05;
// (m to the right of and over the pivot of the points on the character that what stands between may hide: head, middle,
// knees, sides)
const HIDES = [[0, 0.7], [0, 0], [0, -0.6], [-0.35, 0], [0.35, 0]];

// The obstacle between two places, unless it is thinner than `thin` along the line (the terrain never is): how far from
// `from` it starts, or null
function blocker(world, from, to, thin) {
  const far = gap(from, to); if (far < FINE) return null;
  const way = to.map((v, k) => (v - from[k]) / far), front = world.ray(from, way, far);
  if (!front) return null;
  const near = gap(front.at, from);
  if (!thin || front.tags.includes('ground')) return near;
  const back = world.ray(to, way.map((v) => -v), far);
  return !back || far - gap(back.at, to) - near >= thin ? near : null;
}

// The camera's state from frame to frame, starting at `nominal` m. update() places it for this frame; zoom() moves the
// nominal distance by the player's wheel or pinch.
// `s.follow` ([place, velocity] an axis) gliding toward `goal` at the pace it keeps on average, `patience` s to believe a
// change of it and to close half of what it is off by, the sooner the further off past LEASH of the view's distance
const LEASH = 0.15;
export function glide(s, goal, dt, patience, distance, lag = 0) {
  if (dt <= 0) return;
  const off = Math.hypot(...goal.map((v, k) => v - s.follow[k][0])) / (LEASH * distance), half = Math.max(lag, patience / (1 + off ** 4)), k = 1 - Math.exp(-dt * Math.LN2 / half);
  s.pace ??= { at: [...goal], v: [0, 0, 0] };
  s.pace.v = s.pace.v.map((v, e) => v + ((goal[e] - s.pace.at[e]) / dt - v) * k); s.pace.at = [...goal];
  s.follow.forEach((xv, e) => { xv[0] += s.pace.v[e] * dt; springTo(xv, goal[e], half, dt); });
}

export function followCamera(nominal) {
  const s = { nominal, distance: nominal, rise: 0, pivot: null, goal: null, blocked: 0, hidden: 0, between: false };
  const zoom = (by, { nearest, farthest }) => {
    const was = s.nominal; s.nominal = Math.min(farthest, Math.max(nearest, s.nominal + by));
    s.distance = Math.max(0, s.distance + s.nominal - was);
  };
  // at: where the character stands ([x, ground, z]); aims: its head's, torso's and whole body's middle heights over that
  // ground ({ head, torso, body }, m); alpha, beta: the view the player turned to; c: the Camera's settings; frame: m the
  // camera stands back at least to keep every player in view (within Zoom Out); reach: m it stands back at most
  function update(dt, { at, aims = null, alpha, beta, world, c, frame = 0, reach = Infinity }) {
    // (the pivot follows on critically damped springs, never jolted by the goal's jumps)
    const aim = aims?.[c.pivot], rise = c.pivot !== 'ground' && aim != null ? aim : c.height;
    const right = [-Math.sin(alpha), 0, Math.cos(alpha)], goal = [at[0] + right[0] * c.shoulder, at[1] + rise, at[2] + right[2] * c.shoulder];
    const cut = !s.goal || gap(goal, s.goal) > CUT, nominal = s.nominal * (c.scale ?? 1); s.goal = goal;
    // (no longer gliding, it goes on as fast as it went)
    if (!c.patience && s.pace) { s.follow.forEach((xv, k) => { xv[1] += s.pace.v[k]; }); s.pace = null; }
    if (cut) { s.follow = goal.map((v) => [v, 0]); s.pace = null; }
    else if (c.patience > 0) glide(s, goal, dt, c.patience, Math.min(nominal, s.distance), c.lag);
    else if (c.lag > 0) s.follow.forEach((xv, k) => springTo(xv, goal[k], k === 1 ? c.lag * VERTICAL : c.lag, dt));
    else s.follow = goal.map((v) => [v, 0]);
    s.pivot = s.follow.map(([v]) => v);
    if (cut) Object.assign(s, { distance: nominal, rise: 0, blocked: 0, hidden: 0 });
    const N = Math.min(reach, Math.max(nominal, Math.min(c.farthest, frame))), least = Math.min(N, Math.max(c.closest * N, c.closestMetres));
    const tilt = (rise) => Math.max(STEEPEST, beta - rise), place = (d, rise) => { const way = wayOf(alpha, tilt(rise)); return s.pivot.map((v, k) => v + way[k] * d); };
    const inside = (d, rise) => c.probe > 0 && (world.overlap(place(d, rise), place(d, rise), c.probe)?.depth ?? 0) > 0;

    // (the nominal view decides what a strategy does, so a camera pulled in stays in while it is blocked)
    const block = c.occlusion === 'off' ? null : blocker(world, s.pivot, place(N, 0), c.thin);
    s.blocked = block === null ? 0 : s.blocked + dt;
    let want = N, wantRise = 0;
    if (s.blocked >= c.minOcclusion && block !== null) {
      if (c.occlusion === 'pull-in') want = Math.max(least, block - c.probe);
      if (c.occlusion === 'preserve-height') [want, wantRise] = sameHeight(N, least);
    }
    s.distance = Math.min(reach, s.distance + (want - s.distance) * ease(dt, want < s.distance ? c.dampIn : c.dampOut));
    s.rise += (wantRise - s.rise) * ease(dt, wantRise > s.rise ? c.dampIn : c.dampOut);
    keepOut(least);

    const camera = place(s.distance, s.rise), targets = HIDES.map(([r, h]) => [s.pivot[0] + right[0] * r, s.pivot[1] + h, s.pivot[2] + right[2] * r]);
    const hiding = c.occlusion !== 'off' && targets.some((t) => blocker(world, t, camera, c.thin) !== null);
    s.hidden = hiding ? s.hidden + dt : 0;
    s.between = hiding && s.hidden >= c.minOcclusion;
    return { pivot: s.pivot, camera, targets, distance: s.distance, beta: tilt(s.rise), between: s.between };

    // the farthest place in at the nominal camera's height whose view of the pivot is clear, as [distance, rise]
    function sameHeight(far, near) {
      const up = Math.cos(beta) * far, flat = (d) => Math.sqrt(Math.max(0, d * d - up * up));
      const asRise = (d) => [d, beta - Math.atan2(flat(d), up)];
      for (let d = far; d > near; d -= PULL) {
        const way = wayOf(alpha, Math.atan2(flat(d), up));
        if (blocker(world, s.pivot, s.pivot.map((v, k) => v + way[k] * d), c.thin) === null) return asRise(d);
      }
      return asRise(near);
    }
    // the camera out of solids, at once: in along the arm while it comes in through a solid's near side, up while it comes
    // down onto a top or in through a far side, each no further than allowed; past that, in as far as it takes
    function keepOut(near) {
      if (!inside(s.distance, s.rise)) return;
      const p = place(s.distance, s.rise), hit = world.overlap(p, p, c.probe), way = wayOf(alpha, tilt(s.rise));
      const facing = hit.normal[0] * way[0] + hit.normal[1] * way[1] + hit.normal[2] * way[2], upward = hit.normal[1] > 0.5 || facing > 0.5;
      const pull = (floor) => () => free((d) => !inside(d, s.rise), s.distance, floor, -PULL, (d) => (s.distance = d));
      const rise = () => free((r) => !inside(s.distance, r), s.rise, beta - STEEPEST, RISE, (r) => (s.rise = r));
      for (const step of upward ? [rise, pull(near), pull(0)] : [pull(near), rise, pull(0)]) if (step()) return;
    }
  }
  return { state: s, update, zoom };
}

// (uneven noise from partials at these Hz, -1 to 1: a hand's tremor, and a held breath's slow sway)
const noise = (hz, t, k) => hz.reduce((sum, f, i) => sum + Math.sin(2 * Math.PI * t * f * (1 + 0.13 * k) + 1.7 * i + 2.3 * k), 0) / hz.length;
const TREMOR = [7.3, 9.1, 11.8], SWAY = [0.6, 1.1];
const unit = (v) => { const l = Math.hypot(...v); return l ? v.map((x) => x / l) : v; };
const anglesOf = (w) => [Math.atan2(w[2], w[0]), Math.acos(Math.max(-1, Math.min(1, w[1])))];
// the turn [x, y, z, w] taking unit way u to unit way v, the least turn (half round when opposite)
function turnBetween(u, v) {
  const r = u[0] * v[0] + u[1] * v[1] + u[2] * v[2] + 1;
  const q = r < 0.001 ? (Math.abs(u[0]) > Math.abs(u[2]) ? [-u[1], u[0], 0, 0] : [0, -u[2], u[1], 0]) : [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0], r];
  return unit(q);
}
const rotated = ([x, y, z, w], p) => {
  const tx = 2 * (y * p[2] - z * p[1]), ty = 2 * (z * p[0] - x * p[2]), tz = 2 * (x * p[1] - y * p[0]);
  return [p[0] + w * tx + y * tz - z * ty, p[1] + w * ty + z * tx - x * tz, p[2] + w * tz + x * ty - y * tx];
};
// A view (an orbit about `target`: alpha, beta and radius as wayOf has them, its field of view `fov`) with what a Frame's
// camera asks laid over it at time `t` s (contracts.js Frame camera): fov scaled by zoom, the eye moved `pull` of the way
// to `from`, turned `pull` of the way toward `toward`, then shaken and swayed by noise, about `about` when given.
export function askedView({ target, alpha, beta, radius, fov }, ask, t) {
  const framed = target.map((v, k) => v + wayOf(alpha, beta)[k] * radius);
  const eye = ask.from && ask.pull ? along(framed, ask.from, ask.pull) : framed;
  let [a, b] = [alpha, beta];
  if (ask.toward && ask.pull) {
    const look = unit(target.map((v, k) => v - framed[k])), aim = unit(ask.toward.map((v, k) => v - eye[k]));
    [a, b] = anglesOf(unit(along(look, aim, ask.pull)).map((v) => -v));
    a += Math.round((alpha - a) / (2 * Math.PI)) * 2 * Math.PI;
  }
  const rad = Math.PI / 180, [a0, b0] = [a, b];
  for (const k of [0, 1]) {
    const by = rad * (ask.shake * noise(TREMOR, t, k) + ask.sway * noise(SWAY, t, k));
    if (k) b += by; else a += by;
  }
  const seen = ask.about ? ask.about.map((v, k) => v + rotated(turnBetween(wayOf(a0, b0), wayOf(a, b)), eye.map((e, j) => e - ask.about[j]))[k]) : eye;
  return { target: seen.map((v, k) => v - wayOf(a, b)[k] * radius), alpha: a, beta: b, fov: fov * ask.zoom };
}

// the first value from `from` toward `to` in steps of `by` that is `ok`, found to FINE between the last step and it, then
// given to `take`; false when there is none
function free(ok, from, to, by, take) {
  if ((to - from) * by <= 0) return false;
  for (let v = from + by, was = from; by > 0 ? v <= to + 1e-9 : v >= to - 1e-9; was = v, v += by) {
    if (!ok(v)) continue;
    let bad = was, good = v; while (Math.abs(good - bad) > FINE) { const mid = (good + bad) / 2; if (ok(mid)) good = mid; else bad = mid; }
    take(good); return true;
  }
  if (ok(to)) { take(to); return true; }
  return false;
}
