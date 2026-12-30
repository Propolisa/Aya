// GLR on the backend: src/mocap/gnm/glr.js's Glr (its crops, detection and tracking), its GPU crop done here on the CPU
// over RGBA pixels, its model the native runner.
import { Glr } from '../../src/mocap/gnm/glr.js';

// The ROI warped bilinearly into packed RGB, size x size, black outside the picture (cv2's pixel centres), area-averaged
// on strong downscales, as glr.js's crop shader does
export function crop({ rgba, displayWidth: width, displayHeight: height }, roi, size) {
  const out = new Uint8Array(size * size * 3), step = roi.size / size, taps = Math.max(1, Math.ceil(step / 2)), sum = [0, 0, 0];
  const texel = (x, y, c) => rgba[4 * (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) + c];
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    sum.fill(0);
    for (let ty = 0; ty < taps; ty++) for (let tx = 0; tx < taps; tx++) {
      const sx = roi.x + (px + (tx + 0.5) / taps - 0.5) * step + 0.5, sy = roi.y + (py + (ty + 0.5) / taps - 0.5) * step + 0.5;
      if (sx < 0 || sy < 0 || sx > width || sy > height) continue;
      const u = sx - 0.5, v = sy - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      for (let c = 0; c < 3; c++) {
        sum[c] += (texel(x0, y0, c) * (1 - fx) + texel(x0 + 1, y0, c) * fx) * (1 - fy) + (texel(x0, y0 + 1, c) * (1 - fx) + texel(x0 + 1, y0 + 1, c) * fx) * fy;
      }
    }
    for (let c = 0; c < 3; c++) out[3 * (py * size + px) + c] = Math.round(Math.min(255, sum[c] / (taps * taps)));
  }
  return out;
}

// Glr over a model ({ size, run(rgb) }) and pictures ({ rgba, displayWidth, displayHeight }); made without its GPU cropper
export const cpuGlr = (model) => Object.assign(Object.create(Glr.prototype), { model, cropper: { crop: (picture, roi) => crop(picture, roi, model.size) } });
