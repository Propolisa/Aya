// Ayascript: anything a person can do in Aya, as short command lines or JavaScript, checked before it runs and undone
// whole if it fails. docs/manual/ayascript.md.
export { compile } from './compile.js';
export { runAyascript } from './runtime.js';
export { defineShorthand, shorthands } from './shorthands.js';
export { builtins } from './builtins.js';
export { resolve } from './names.js';
