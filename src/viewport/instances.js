// A 3D Viewport instance as the capabilities drawn on it read it: Play's (playground/play-view.js), or that of a 3D
// Viewport showing a Clip (clips/clip-view.js). Each capability (capabilities.js) starts on an instance and reads only
// it, so every instance has all of them. An instance gives:
//   play: whether it is Play's; area(): the area it shows in; scene, canvas, host: its stage's scene, the canvas it
//   draws on and the element over it
//   world(): the World answered from its scene (motion/contracts.js)
//   followed(): the Character it draws and poses (playground/character.js), null when none
//   history(), tree(), layout(), source(): the chain of frames shown, the tree it is of, how its frames are packed, and
//   what drew them ({ names, parents, layout })
//   playing(), scrubbing(), time(), shownAt(h): whether its clock runs, whether it holds a frame of its history, the
//   time shown and the frame of chain h shown
//   frame(): its camera brought back to what it shows, where that is not the Character
//   pause(), scrubTo(t), retrace(): its clock stopped, its playhead moved to t, the frame shown run again
// and holds what its capabilities keep: tracks (the onion skins'), sheet (the sprite sheet's), curves (the motion curves').
import { shallowReactive } from 'vue';
import { ui } from '@/ui/registry.js';

const views = shallowReactive(new Set());
// the onion skins' track by default: the chain the instance shows
export const SHOWN = { id: 'shown', label: 'Branch Shown', tone: 0, shown: true };

// An instance made from what it gives, kept until it is disposed
export function defineView(spec) {
  const view = { tracks: [SHOWN], ...spec, ...projection(spec) };
  views.add(view);
  view.dispose = () => views.delete(view);
  return view;
}
// the instance shown in an area, and the one in the area under the pointer (Play's when that shows none)
export const viewIn = (area) => [...views].find((v) => v.area() === area) ?? null;
export const viewHere = () => viewIn(ui.area) ?? [...views].find((v) => v.play) ?? null;
export const eachView = () => [...views];
globalThis.aya = { ...globalThis.aya, views: eachView };

// Points between the world and the canvas: a world point on screen (px from the canvas's corner; null behind the
// camera unless `behind`), a client point in the canvas, and the picking ray through a canvas point
function projection({ scene, canvas }) {
  const B = () => window.BABYLON;
  return {
    toCanvas: (x, y) => { const r = canvas.getBoundingClientRect(); return [x - r.left, y - r.top]; },
    projector(behind = false) {
      const { width, height } = canvas.getBoundingClientRect(), port = scene.activeCamera.viewport.toGlobal(width, height), m = scene.getTransformMatrix();
      return (v) => { const q = v && B().Vector3.Project(B().Vector3.FromArray(v), B().Matrix.IdentityReadOnly, m, port); return q && (behind || q.z <= 1) ? [q.x, q.y] : null; };
    },
    rayAt: ([x, y]) => scene.createPickingRay(x, y, B().Matrix.Identity(), scene.activeCamera),
  };
}
