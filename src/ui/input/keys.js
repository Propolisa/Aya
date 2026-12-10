// Keys as Blender names them. An event is { type, value, shift, ctrl, alt, repeat }: type 'A', 'F3', 'SPACE', 'LEFTMOUSE',
// 'WHEELUPMOUSE'; value 'PRESS', 'RELEASE', 'CLICK', 'DOUBLE_CLICK' or 'CLICK_DRAG'. A binding's keys are text such as
// 'ctrl Z', 'shift LEFTMOUSE click', 'any ESC' (any modifiers), 'SPACE any' (any value), 'LEFT_ARROW repeat'.
// Ctrl is Cmd on a Mac.
export const MODIFIERS = ['shift', 'ctrl', 'alt'];
export const BUTTONS = ['LEFTMOUSE', 'MIDDLEMOUSE', 'RIGHTMOUSE', 'BUTTON4MOUSE', 'BUTTON5MOUSE'];
const VALUES = { press: 'PRESS', release: 'RELEASE', click: 'CLICK', double: 'DOUBLE_CLICK', drag: 'CLICK_DRAG' };
const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
const ALIASES = { ENTER: 'RET', RETURN: 'RET', ESCAPE: 'ESC', DELETE: 'DEL', BACKSPACE: 'BACK_SPACE', PAGEUP: 'PAGE_UP', PAGEDOWN: 'PAGE_DOWN',
  ',': 'COMMA', '.': 'PERIOD', '-': 'MINUS', '=': 'EQUAL', '/': 'SLASH', CMD: 'CTRL', COMMAND: 'CTRL', CONTROL: 'CTRL', OPTION: 'ALT' };

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const keyName = (token) => {
  const t = ALIASES[token.toUpperCase()] ?? token.toUpperCase();
  return /^\d$/.test(t) ? DIGITS[t] : t;
};

// 'shift ctrl Z' as { type: 'Z', value: 'PRESS', shift: true, ctrl: true, alt: false, any: false, repeat: false }
export function parseKeys(keys) {
  const tokens = keys.trim().split(/\s+/), binding = { type: '', value: 'PRESS', shift: false, ctrl: false, alt: false, any: false, repeat: false };
  for (const token of tokens) {
    const lower = token.toLowerCase(), name = keyName(token).toLowerCase();
    if (MODIFIERS.includes(name) && !binding.type) binding[name] = true;
    else if (lower === 'any') binding.type ? (binding.value = 'ANY') : (binding.any = true);
    else if (lower === 'repeat') binding.repeat = true;
    else if (VALUES[lower] && binding.type) binding.value = VALUES[lower];
    else binding.type = keyName(token);
  }
  return binding;
}

const WORDS = Object.fromEntries(Object.entries(VALUES).map(([word, value]) => [value, word]));
// a binding as text again: parseKeys(keysOf(b)) is b
export const keysOf = (b) => [b.any && 'any', ...MODIFIERS.filter((m) => b[m]), b.type, b.value === 'ANY' ? 'any' : WORDS[b.value], b.repeat && 'repeat']
  .filter((w) => w && w !== 'press').join(' ');

export const matches = (binding, event) => binding.type === event.type
  && (binding.value === 'ANY' || binding.value === event.value)
  && (!event.repeat || binding.repeat)
  && (binding.any || MODIFIERS.every((m) => binding[m] === !!event[m]));

