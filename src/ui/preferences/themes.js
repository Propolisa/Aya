// The interface's themes: each a family of colour tokens in src/themes (Blender's in style.css) with a dark and a light
// scheme, and the effects it turns on (style.css: glass, glow, motion; drift.js: drift). The page carries the pick as data-theme,
// data-scheme and data-effects on <html>.
import { pref } from '../../store/device.js';

export const THEMES = [
  { id: 'blender', label: 'Blender', describe: "Blender's own: flat greys, a blue selection, nothing moving but what you move", effects: [] },
  { id: 'xbokkes', label: 'XBokkes', describe: 'Console glass: frosted panels over a deep green glow, a vivid green lighting what you hover, pick and focus, menus that pop and buttons that give', effects: ['glass', 'glow', 'motion', 'drift'] },
  { id: 'paper', label: 'Paper', describe: 'Ink on warm paper, as a printed manual: a book face, hairlines, square corners and a red pencil for what is picked', effects: ['motion'] },
  { id: 'synth', label: 'Synth', describe: 'A neon night: violet glass over a sunset grid, magenta for what is picked and cyan for focus, both glowing', effects: ['glass', 'glow', 'motion'] },
];
export const themeOf = (id) => THEMES.find((t) => t.id === id) ?? THEMES[0];
// a page's data-theme, data-scheme and data-effects for a theme and scheme ('system' as the system is, dark or not)
export const themeData = (id, scheme, systemDark) => { const theme = themeOf(id); return { theme: theme.id, scheme: scheme === 'system' ? (systemDark ? 'dark' : 'light') : scheme, effects: theme.effects.join(' ') }; };
// a page apart from Aya's window (the manual, a camera page) themed as Aya is on this device, else as `fallback`,
// following it as it changes in any window
export function followTheme(fallback = 'blender') {
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    const kept = pref('aya:theme', fallback), old = ['dark', 'light'].includes(kept) && kept;
    Object.assign(document.documentElement.dataset, themeData(old ? 'blender' : kept, old || pref('aya:scheme', 'dark'), systemDark.matches));
  };
  apply();
  addEventListener('storage', (e) => { if (e.key === 'aya:theme' || e.key === 'aya:scheme') apply(); });
  systemDark.addEventListener('change', apply);
}
