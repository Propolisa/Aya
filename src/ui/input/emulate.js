// Blender's Input preferences for a laptop: Emulate 3 Button Mouse (Alt and the left button as the middle one, the Alt
// taken by it) and Emulate Numpad (the top row's digits, minus and equals as the numpad's keys).
import { prefs } from '@/ui/preferences/preferences.js';
import { BUTTONS } from './keys.js';

const NUMPAD = { ZERO: 'NUMPAD_0', ONE: 'NUMPAD_1', TWO: 'NUMPAD_2', THREE: 'NUMPAD_3', FOUR: 'NUMPAD_4', FIVE: 'NUMPAD_5', SIX: 'NUMPAD_6',
  SEVEN: 'NUMPAD_7', EIGHT: 'NUMPAD_8', NINE: 'NUMPAD_9', MINUS: 'NUMPAD_MINUS', EQUAL: 'NUMPAD_PLUS' };
export const emulatedKey = (type) => (prefs.emulateNumpad && NUMPAD[type]) || type;

// a press's button: the left one with Alt is the middle one; its release stays the middle one whatever Alt does then
const middle = (e) => prefs.emulate3Button && e.button === 0 && e.altKey;
export const buttonOf = (e, held) => (e.type === 'pointerdown' ? (middle(e) ? 'MIDDLEMOUSE' : BUTTONS[e.button])
  : e.button === 0 && held.get('MIDDLEMOUSE')?.native?.button === 0 ? 'MIDDLEMOUSE' : BUTTONS[e.button]);
// (an emulated middle button's events hold no Alt)
export const emulatedMiddle = (e, type) => type === 'MIDDLEMOUSE' && e.button === 0;
