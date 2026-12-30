// The elastic round tied hair: cords twisted in a ring about where a bun is tied (aya/sway.js bunOf), in the hair's own frame.
const CORDS = 3, TURNS = 26, BLACK = [0.02, 0.017, 0.016];
/** its mesh for hair `band` m from its middle there, by a record's `tieWide` and `tieThick` (mm) and `tieColour`; `stands` is its place in that frame */
export function bandOf(scene, { at, n, band }, { tieWide = 6, tieThick = 2.5, tieColour = null }) {
  const B = globalThis.BABYLON, V = B.Vector3, thick = 1e-3 * tieThick, wide = 1e-3 * tieWide, way = new V(...n);
  const cords = Array.from({ length: CORDS }, (_, k) => B.MeshBuilder.CreateTube('cord', { path: Array.from({ length: 241 }, (_, i) => { const a = (2 * Math.PI * i) / 240, w = TURNS * a + (2 * Math.PI * k) / CORDS, r = band + 0.5 * thick * (1 + 0.6 * Math.cos(w)); return new V(r * Math.cos(a), 0.3 * wide * Math.sin(w), r * Math.sin(a)); }), radius: 0.3 * thick, tessellation: 7 }, scene)), ring = B.Mesh.MergeMeshes(cords, true);
  const material = Object.assign(new B.PBRMaterial('hair tie', scene), { metallic: 0, roughness: 0.75, albedoColor: tieColour ? B.Color3.FromHexString(tieColour).toLinearSpace() : new B.Color3(...BLACK) });
  return Object.assign(ring, { name: 'hair tie', material, isPickable: false, alwaysSelectAsActiveMesh: true, stands: B.Matrix.Compose(V.One(), B.Quaternion.FromUnitVectorsToRef(V.Up(), way, new B.Quaternion()), new V(...at).add(way.scale(0.5 * wide))) });
}
