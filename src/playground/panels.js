// The 3D Viewport's sidebar panels and the controls the stage binds by id; labels, categories (the sidebar's tabs) and
// grouping are free.
import { SCENES } from '@/scenes/index.js';
import SceneModels from './SceneModels.vue';
export const WORLDS = SCENES.map((s) => [s.id, s.name]);

export const PANELS = [
  { title: 'Control', category: 'Play', rows: [
    { check: 'drive', label: 'Player control', on: true, title: 'Off: the Character stands where it is and the stick moves nothing' },
    { range: 'speed', label: 'Walk speed', min: 0.3, max: 6, step: 0.1, value: 1.2, out: '1.2 m/s' },
  ] },
  { title: 'Scene', category: 'Scene', order: -1, rows: [
    { select: 'world', label: 'World', options: WORLDS, command: 'scene.world_set' },
    { check: 'keepPlace', label: 'Keep place', title: "A new world keeps the character where it stands when the world reaches there. Off: it starts at the world's start" },
    { el: SceneModels },
  ] },
];

// The stage's controls that the viewport's commands, menus and keys drive instead of a panel: in the scene's hidden holder.
export const HELD = [
  { buttons: [['full', 'Fullscreen']] },
  { el: 'span', id: 'viewName' },
];
