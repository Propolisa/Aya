// Ayascript in a code view: its highlighting (command names, keys, units, $variables and @ids apart from the JavaScript
// around them), completion and hover from assist.js, and its errors as you type.
import { StreamLanguage, LanguageSupport } from '@codemirror/language';
import { autocompletion } from '@codemirror/autocomplete';
import { hoverTooltip } from '@codemirror/view';
import { linter } from '@codemirror/lint';
import { compile } from './compile.js';
import { commandOf, completionsAt, isKeyword, lookup, meaningAt } from './assist.js';

// ---- highlighting
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;
const language = StreamLanguage.define({
  name: 'ayascript',
  startState: () => ({ command: null, head: false, comment: false, depth: 0 }),
  token(stream, s) {
    if (stream.sol()) { s.command = s.comment || s.depth ? null : commandOf(stream.string); s.head = !!s.command; }
    if (s.comment) { s.comment = !stream.skipTo('*/'); if (s.comment) stream.skipToEnd(); else stream.match('*/'); return 'comment'; }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match('/*')) { s.comment = true; return 'comment'; }
    const quote = stream.peek();
    if (quote === '"' || quote === "'" || quote === '`') {
      stream.next();
      for (let c, escaped = false; (c = stream.next()) != null; escaped = !escaped && c === '\\') if (c === quote && !escaped) break;
      return 'string';
    }
    if (stream.match(/^\$[A-Za-z_][\w$]*/)) return 'variableName.special';
    const commandPart = s.command && !s.depth;
    if (commandPart) {
      if (s.head && stream.match(/^[A-Za-z_][\w.]*/)) { s.head = false; return 'macroName'; }
      if (stream.match(/^[A-Za-z_][\w.]*(?==)/)) return 'propertyName';
      if (stream.match(/^@[\w.-]+/)) return 'atom';
      if (stream.match('=')) return 'operator';
    }
    if (stream.match(NUMBER)) return 'number';
    if (commandPart && /[\d.]$/.test(stream.string.slice(0, stream.pos)) && stream.match(/^[a-z%]+/i)) return 'unit';
    if (stream.match(/^[{([]/)) { if (s.command && stream.current() === '{') s.depth++; return 'bracket'; }
    if (stream.match(/^[})\]]/)) { if (s.depth && stream.current() === '}') s.depth--; return 'bracket'; }
    const word = stream.match(/^[A-Za-z_][\w$]*/)?.[0];
    if (word) {
      if (isKeyword(word)) return 'keyword';
      if (/^(true|false|null|undefined)$/.test(word)) return 'bool';
      if (stream.peek() === '.' && lookup().spaces.has(word)) return 'namespace';
      if (stream.string[stream.start - 1] === '.') return 'propertyName';
      if (stream.peek() === '(') return 'variableName.function';
      return commandPart ? 'string' : 'variableName';
    }
    stream.next();
    return 'operator';
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', '"', "'", '`'] } },
});

const escape = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const card = (title, describe) => { const dom = document.createElement('div'); dom.className = 'cm-ayascript-hover'; dom.innerHTML = `<code>${escape(title)}</code>${describe ? `<div>${escape(describe)}</div>` : ''}`; return dom; };
const TYPES = { keyword: 'keyword', function: 'function', field: 'property', unit: 'unit' };

function complete(context) {
  const line = context.state.doc.lineAt(context.pos), found = completionsAt(line.text, context.pos - line.from, context.explicit);
  return found && { from: line.from + found.from, options: found.options.map((o) => ({ label: o.label, apply: o.insert, detail: o.detail, type: TYPES[o.kind], info: o.describe ? () => card(o.detail, o.describe) : undefined })) };
}
const hover = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos), m = meaningAt(line.text, pos - line.from);
  return m && { pos: line.from + m.from, end: line.from + m.to, above: true, create: () => ({ dom: card(m.title, m.describe) }) };
});
const check = linter((view) => compile(view.state.doc.toString()).errors.map(({ line, col, message }) => {
  const l = view.state.doc.line(Math.min(line, view.state.doc.lines)), from = Math.min(l.from + Math.max(0, (col ?? 1) - 1), l.to);
  return { from, to: Math.min(l.to, from + Math.max(1, l.text.slice(from - l.from).match(/^\S+/)?.[0].length ?? 1)), severity: 'error', message };
}), { delay: 300 });

/** Ayascript's extensions for a code view. */
export const ayascript = () => new LanguageSupport(language, [autocompletion({ override: [complete], icons: false }), hover, check]);
