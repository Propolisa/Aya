// The light a body is looked at in: soft boxes round it, each a lamp that lights it and a panel that shows in its sheen and eyes, and what the
// room gives back from above and below. A room is plain data, so one guessed from a photograph is one like any other.
const B = () => globalThis.BABYLON, SIZE = 64, DEG = Math.PI / 180;
/** rooms by name: `boxes` { round, up (degrees, round from straight ahead of the face), wide (degrees), power, colour, sharp: whether it stays a lamp }, `sky`, `ground` and the backdrop's colours, linear; `flat` for no light at all, each thing its own colour; `photo` for the light a body's own photo was taken in, where it has one (photo-light.js) */
export const ROOMS = {
  Studio: { boxes: [{ round: -36, up: 22, wide: 22, power: 2.7, colour: [1, 0.985, 0.965], sharp: true }, { round: 58, up: 8, wide: 48, power: 0.55, colour: [0.86, 0.92, 1] }, { round: 158, up: 34, wide: 30, power: 2.6, colour: [0.93, 0.96, 1], sharp: true }], sky: [0.16, 0.165, 0.18], ground: [0.07, 0.068, 0.066] },
  Window: { boxes: [{ round: -72, up: 14, wide: 52, power: 3, colour: [0.88, 0.94, 1], sharp: true }], sky: [0.12, 0.125, 0.135], ground: [0.09, 0.08, 0.07] },
  Outdoors: { boxes: [{ round: 42, up: 52, wide: 9, power: 3.6, colour: [1, 0.93, 0.82], sharp: true }], sky: [0.42, 0.52, 0.7], ground: [0.2, 0.18, 0.13] },
  Dusk: { boxes: [{ round: -98, up: 6, wide: 20, power: 3.2, colour: [1, 0.55, 0.26], sharp: true }, { round: 60, up: 20, wide: 60, power: 0.5, colour: [0.45, 0.58, 1] }], sky: [0.16, 0.18, 0.3], ground: [0.09, 0.07, 0.06] },
  'Low Sun': { boxes: [{ round: -68, up: 30, wide: 14, power: 3, colour: [1, 0.84, 0.64], sharp: true }, { round: 12, up: 28, wide: 17, power: 0.42, colour: [0.95, 0.97, 1] }], sky: [0.075, 0.07, 0.07], ground: [0.05, 0.036, 0.026] },
  Even: { boxes: [], sky: [0.78, 0.78, 0.78], ground: [0.6, 0.6, 0.6] },
  'Colour Only': { boxes: [], sky: [1, 1, 1], ground: [1, 1, 1], flat: true },
  'Its Photo': { boxes: [], sky: [0.78, 0.78, 0.78], ground: [0.6, 0.6, 0.6], photo: true },
};
/** the room's first lamp: how broad it is, as what it lights fades by (0 is the sun, hard), and the way it lies; and how much of a pixel one frame tells of, less while many are added up */
export const lamps = { fine: 1, broad: 0, way: [0, 0.5, 0.86] };
// (the way a box lies from a face that looks along `ahead`)
const wayOf = ({ round, up }, [x, , z]) => { const a = Math.atan2(x, z) + round * DEG, c = Math.cos(up * DEG); return [c * Math.sin(a), Math.sin(up * DEG), c * Math.cos(a)]; };
// (what a panel shows `off` degrees from its middle, and how much falls on what faces it when it shines with 1)
const shown = (wide, off) => { const k = Math.max(0, Math.min(1, (wide / 2 + 4 - off) / 8)); return k * k * (3 - 2 * k); }, falls = {};
const fallOf = (wide) => (falls[wide] ??= Array.from({ length: 900 }, (_, i) => (i + 0.5) / 10).reduce((sum, off) => sum + shown(wide, off) * Math.PI * Math.sin(2 * off * DEG) * 0.1 * DEG, 0));
// (how much falls, for its power, on what faces a box that is a lamp: its panel shines with as much)
const LAMP = 2.4;
/** the light that comes from a way, in a room about a face; `soft` leaves out what its lamps already give */
export function lightFrom([x, y, z], room, ahead, soft = false) {
  const t = 0.5 + 0.5 * y, out = room.sky.map((s, e) => room.ground[e] + (s - room.ground[e]) * t * t * (3 - 2 * t)); for (const box of room.boxes) { if (soft && box.sharp) continue; const w = wayOf(box, ahead), off = Math.acos(Math.max(-1, Math.min(1, x * w[0] + y * w[1] + z * w[2]))) / DEG, k = shown(box.wide, off), fill = box.power * (box.sharp ? LAMP / fallOf(box.wide) : 1.9 / Math.max(0.12, (1 - Math.cos((box.wide / 2) * DEG)) * 6.5)); if (k) box.colour.forEach((c, e) => (out[e] += c * fill * k)); } return out;
}
// (a cube's faces as the renderer lays them: +x, -x, +y, -y, +z, -z)
const FACES = [(u, v) => [1, -v, -u], (u, v) => [-1, -v, u], (u, v) => [u, 1, v], (u, v) => [u, -1, -v], (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1]];
// (always as many lamps, so no material is made again for another room)
/** a room's light put about a scene for a face that looks along `ahead`; `from(way)` what comes from each way where the room is a photo's; answers how to take it away again */
export function lit(scene, name, ahead = [0, 0, 1], from = null) {
  const b = B(), room = ROOMS[name] ?? ROOMS.Studio; shoot(!!room.flat); const was = scene.lights.filter((l) => l.isEnabled()), env = scene.environmentTexture, much = scene.environmentIntensity; was.forEach((l) => l.setEnabled(false));
  const facesOf = (soft) => FACES.map((of) => { const out = new Float32Array(4 * SIZE * SIZE); for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) { const d = of((2 * (i + 0.5)) / SIZE - 1, (2 * (j + 0.5)) / SIZE - 1), l = Math.hypot(...d); out.set([...(room.photo && from ? from(d.map((v) => v / l)) : lightFrom(d.map((v) => v / l), room, ahead, soft)), 1], 4 * (j * SIZE + i)); } return out; }), faces = facesOf(false), round = facesOf(true);
  const cube = new b.RawCubeTexture(scene, faces.map((f) => Uint16Array.from(f, (v) => b.ToHalfFloat(v))), SIZE, b.Constants.TEXTUREFORMAT_RGBA, b.Constants.TEXTURETYPE_HALF_FLOAT, true, false, b.Constants.TEXTURE_TRILINEAR_SAMPLINGMODE); cube.gammaSpace = false; cube.lodGenerationScale = 0.8; const about = b.CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({ size: SIZE, right: round[0], left: round[1], up: round[2], down: round[3], front: round[4], back: round[5], format: b.Constants.TEXTUREFORMAT_RGBA, type: b.Constants.TEXTURETYPE_FLOAT, gammaSpace: false });
  const sharp = room.boxes.filter((x) => x.sharp), dark = { round: 0, up: 45, power: 0, colour: [0, 0, 0] }, up = [0, 1].map((i) => sharp[i] ?? dark).map((box, i) => { const l = new b.DirectionalLight(`aya lamp ${i}`, b.Vector3.FromArray(wayOf(box, ahead).map((v) => -v)), scene); l.intensity = box.power * LAMP; l.diffuse = new b.Color3(...box.colour); l.specular = b.Color3.Black(); return l; }); if (sharp[0]) lamps.way = wayOf(sharp[0], ahead); lamps.broad = 0.6 * Math.sin(((sharp[0]?.wide ?? 0) / 2) * DEG);
  // (blurred for each roughness, so a panel shows sharp in an eye and as a sheen on skin)
  let gone = false; new b.HDRFiltering(scene.getEngine(), { samples: 512 }).prefilter(cube).then(() => { cube.sphericalPolynomial = about; if (!gone) Object.assign(scene, { environmentTexture: cube, environmentIntensity: 1 }); }).catch((e) => console.error('the room could not be lit:', e.message));
  return () => { gone = true; for (const [m, own] of borrowed) Object.assign(m, own); borrowed.clear(); up.forEach((l) => l.dispose()); scene.environmentTexture = env; cube.dispose(); scene.environmentIntensity = much; was.forEach((l) => l.setEnabled(true)); };
}
// (one film for all that is seen there, and the colours as they are where there is no light)
const films = new Set(), borrowed = new Map(); let film = null, flat = false;
function shoot(plain) { const b = B(); flat = plain; film ??= new b.ImageProcessingConfiguration(); Object.assign(film, { exposure: flat ? 1 : 0.68, contrast: flat ? 1 : 1.12, toneMappingEnabled: !flat, toneMappingType: b.ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL }); for (const m of [...films, ...borrowed.keys()]) m.unlit = flat; }
/** how what is lit there is brought to a screen, as film does: a material's own, the rest of the view left as it is */
export function developed(material) { if (!film) shoot(flat); films.add(material); material.onDisposeObservable.add(() => films.delete(material)); return Object.assign(material, { imageProcessingConfiguration: film, unlit: flat }); }
/** the same for a material that is not a body's own, such as its model's, until the room is taken away */
export function developedToo(material) { if (!film || !material || borrowed.has(material) || films.has(material)) return; borrowed.set(material, { imageProcessingConfiguration: material.imageProcessingConfiguration, unlit: !!material.unlit }); Object.assign(material, { imageProcessingConfiguration: film, unlit: flat }); }
