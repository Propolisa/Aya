// A script's source into its exports, as a game's runtime takes it: no parser, so a syntax error's line is found by
// trying the source's prefixes (compile.js finds it with one, in the app). The source is a module body: `export` before
// a function, const or class (or an `export { a, b }` list) names what it exports.
import { requiring } from './script.js';

export class ScriptError extends Error {
  constructor(message, line = null) { super(message); this.line = line; }
}

const DECLARED = /^(\s*)export\s+((?:async\s+)?function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
const LISTED = /^(\s*)export\s*\{([^}]*)\}\s*;?/gm;
const urlOf = (name) => `aya-script/${name}.js`;
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// the lines a Function body is moved down by (its header), measured once
const HEADER = (() => { try { new Function('throw new Error()\n//# sourceURL=aya-probe')(); } catch (e) { return +(e.stack.match(/aya-probe:(\d+)/)?.[1] ?? 3) - 1; } })();

// the source line an error was thrown at, from its stack
export function lineOf(error, name) {
  const at = String(error?.stack ?? '').match(new RegExp(`${escaped(urlOf(name))}:(\\d+)`));
  return at ? +at[1] - HEADER : null;
}

// the first prefix of the body that fails as the whole does
export function prefixLine(body, message) {
  const lines = body.split('\n');
  for (let k = 1; k <= lines.length; k++) {
    try { new Function(lines.slice(0, k).join('\n')); } catch (e) { if (e.message === message) return k; }
  }
  return null;
}

// the line a name is exported on, for errors about it
export const exportLine = (source, name) => {
  const k = source.split('\n').findIndex((l) => new RegExp(`^\\s*export\\b.*\\b${escaped(name)}\\b`).test(l));
  return k < 0 ? null : k + 1;
};

/** @returns {Record<string, unknown>} */
// (`require(specifier)`: what an import names, its exports; the imports read it on their own lines. `syntaxError(body,
// error)`: the ScriptError a syntax error is reported as)
export function compile(source, name = 'script', require = () => ({}), syntaxError = (body, e) => new ScriptError(e.message, prefixLine(body, e.message))) {
  const names = [];
  const body = requiring(source)
    .replace(DECLARED, (_, space, keyword, id) => { names.push(id); return `${space}${keyword} ${id}`; })
    .replace(LISTED, (_, space, list) => { names.push(...list.split(',').map((s) => s.trim()).filter(Boolean)); return space; });
  let made;
  try { made = new Function('require', `${body}\nreturn { ${names.join(', ')} };\n//# sourceURL=${urlOf(name)}`); }
  catch (e) { throw syntaxError(body, e); }
  try { return made(require); } catch (e) { throw new ScriptError(e.message, lineOf(e, name)); }
}
