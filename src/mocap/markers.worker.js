// Marker sheets and corners (features.js) found in a worker, so the page never waits: each { bitmap, n, mask: the box to
// skip corners in, such as the person } answered { n, markers: each { id, corners in picture fractions }, features, took: ms }
import { detectMarkers } from './markers.js';
import { featuresOf } from './features.js';

let canvas = null;
onmessage = ({ data: { bitmap, n, mask } }) => {
  const started = performance.now(), { width, height } = bitmap;
  if (canvas?.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0); bitmap.close();
  const rgba = context.getImageData(0, 0, width, height).data, grey = new Uint8Array(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  const markers = detectMarkers(grey, width, height).map(({ id, corners }) => ({ id, corners: corners.map(([x, y]) => [x / width, y / height]) }));
  const features = featuresOf(grey, width, height, mask);
  postMessage({ n, markers, features, took: performance.now() - started });
};
