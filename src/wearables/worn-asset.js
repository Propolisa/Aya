import { clothAsset } from '../geometry/cloth/asset.js';
import { solidDrawing } from '../geometry/cloth/solid.js';

// a worn mesh's cloth: all of it, its points held where its pins are 0, drawn as thick as its layers of its Fabric are
export function wornAsset(mesh) {
  const asset = clothAsset(mesh, mesh.pins, { whole: true });
  if (mesh.layers?.length) { const solid = solidDrawing(mesh, asset.drawing); Object.assign(asset.drawing, { vertices: Int32Array.from(solid.vertices), solid }); }
  return asset;
}
