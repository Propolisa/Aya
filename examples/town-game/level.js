// The game's level: ground and blocks as plain Babylon meshes, each tagged in its metadata (tags), the markup Aya's
// World reads from the live scene.
const BLOCKS = [
  { at: [3, 0, 4], size: [2, 0.5, 2] }, { at: [3, 0, 7], size: [2, 1, 2] }, { at: [-4, 0, 5], size: [3, 1.2, 1] },
  { at: [-6, 0, -3], size: [1, 2, 6] }, { at: [6, 0, -4], size: [4, 0.3, 4] },
];
export function buildLevel(scene) {
  const B = globalThis.BABYLON, stone = new B.StandardMaterial('stone', scene);
  stone.diffuseColor = new B.Color3(0.62, 0.6, 0.56);
  const ground = B.MeshBuilder.CreateGround('ground', { width: 60, height: 60 }, scene);
  const grass = new B.StandardMaterial('grass', scene); grass.diffuseColor = new B.Color3(0.35, 0.45, 0.3);
  ground.material = grass; ground.metadata = { tags: ['ground'] };
  for (const [i, { at, size: [w, h, d] }] of BLOCKS.entries()) {
    const m = B.MeshBuilder.CreateBox(`block ${i}`, { width: w, height: h, depth: d }, scene);
    m.position.set(at[0], h / 2, at[2]); m.material = stone; m.metadata = { tags: [] }; m.computeWorldMatrix(true);
  }
}
