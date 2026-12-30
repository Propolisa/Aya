// What a capture takes in, painted before it runs: a weight per bone (a wrist's carries its fingers) and per region of
// the face (clips/face-regions.js), kept on the Mocap layer as `weights` (1 where none is set). The live Character shows
// it as it plays; a recording keeps every channel as captured, the weights as its Clip's influence.
import { pointWeight, shapeWeight, weighsFace } from '@/clips/face-regions.js';

// a solved face ({ offsets, shapes }) with the mask's weights laid on it, in place
export function maskFace(face, weights) {
  if (!face || !weighsFace(weights)) return face;
  for (let i = 0; i < face.offsets.length / 3; i++) { const w = pointWeight(weights, i); for (let k = 0; k < 3; k++) face.offsets[3 * i + k] *= w; }
  for (const n in face.shapes) face.shapes[n] *= shapeWeight(weights, n);
  return face;
}
