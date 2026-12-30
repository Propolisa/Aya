// A model built as its Body is, off the page's thread: see model-build.js
import { builtBy } from './model-build.js';
self.onmessage = ({ data: { id, settings, from, neck, meshes } }) => {
  try { const built = builtBy(settings, from, meshes, neck); self.postMessage({ id, built }, built.flatMap((b) => [b.positions.buffer, b.normals.buffer])); } catch (e) { self.postMessage({ id, error: e.message }); }
};
