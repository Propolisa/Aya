// A still of the view as a camera would take it: many frames from round a lens's opening, all looking at the same place, added up as light.
// What lies nearer or further than that place blurs as it would, and every edge and shadow comes out smooth.
import { viewport } from '@/viewport/stage.js';
import { lamps } from './light-room.js';

const B = () => globalThis.BABYLON, GOLDEN = Math.PI * (3 - Math.sqrt(5)), linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), shown = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), rest = () => new Promise((r) => requestAnimationFrame(r));
/** the view as a picture `width` across: `frames` of them added, `open` the lens's opening in millimetres; `told(share)` as it goes. Answers { width, height, data }, eight bits a channel, top row first */
export async function stillOf({ frames = 48, open = 3, width = 1600, told = () => {} } = {}) {
  const { scene, camera } = viewport, engine = scene.getEngine(), C = B().Constants, height = Math.round((width * engine.getRenderHeight()) / engine.getRenderWidth()), size = 3 * width * height, sum = new Float32Array(size), { alpha, beta, radius } = camera;
  const target = Object.assign(new (B().RenderTargetTexture)('still', { width, height }, scene, false, true, C.TEXTURETYPE_HALF_FLOAT), { activeCamera: camera, renderList: null, clearColor: scene.clearColor.clone(), refreshRate: 0 }); target.samples = 4;
  const at = camera.target.clone(), pixel = (2 * radius * Math.tan(camera.fov / 2)) / height; lamps.fine = Math.max(0.3, 1 / Math.sqrt(frames));
  try {
    while (!target.isReadyForRendering()) await rest();
    for (let k = 0; k < frames; k++) {
      const r = (0.0005 * open * Math.sqrt((k + 0.5) / frames)) / radius, a = k * GOLDEN; Object.assign(camera, { alpha: alpha + (r * Math.cos(a)) / Math.max(0.1, Math.sin(beta)), beta: beta + r * Math.sin(a) }); camera.getViewMatrix(true);
      // (and a part of a pixel aside, another each time, so what is in focus is told finer than one frame can)
      const m = camera.getViewMatrix().m, [u, v] = [((k * 0.7548777) % 1) - 0.5, ((k * 0.5698403) % 1) - 0.5].map((x) => x * pixel); camera.target.set(at.x + u * m[0] + v * m[1], at.y + u * m[4] + v * m[5], at.z + u * m[8] + v * m[9]); camera.getViewMatrix(true); target.render(); Object.assign(camera, { alpha, beta }); camera.target.copyFrom(at); camera.getViewMatrix(true);
      const px = await target.readPixels(), of = px instanceof Float32Array ? 1 : px instanceof Uint8Array ? 255 : 0; for (let i = 0, j = 0; i < size; j += 4) for (let e = 0; e < 3; e++) sum[i++] += linear(Math.min(1, Math.max(0, of ? px[j + e] / of : B().FromHalfFloat(px[j + e])))); told((k + 1) / frames); await rest();
    }
  } finally { lamps.fine = 1; Object.assign(camera, { alpha, beta }); camera.target.copyFrom(at); target.dispose(); }
  const data = new Uint8ClampedArray(4 * width * height); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = 3 * ((height - 1 - y) * width + x), o = 4 * (y * width + x); for (let e = 0; e < 3; e++) data[o + e] = shown(sum[i + e] / frames); data[o + 3] = 255; } return { width, height, data };
}
/** such a picture as a PNG */
export async function pictureOf({ width, height, data }) { const c = new OffscreenCanvas(width, height); c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0); return c.convertToBlob({ type: 'image/png' }); }