const CODES = {
  Space: 'SPACE', Enter: 'RET', NumpadEnter: 'NUMPAD_ENTER', Escape: 'ESC', Tab: 'TAB', Backspace: 'BACK_SPACE', Delete: 'DEL', Insert: 'INSERT',
  Home: 'HOME', End: 'END', PageUp: 'PAGE_UP', PageDown: 'PAGE_DOWN', ArrowLeft: 'LEFT_ARROW', ArrowRight: 'RIGHT_ARROW', ArrowUp: 'UP_ARROW', ArrowDown: 'DOWN_ARROW',
  Comma: 'COMMA', Period: 'PERIOD', Minus: 'MINUS', Equal: 'EQUAL', Slash: 'SLASH', Backslash: 'BACK_SLASH', Semicolon: 'SEMI_COLON', Quote: 'QUOTE',
  Backquote: 'ACCENT_GRAVE', BracketLeft: 'LEFT_BRACKET', BracketRight: 'RIGHT_BRACKET', NumpadDecimal: 'NUMPAD_PERIOD', NumpadAdd: 'NUMPAD_PLUS',
  NumpadSubtract: 'NUMPAD_MINUS', NumpadMultiply: 'NUMPAD_ASTERIX', NumpadDivide: 'NUMPAD_SLASH', ShiftLeft: 'LEFT_SHIFT', ShiftRight: 'RIGHT_SHIFT',
  ControlLeft: 'LEFT_CTRL', ControlRight: 'RIGHT_CTRL', AltLeft: 'LEFT_ALT', AltRight: 'RIGHT_ALT', MetaLeft: 'OSKEY', MetaRight: 'OSKEY',
};

// A keyboard event's key: letters as the layout types them (Ctrl Z is Z on any layout), the rest by their place.
export function keyType({ key = '', code = '' }) {
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  return CODES[code] ?? code.match(/^Key([A-Z])$/)?.[1] ?? (/^Digit\d$/.test(code) ? DIGITS[code.at(-1)] : null)
    ?? (/^Numpad\d$/.test(code) ? `NUMPAD_${code.at(-1)}` : code.toUpperCase());
}

export const isModifierKey = (type) => /_(SHIFT|CTRL|ALT)$|^OSKEY$/.test(type);

const LABELS = {
  SPACE: 'Space', RET: 'Return', NUMPAD_ENTER: 'Numpad Enter', ESC: 'Esc', TAB: 'Tab', BACK_SPACE: 'Backspace', DEL: 'Delete', HOME: 'Home', END: 'End',
  PAGE_UP: 'Page Up', PAGE_DOWN: 'Page Down', LEFT_ARROW: 'Left', RIGHT_ARROW: 'Right', UP_ARROW: 'Up', DOWN_ARROW: 'Down', COMMA: ',', PERIOD: '.',
  MINUS: '-', EQUAL: '=', SLASH: '/', BACK_SLASH: '\\', SEMI_COLON: ';', QUOTE: "'", ACCENT_GRAVE: '`', LEFT_BRACKET: '[', RIGHT_BRACKET: ']',
  NUMPAD_PERIOD: 'Numpad .', NUMPAD_PLUS: 'Numpad +', NUMPAD_MINUS: 'Numpad -', NUMPAD_ASTERIX: 'Numpad *', NUMPAD_SLASH: 'Numpad /',
  LEFTMOUSE: 'LMB', MIDDLEMOUSE: 'MMB', RIGHTMOUSE: 'RMB', BUTTON4MOUSE: 'Mouse 4', BUTTON5MOUSE: 'Mouse 5', WHEELUPMOUSE: 'Wheel Up',
  WHEELDOWNMOUSE: 'Wheel Down', TRACKPADPAN: 'Trackpad', TRACKPADZOOM: 'Pinch',
};
const VALUE_LABELS = { CLICK_DRAG: 'Drag', DOUBLE_CLICK: 'Double Click', RELEASE: 'Release' };

export const typeLabel = (type) => LABELS[type] ?? (DIGITS.includes(type) ? String(DIGITS.indexOf(type)) : type.startsWith('NUMPAD_') ? `Numpad ${type.slice(7)}` : type);

// A binding as Blender's menus show it: 'Shift Ctrl Z', 'Ctrl ,', 'LMB Drag'
export const keyText = (binding) => [
  binding.shift && 'Shift', binding.ctrl && (isMac ? 'Cmd' : 'Ctrl'), binding.alt && (isMac ? 'Option' : 'Alt'),
  typeLabel(binding.type), VALUE_LABELS[binding.value],
].filter(Boolean).join(' ');

export const isMouse = (type) => /MOUSE$|^TRACKPAD/.test(type);
