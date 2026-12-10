// A script's source into its exports, as the app takes it (evaluate.js): a syntax error at the line the parser first
// fails on. A game's runtime takes evaluate.js in its place (exports/runtime/build.mjs), the lines reported at export.
import { parser } from '@lezer/javascript';
import { compile as evaluate, prefixLine, ScriptError } from './evaluate.js';
export { ScriptError, lineOf, exportLine } from './evaluate.js';

const lineAt = (source, at) => source.slice(0, at).split('\n').length;
const parseErrorAt = (source) => {
  let at = null;
  parser.parse(source).iterate({ enter: (n) => { if (at === null && n.type.isError) at = n.from; return at === null; } });
  return at;
};
// (an error the parser lets through at the first prefix of the body that fails as the whole does)
function syntaxError(source, body, error) {
  const at = parseErrorAt(source);
  if (at !== null && at >= source.trimEnd().length) return new ScriptError('The script ends inside a block: a {, ( or [ is not closed', lineAt(source, at));
  return new ScriptError(error.message, at === null ? prefixLine(body, error.message) : lineAt(source, at));
}

/** @returns {Record<string, unknown>} */
export const compile = (source, name = 'script', require = () => ({})) => evaluate(source, name, require, (body, e) => syntaxError(source, body, e));
