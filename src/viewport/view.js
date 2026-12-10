// The 3D Viewport as the interface drives it: its stage's state (stage.js viewport), the scene playing, its camera views
// and the controls the stage binds by id.
import { reactive, watch } from 'vue';
import { prefs } from '@/ui/preferences/preferences.js';
import { babylonWorld } from '@/engines/babylon/index.js';
import { sceneLevel } from '@/scenes/level.js';
import { viewport } from './stage.js';

const $ = (id) => document.getElementById(id);
// the 3D Viewport's views: the stage's cameras, and Free (camera.js), the follow camera navigated as Blender's viewport
export const CAMERAS = [{ mode: 'follow', label: 'Follow' }, { mode: 'free', label: 'Free', describe: 'The camera stops following: middle mouse orbits, Shift pans, Ctrl or the wheel zooms, Numpad . frames the character' }, { mode: 'first', label: 'First Person' }, { mode: 'top', label: 'Top' }];
const MODES = ['follow', 'first', 'top'];

// What the interface shows of the stage: ready once its scene runs, playing or paused, and the camera view.
export const stageState = reactive({ ready: false, playing: true, camera: 'follow' });
export const scene = () => viewport.scene;
export const sceneReady = () => (stageState.ready ||= !!scene());
// the World (motion/contracts.js) the engine adapter answers from the scene as it is now
let world = null, of = null;
export const sceneWorld = () => (of === scene() ? world : (world = babylonWorld((of = scene()))));

const sync = () => { stageState.camera = $('viewName')?.textContent || 'follow'; };

let started = null;
// Resolves once the stage's scene runs; its camera view is watched from then on.
export const startView = () => (started ??= new Promise((done) => {
  const wait = setInterval(() => {
    if (!sceneReady()) return;
    clearInterval(wait);
    new MutationObserver(sync).observe($('viewName'), { childList: true, characterData: true, subtree: true });
    sync(); done();
  }, 200);
}));

// The scene the 3D Viewport plays in, changed in place: one of the scenes (park, studio, town), or a gym's `level`
// (gym: its id, kept in the URL); a reload opens the same one.
export function loadLevel(id, { level = null, gym = null } = {}) {
  if (level) viewport.level = sceneLevel(level);
  const kind = level?.world === 'town' ? 'town' : level ? 'level' : id;
  // (before the 3D Viewport runs, it opens on the scene the address names)
  if (viewport.loadLevel) viewport.loadLevel(kind); else replaceQuery((q) => { q.set('world', kind); q.delete('gym'); });
  if (gym) replaceQuery((q) => q.set('gym', gym));
}
const replaceQuery = (change) => { const u = new URL(location.href); change(u.searchParams); history.replaceState(history.state, '', u); };
addEventListener('aya-scene', () => replaceQuery((q) => q.delete('gym')));
// the scene playing, as a Recording keeps it: its id, or gym:<id> for a gym's level
export const levelId = () => {
  const kind = viewport.world?.kind ?? 'park', gym = new URLSearchParams(location.search).get('gym');
  return kind === 'level' && gym ? `gym:${gym}` : kind;
};

export const checked = (id) => !!$(id)?.checked;
export function setChecked(id, on) {
  const el = $(id);
  if (!el || el.checked === on) return;
  el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true }));
}
export const valueOf = (id) => $(id)?.value;
export function choose(id, value) {
  const el = $(id);
  if (!el || el.value === value) return;
  el.value = value; el.dispatchEvent(new Event('change', { bubbles: true }));
}

// The camera views cycle on the stage (V, or the touch View button), so one is reached by cycling to it.
export function setCamera(mode) {
  for (let i = 0; i < MODES.length && stageState.camera !== mode; i++) { $('tView').dispatchEvent(new PointerEvent('pointerdown')); sync(); }
}

// the Shadows preference, read as the world is made and swapped into the one shown
viewport.shadows = prefs.shadows;
watch(() => prefs.shadows, (quality) => { viewport.shadows = quality; viewport.world?.setShadows?.(quality); });
