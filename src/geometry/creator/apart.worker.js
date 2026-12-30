// A character's model told apart by MediaPipe's multiclass segmenter (Google, Apache 2.0), on this device: see aya/apart.js.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { pictured, ROUND, sorted } from '../aya/apart.js';

const BASE = '/api/mocap';
let task = null;
async function segmenter() {
  const files = await FilesetResolver.forVisionTasks(`${BASE}/wasm`, true), factory = await import(/* @vite-ignore */ `${BASE}/wasm/vision_wasm_module_internal.js`).then((m) => m.default);
  // (on the processor: nine small pictures are a second's work, and the card is busy with the body)
  self.ModuleFactory = factory; return ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: `${BASE}/models/selfie_multiclass_256x256.tflite`, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false });
}
self.onmessage = async ({ data: { meshes, at } }) => {
  try {
    task ??= segmenter(); const seg = await task;
    const looks = ROUND.map((way) => { const { data, of, size } = pictured(meshes, at, way), r = seg.segment(new ImageData(data, size, size)), mask = r.categoryMask, kinds = mask.getAsUint8Array().slice(), { width, height } = mask; r.close?.(); return { of, kinds: width === size && height === size ? kinds : Uint8Array.from(of, (_, i) => kinds[Math.floor((Math.floor(i / size) * height) / size) * width + Math.floor(((i % size) * width) / size)]) }; });
    const kinds = sorted(meshes, looks); postMessage({ kinds }, kinds.map((k) => k.buffer));
  } catch (e) { task = null; postMessage({ error: e.message }); }
};
