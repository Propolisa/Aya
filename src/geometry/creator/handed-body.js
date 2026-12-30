// Aya's own body in the light handed on over it (handed-light.js), as any game has it from its files: the head's points are those of GNM's head as it lies under her
// face, each jaw's are chosen of its teeth and gums, and every part drawn is tied to them. All of that is worked out in a worker and kept in the project.
import { handedLight } from './handed-light.js';
import { unpackedLists } from './handed-lists.js';
import { listed, tied } from './jobs.js';
import { keptOnce } from './kept-parts.js';
import { cardOf, read, xyz } from './card.js';
import { THROUGH } from './mouth-shade.js';
import { shadeBy } from './skin-shade.js';
import { lamps } from './light-room.js';

const B = () => globalThis.BABYLON, kept = (named, from, make) => keptOnce(`light/${named}`, from, async () => { const got = await make(); return got && { file: new Uint8Array(got.bytes) }; }).then((had) => had && unpackedLists(had.file.slice().buffer));
/** the light on one body: `under` its face as it moves (face-skin.js), `named` it. faced(tiles, meshesOf) ties the parts of her head as they come, jaws(teeth) her teeth; step({ rest, taken, seats, lips }) works out a frame of it, `rest` the
 * matrix her parts stand by, `taken` her head's from rest, `seats` each jaw's mesh, lips() their line and the way ahead, `moved` another number once anything stands otherwise, and answers whether it is on them; free() lets go */
export async function bodyLight(scene, under, field, { named, up }) {
  const engine = scene.getEngine(), { motion, rest } = under, skin = motion.skin, positions = rest.slice(0, 3 * motion.skinned), from = { positions, skin, law: 'sheets' }, head = await kept(`${named}-points`, from, () => listed({ part: 'head', positions, indices: Uint32Array.from(skin), up })); if (!head) return null;
  const shade = shadeBy(field), on = handedLight(engine, head, { shade }), parts = new Map(), teeth = new Map(); let gone = false, last = '';
  const device = await cardOf(), own = async (d) => { const [P, N, I, ix] = await Promise.all([read(device, d.at[0].raw, 16 * d.count), read(device, d.at[1].raw, 16 * d.count), read(device, d.is.raw, 16 * d.count), read(device, d.index.raw, 4 * d.indices)]); return { positions: xyz(new Float32Array(P)), normals: xyz(new Float32Array(N)), is: new Float32Array(I), indices: new Uint32Array(ix) }; };
  const letGo = (was) => { was?.meshes().forEach((m) => { if (m.handed?.shown === was.shown) m.handed = null; }); was?.free(); }, only = (stays) => { for (const [p, was] of parts) if (!stays(p)) { letGo(was); parts.delete(p); } };
  return {
    async faced(tiles, meshesOf) {
      const now = new Set(tiles.map((t) => t.part)); only((p) => now.has(p));
      await Promise.all(tiles.filter((t) => !parts.has(t.part)).map(async (t) => {
        const { part } = t; parts.set(part, null); const [P, N] = (await Promise.all([part.rest.raw, part.home[1]].map((b) => read(device, b, 16 * part.count)))).map((b) => xyz(new Float32Array(b))), ties = await kept(`${named}-${t.name}`, { part: part.uid ?? P, count: part.count, head: from }, () => tied({ part: 'head', tables: { rest: head.rest, normals: head.normals, points: head.points, open: head.open }, positions: P, normals: N, up })); if (gone || part.gone || !parts.has(part)) return;
        const drawn = on.on(ties, { from: ties.from, normals: part.at[1].held, places: part.at[0].held, stood: part.rest.held, stride: 4, offset: 0 }); parts.set(part, { ...drawn, meshes: () => meshesOf(t) }); last = '';
      }));
    },
    async jaws(made) {
      for (const [jaw, d] of Object.entries(made ?? {})) { const was = teeth.get(jaw); if (!d || was?.d === d) continue; was?.on?.free(); teeth.set(jaw, { d }); const mesh = await own(d), tables = await kept(`${named}-${jaw}`, { positions: mesh.positions, is: mesh.is }, () => listed({ part: `mouth_${jaw}`, ...mesh, up })); if (gone || teeth.get(jaw)?.d !== d || !tables) continue; const light = handedLight(engine, tables, { shade: THROUGH }); teeth.set(jaw, { d, on: light, drawn: light.on(tables) }); last = ''; }
    },
    step({ rest: stand, taken, seats, lips, moved }) {
      // (a part let go of since is lit no more: its places are gone from the card)
      if (gone) return false; only((p) => !p.gone); const M = B().Matrix, V = B().Vector3, lit = scene.lights.filter((l) => l.isEnabled() && l.direction && l.intensity > 0).slice(0, 2).map((l) => ({ way: l.direction.scale(-1).normalize().asArray(), broad: lamps.broad })), key = JSON.stringify([lit, moved, taken, stand]), shows = () => { for (const drawn of parts.values()) drawn?.meshes().forEach((m) => { m.handed = { shown: drawn.shown, lamps: lit.map((l) => l.way) }; }); }; if (key === last) { shows(); return true; }
      const whole = M.FromArray(stand), posed = taken ? M.FromArray(taken) : M.Identity(), toward = (to) => lit.map(({ way, broad }) => ({ way: V.TransformNormal(V.FromArray(way), to).normalize().asArray(), broad })), back = M.Invert(posed).m, turn = [0, 1, 2].map((r) => [back[r], back[4 + r], back[8 + r]]);
      let done = on.step(toward(M.Invert(posed.multiply(whole))), turn, false, shade.told()); for (const [jaw, { on: light, drawn }] of teeth) { const mesh = seats[jaw]; if (!light || !mesh) continue; const to = M.Invert(mesh.getWorldMatrix()); done = light.step(toward(to), undefined, false, THROUGH.rows(...lips(), whole.multiply(to))) && done; mesh.handed = { shown: drawn.shown, lamps: lit.map((l) => l.way) }; }
      shows(); if (done) last = key; return done;
    },
    free() { gone = true; parts.forEach(letGo); on.free(); teeth.forEach((t) => { t.drawn?.free(); t.on?.free(); }); },
  };
}
