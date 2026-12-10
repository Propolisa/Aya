// Start on a pad leaves play for the app, as a game's pause menu does: play waits and the menu offers what the features
// added (addToMenu), each with its own button; B or Start again goes back to play.
import { reactive } from 'vue';
import { holdFor, releaseFrom } from '@/timeline/live.js';
import { layered } from './prompts.js';
import { padListeners } from './devices.js';
import { asking } from './join.js';

export const appMenu = reactive({ open: false });
// entries: [{ id, label, hint (text, or a function giving it), pad, key, when(), run() }]
const entries = reactive([]);
export const addToMenu = (entry) => { entries.push(entry); };

export function openAppMenu() { appMenu.open = true; holdFor(appMenu); }
export function closeAppMenu() { appMenu.open = false; releaseFrom(appMenu); }
// (an entry runs before the menu lets play go, so a menu it opens holds play on)
const chosen = (e) => () => { e.run(); closeAppMenu(); };
export const appMenuActions = () => [
  ...entries.filter((e) => !e.when || e.when()).map((e) => ({ ...e, hint: typeof e.hint === 'function' ? e.hint() : e.hint, run: chosen(e) })),
  { id: 'resume', label: 'Resume', hint: 'Back to play', key: 'ESC', pad: 'buttonEast', back: true, run: closeAppMenu },
  { id: 'resume-start', pad: 'start', hidden: true, back: true, run: closeAppMenu },
];

// (a pad no player holds asks what it is for first: join.js)
// (read as pressed: the press that closes a menu opens none)
if (globalThis.document) padListeners.add((button, down) => { if (down && button === 'start' && !layered()) queueMicrotask(() => !asking.pad && !layered() && openAppMenu()); });
