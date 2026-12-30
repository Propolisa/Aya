// The wearable mesh catalogue: each garment file Aya ships (public/wearables, CREDITS.md, made by
// scripts/import-wearable.mjs), its name and credit. Each is a built-in Wearable (wearable.js).
const MAKEHUMAN = (author) => `${author}, MakeHuman community assets, CC0 1.0`;
export const WEARABLE_MESHES = {
  fisherman_sweater: { name: 'Fisherman Sweater', file: 'FishermanSweater.glb', credit: MAKEHUMAN('Margaret Toigo') },
  under_body: { name: 'Under Body', file: 'UnderBody.glb', credit: MAKEHUMAN('MakeHuman team') },
};
export const wearableFileOf = (key) => (WEARABLE_MESHES[key] ? `wearables/${WEARABLE_MESHES[key].file}` : null);
