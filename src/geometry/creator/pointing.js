// The body under the pointer in the Body workspace's view: its part lit as it is pointed at, chosen by a click.
import { compile, distanceOf } from '@propolisa/sdf';
import { run } from '@/aya.js';
import { viewHere } from '@/viewport/instances.js';
import { shapesOf } from '../aya/index.js';
import { creating, creator } from './creator.js';
import { regionOf } from './regions.js';

const FAR = 12, NEAR = 0.002;
let asked = null, at = null, shapes = null, field = null;
/** the scene the view shows, given each frame it is drawn (character.js) */
export function seen(scene) { if (scene !== at) { at = scene; field = shapes = null; } }
export const shownScene = () => at;
function partAt(x, y) {
  const view = viewHere(), r = at && view?.rayAt?.(view.toCanvas(x, y)); if (!r) return null; field ??= distanceOf(compile(at)); const [o, d] = [r.origin, r.direction].map((v) => v.asArray?.() ?? v); let t = 0, p = o;
  for (let i = 0; i < 90 && t < FAR; i++) { p = o.map((v, e) => v + t * d[e]); const s = field(...p); if (s < NEAR) { shapes ??= shapesOf(at).filter((n) => !/Opening|Socket|Cavity|Nostril|Bowl/.test(n.name)).map((n) => ({ name: n.name, f: distanceOf(compile(n)) })); let best = null, least = Infinity; for (const n of shapes) { const v = n.f(...p); if (v < least) { least = v; best = n.name; } } return best && regionOf(best); } t += Math.max(s, NEAR); }
  return null;
}
const inView = (e) => creating() && e.target?.closest?.('canvas');
let pressed = null;
addEventListener('pointermove', (e) => { if (!inView(e)) { creator.pointed = null; return; } asked ??= requestAnimationFrame(() => { asked = null; creator.pointed = e.buttons ? creator.pointed : partAt(e.clientX, e.clientY); }); });
addEventListener('pointerdown', (e) => { pressed = inView(e) && !e.button ? [e.clientX, e.clientY] : null; }, true);
addEventListener('pointerup', (e) => { if (!pressed || Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 4) return; const region = partAt(e.clientX, e.clientY); if (region) run('body.region_set', { region }).catch(() => {}); }, true);
