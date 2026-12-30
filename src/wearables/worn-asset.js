import { clothAsset } from '../geometry/cloth/asset.js';
import { solidDrawing } from '../geometry/cloth/solid.js';

// a worn mesh's cloth: all of it, its points held where its pins are 0, drawn as thick as its layers of its Fabric are
export function wornAsset(mesh, sleeves = null) {
  const asset = clothAsset(mesh, mesh.pins, { whole: true });
  // (its body, all that rides on no arm: the arms in its own sleeves let it by, or its hem stayed up on them)
  if (sleeves) { const arms = new Set(sleeves.arms); asset.letBy = Uint8Array.from({ length: asset.count }, (_, i) => +([0, 1, 2, 3].reduce((s, k) => s + (arms.has(asset.joints[4 * i + k]) ? asset.weights[4 * i + k] : 0), 0) < 0.5)); }
  if (mesh.layers?.length) { const solid = solidDrawing(mesh, asset.drawing); Object.assign(asset.drawing, { vertices: Int32Array.from(solid.vertices), solid }); }
  return asset;
}
