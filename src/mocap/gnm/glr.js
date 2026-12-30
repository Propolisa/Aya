// GLR's 729 landmarks on a square crop of a frame, cut on the GPU as gnm/prediction cuts it. Ported from
// local_GNM_facial_capture's web/tracker.js.
const EXPANSION = 0.2, LOST_SIGMA = 0.05, DETECT_STEPS = 3, CONVERGED_IOU = 0.95;

// (bilinear warp of the crop into packed uint8 RGB, black outside the frame, cv2's pixel centres; `taps` squared samples
// a pixel on a strong downscale)
const cropShader = (size) => /* wgsl */`
@group(0) @binding(0) var frame : texture_external;
@group(0) @binding(1) var linear : sampler;
@group(0) @binding(2) var<uniform> roi : vec4f;  // x, y, size, taps
@group(0) @binding(3) var<storage, read_write> out : array<u32>;

fn pixel(index : u32) -> vec3f {
  let size = vec2f(textureDimensions(frame));
  let p = vec2f(f32(index % ${size}u), f32(index / ${size}u));
  let step = roi.z / ${size}.0;
  let taps = u32(roi.w);
  var sum = vec3f(0.0);
  for (var i = 0u; i < taps * taps; i++) {
    let offset = (vec2f(f32(i % taps), f32(i / taps)) + 0.5) / f32(taps) - 0.5;
    let source = roi.xy + (p + offset) * step + 0.5;
    if (all(source >= vec2f(0.0)) && all(source <= size)) {
      sum += textureSampleBaseClampToEdge(frame, linear, source / size).rgb;
    }
  }
  return sum / f32(taps * taps);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id : vec3u) {
  if (id.x >= ${size * size * 3 / 4}u) { return; }
  var word = 0u;
  for (var b = 0u; b < 4u; b++) {
    let byte = 4u * id.x + b;
    let value = pixel(byte / 3u)[byte % 3u];
    word |= u32(round(clamp(value, 0.0, 1.0) * 255.0)) << (8u * b);
  }
  out[id.x] = word;
}`;

// a square crop of a VideoFrame as a GPU buffer of size x size packed RGB
export class Cropper {
  constructor(device, size) {
    Object.assign(this, { device, size, bytes: size * size * 3 });
    this.pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: cropShader(size) }) } });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.output = device.createBuffer({ size: this.bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  }

  crop(frame, roi) {
    const taps = Math.max(1, Math.ceil(roi.size / this.size / 2));
    this.device.queue.writeBuffer(this.uniform, 0, new Float32Array([roi.x, roi.y, roi.size, taps]));
    const bindings = this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: this.device.importExternalTexture({ source: frame }) }, { binding: 1, resource: this.sampler },
      { binding: 2, resource: { buffer: this.uniform } }, { binding: 3, resource: { buffer: this.output } },
    ] });
    const encoder = this.device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindings);
    pass.dispatchWorkgroups(Math.ceil(this.bytes / 4 / 64));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    return this.output;
  }
}

export const square = ({ x, y, w, h }, expansion = 0) => {
  const side = Math.max(w, h) * (1 + expansion);
  return { x: x + w / 2 - side / 2, y: y + h / 2 - side / 2, size: side };
};

export function bounds(points, mask) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mask.length; i++) if (mask[i]) {
    x0 = Math.min(x0, points[2 * i]); x1 = Math.max(x1, points[2 * i]);
    y0 = Math.min(y0, points[2 * i + 1]); y1 = Math.max(y1, points[2 * i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function iou(a, b) {
  const w = Math.min(a.x + a.size, b.x + b.size) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.size, b.y + b.size) - Math.max(a.y, b.y);
  const inter = Math.max(w, 0) * Math.max(h, 0);
  return inter / (a.size ** 2 + b.size ** 2 - inter);
}

// the next frame's crop round landmarks found
export const around = (result) => square(bounds(result.points, result.inside), EXPANSION);

// GLR (a loaded ViT) on crops of VideoFrames
export class Glr {
  constructor(device, model) {
    Object.assign(this, { model, cropper: new Cropper(device, model.size) });
  }

  // landmarks in frame pixels with sigmas as shares of the crop, which of them lie in the frame, and the crop
  async predict(frame, roi) {
    const size = this.model.size, { points, variances } = await this.model.run(this.cropper.crop(frame, roi));
    const s = roi.size / size, [w, h] = [frame.displayWidth, frame.displayHeight];
    const image = Float64Array.from(points, (p, i) => p * s + (i % 2 ? roi.y : roi.x));
    const sigmas = Float64Array.from(variances, (v) => Math.sqrt(Math.max(v, 0)) / size);
    const inside = Array.from(variances, (_, i) => {
      const x = image[2 * i], y = image[2 * i + 1];
      return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < w && y < h;
    });
    return { points: image, sigmas, inside, roi };
  }

  // the face's crop found from the whole frame, closing in on its landmarks
  async detect(frame) {
    const [w, h] = [frame.displayWidth, frame.displayHeight];
    let roi = square({ x: 0, y: 0, w, h });
    for (let step = 0; step < DETECT_STEPS; step++) {
      const next = around(await this.predict(frame, roi)), done = iou(roi, next) >= CONVERGED_IOU;
      roi = next;
      if (done) break;
    }
    return roi;
  }

  // the landmarks in a crop (found when not given), or null where no face is sure there
  async find(frame, roi) {
    const result = await this.predict(frame, roi ?? await this.detect(frame));
    const sigmas = result.sigmas.filter((_, i) => result.inside[i]).sort();
    return sigmas.length < result.inside.length / 2 || sigmas[sigmas.length >> 1] > LOST_SIGMA ? null : result;
  }
}
