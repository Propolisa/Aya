// A scene's look as plain data: how the 3D Viewport draws it, and what an exported level carries beside its glTF
// (exports/scenes/<level>.look.json) for each engine to draw it alike. Colours are sRGB and shaded as Babylon's
// StandardMaterial shades them: lit in sRGB, no tone mapping. The sun's direction is in the engine's axes.
//   background, fog: { density (exp2), colour }, ambient: a light from the sky above (none from below), sun: { direction,
//   intensity, colour }, shadows: its quality (SHADOW_QUALITIES) or null, exposure, floor: the height boxes stand from
//   on a see-through ground (else from a metre under the ground at their lowest corner, out of sight), underwater:
//   { density (exp2), colour, motes } the fog and sky a camera under a water surface sees, and how many motes drift by it
//   materials by name: { colour, specular, alpha, grid (1 m and 5 cm lines in world space), emissive, unlit, wireframe,
//   twoSided, vertexColours }; a mesh whose material the look has no entry for is not drawn
import { LOOKS } from './index.js';

// the shadow qualities, cheapest first: none, or cascaded shadow maps over what the camera sees (cascades, each map's size
// in px, how far in m, soft edges or hard), sharp near the camera and blended out into the fog
export const SHADOW_QUALITIES = {
  off: null,
  low: { cascades: 2, size: 1024, far: 40, soft: false },
  medium: { cascades: 3, size: 1024, far: 70, soft: true },
  high: { cascades: 4, size: 2048, far: 90, soft: true },
};

const SKY = [0.62, 0.74, 0.86];
const gridded = (colour) => ({ colour, specular: 0.05, grid: true });
const DRAWN = {
  outdoors: {
    background: SKY, fog: { density: 0.012, colour: SKY }, underwater: { density: 0.06, colour: [0.07, 0.33, 0.4], motes: 700 }, ambient: 1.55, sun: { direction: [-0.4, -1, 0.35], intensity: 0.9, colour: [1, 1, 1] }, shadows: true, exposure: 1,
    materials: (scene, lit) => ({
      // (a coloured ground takes its colours from its vertices, lit to exactly full in the sun, so its shade shows)
      ground: scene.color ? { ...gridded([1, 1, 1].map((c) => c / lit)), vertexColours: true } : gridded([0.36, 0.55, 0.3]),
      ...Object.fromEntries(Object.entries(LOOKS).map(([name, colour]) => [name, gridded(colour)])),
      water: { colour: [0.2, 0.42, 0.55], specular: [0.5, 0.55, 0.6], alpha: 0.72, twoSided: true },
      leaves: { colour: [0.22, 0.42, 0.2], specular: 0.03 },
      crate: { colour: [0.62, 0.45, 0.25], specular: 0.05 },
      touch: { emissive: [1, 0.75, 0.2], unlit: true },
      steel: { colour: [0.32, 0.36, 0.4] },
    }),
  },
  studio: {
    background: [0.157, 0.157, 0.157], fog: null, ambient: 1.9, sun: null, shadows: false, exposure: 1, floor: 0,
    materials: () => ({ ground: { emissive: [0.26, 0.26, 0.26], unlit: true, wireframe: true }, ...Object.fromEntries(Object.keys(LOOKS).map((name) => [name, { colour: [0.35, 0.33, 0.3], specular: 0 }])) }),
  },
};

// a colour channel from sRGB to linear (as glTF keeps colours) and back
export const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), toSRGB = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// a scene's look (scenes/index.js), its shadows in `quality` and its materials resolved
export function lookOf(scene, quality = 'medium') {
  const { materials, shadows, ...look } = DRAWN[scene.look] ?? DRAWN.outdoors;
  return { ...look, shadows: shadows ? SHADOW_QUALITIES[quality in SHADOW_QUALITIES ? quality : 'medium'] : null, materials: materials(scene, look.ambient + (look.sun?.intensity ?? 0)) };
}
