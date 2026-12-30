// How a body is painted in the Body workspace, in its view and its pictures: clay skin, lips, eyes and plain clothes, by the shape each
// place is of. Lips and clothes are marked on the shapes so that where they end is as soft as the shapes meet, no softer.
import { shapesOf } from '../aya/settle.js';
import { DRESSED } from './regions.js';

const CLAY = [0.86, 0.76, 0.69], EYE = [0.94, 0.93, 0.9], LIPS = [0.8, 0.55, 0.5], IRIS = [0.32, 0.22, 0.15], SUIT = [0.2, 0.215, 0.25], LIP = /Lip/;
/** the colour of a place by the name of its shape */
export const colourOf = (name) => (/Cornea/.test(name) ? IRIS : /Eye$/.test(name) ? EYE : CLAY);
/** a scene whose shapes say how much of a lip (red) and of clothes (green) each is */
export const marked = (n) => ({ ...n, material: n.op.startsWith('sd') ? { r: +LIP.test(n.name ?? ''), g: +DRESSED.test(n.name ?? ''), b: 0, a: 1 } : n.material, children: (n.children ?? []).map(marked) });
export const namesOf = (scene) => new Map(shapesOf(scene).map((n) => [n.id, n.name ?? '']));
/** three colours a shape by its id, its own, a lip's there and clothes', with over(name), [r, g, b, how much of it] or null, laid on them */
export function paletteOf(names, over = () => null) {
  const out = new Float32Array(12 * (Math.max(...names.keys()) + 2)); for (let id = 0; id < out.length / 12; id++) { const n = names.get(id) ?? '', o = over(n); [colourOf(n), LIPS, SUIT].forEach((c, k) => out.set(o ? c.map((v, e) => v + (o[e] - v) * o[3]) : c, 12 * id + 4 * k)); } return out;
}
