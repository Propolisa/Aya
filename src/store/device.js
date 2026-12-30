// This device's preferences: every localStorage value Aya keeps goes through here under a key listed below, so Help >
// Reset to Factory Defaults clears them all. Project data, its stores and recovery snapshots are in IndexedDB and stay.
export const PREFERENCES = [
  { key: 'aya:layout:v1', label: 'Workspaces, areas and their editors' },
  { key: 'aya:panels:v1', label: 'Panels opened, closed and reordered' },
  { key: 'aya:cards:v1', label: 'Floating cards over the 3D Viewport: where each was moved, and which are docked' },
  { key: 'aya:theme', label: 'Theme' },
  { key: 'aya:motion-quality', label: 'Motion Quality: the quality captured Clips play at' },
  { key: 'aya:scheme', label: 'Theme scheme: dark, light or as the system is' },
  { key: 'aya:background', label: 'Theme background: animated or still' },
  { key: 'aya:ui-scale', label: 'Resolution Scale' },
  { key: 'aya:density', label: 'Density' },
  { key: 'aya:zoom', label: 'Zoom Sensitivity' },
  { key: 'aya:navigation', label: 'Navigation: keymap preset, emulations, Auto Perspective' },
  { key: 'aya:shadows', label: 'Shadows' },
  { key: 'aya:motion-quality', label: 'Motion Quality' },
  { key: 'aya:backend', label: 'Backend: WebGL 2 or WebGPU' },
  { key: 'aya:semantic', label: 'Semantic search' },
  { key: 'aya:saving', label: 'Save & Load settings' },
  { key: 'aya:keymap', label: 'Keymap changes' },
  { key: 'aya:players', label: 'Players, their devices and input bindings' },
  { key: 'aya:sounds', label: 'Interface sounds' },
  { key: 'aya:sound-volume', label: 'Interface sound volume' },
  { key: 'aya:player-models', label: 'The order of the models new players are drawn as' },
  { key: 'aya:view:', label: 'Free view or camera, per workspace' },
  { key: 'aya:camera:', label: 'Camera distance' },
  { key: 'aya:runtime:', label: 'Character played' },
  { key: 'aya:view-model:', label: 'View model' },
  { key: 'aya:view3d:overlays', label: 'Viewport overlays' },
  { key: 'aya:tool-settings', label: 'Tool settings: Proportional and Temporal Editing' },
  { key: 'aya:clip-view:', label: "Each Clip's view: its camera and Background Images, per project" },
  { key: 'aya:timeline:checks', label: 'Timeline checks' },
  { key: 'aya:ayascript:history', label: 'Lines run in the Console' },
  { key: 'aya:timeline:history', label: 'Timeline history length' },
  { key: 'aya:timeline:forks', label: 'Timeline settings changes: fork or recompute' },
  { key: 'aya:graph', label: 'Timeline graph layout' },
  { key: 'aya:playtest', label: 'Playtest reports: speech or typing, speech model, seconds' },
  { key: 'aya:mocap-cameras', label: 'Mocap cameras used together and their calibration' },
  { key: 'aya:mocap-phones', label: 'Phones and other devices used as mocap cameras, known again when they come back' },
  { key: 'aya:camera-name', label: "This device's name in Aya when it sends a camera" },
  { key: 'aya:camera-device', label: "This device's own key, by which a computer it sent a camera to knows it again" },
  { key: 'aya:mocap-wizard', label: 'Mocap cameras set up step by step or all at once' },
  { key: 'aya:mocap-room-guide', label: 'Mocap prompts shown on every camera device' },
  { key: 'aya:mocap-room', label: 'Mocap shows the Room view in place of the camera' },
  { key: 'aya:recent', label: 'Recent search items' },
  { key: 'aya.training.skip.', label: 'Dismissed training notices' },
  { key: 'aya:motions.', label: 'Motions browser view' },
  { key: 'aya:phone:', label: 'Use on Phone prompt' },
  { key: 'aya:dont-ask:', label: 'Questions no longer asked' },
];
export const UNTOUCHED = ['Your projects (File > Open), in this browser and in picked folders', 'Recovery Snapshots (File > Recover)'];

const listed = (key) => PREFERENCES.some((p) => key === p.key || (/[:.]$/.test(p.key) && key.startsWith(p.key)));
const known = (key) => { if (!listed(key)) throw new Error(`${key} is not listed in store/device.js PREFERENCES`); };
let resetting = false;

export const pref = (key, fallback = null) => { known(key); try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
export const prefJson = (key, fallback = {}) => { const text = pref(key); try { return JSON.parse(text) ?? fallback; } catch { return fallback; } };
export const setPref = (key, value) => {
  known(key);
  if (resetting) return;
  try { localStorage.setItem(key, typeof value === 'object' ? JSON.stringify(value) : String(value)); } catch { /* storage off: lasts the session */ }
};

// clears Aya's preferences, not other sites' on the same origin; nothing writes them back before the page reloads
export const resetPreferences = () => {
  resetting = true;
  try { for (const store of [localStorage, sessionStorage]) for (const key of Array.from({ length: store.length }, (_, i) => store.key(i))) if (key.startsWith('aya')) store.removeItem(key); } catch { /* storage off: nothing kept */ }
};
