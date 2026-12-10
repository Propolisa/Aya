// The follow camera as the Timeline keeps it with each frame: as numbers, and back (the Free view stays where it is put,
// but for frameAs).
import { free, glideFrom } from '@/playground/free-view.js';
import { viewport } from '../viewport/stage.js';

// (Play's camera, or another stage's `c`)
export const cameraNow = (c = viewport.camera) => [c.target.x, c.target.y, c.target.z, c.alpha, c.beta, c.radius, c.fov];
export function setCameraTo([x, y, z, alpha, beta, radius, fov]) {
  if (free.on) return;
  const c = viewport.camera;
  c.target.set(x, y, z); Object.assign(c, { alpha, beta, radius, fov });
}
// the camera brought to a kept one in either view, gliding there in the Free view (a Recording opened is seen as kept)
export function frameAs(camera) {
  if (free.on) glideFrom(viewport.camera);
  const [x, y, z, alpha, beta, radius, fov] = camera, c = viewport.camera;
  c.target.set(x, y, z); Object.assign(c, { alpha, beta, radius, fov });
}
