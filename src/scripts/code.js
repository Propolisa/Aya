// The Text Editor's code view: CodeMirror with JavaScript highlighting in the theme's colours, its own undo, and the
// script's error drawn on its line.
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { Annotation, EditorState } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { tags } from '@lezer/highlight';

export const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', backgroundColor: 'var(--view-back)', fontSize: 'var(--ui-text)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--foreground)' },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '.cm-gutters': { backgroundColor: 'var(--region)', color: 'var(--muted-foreground)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--selected)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--selected)', color: 'var(--foreground)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--select-soft)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--fail)' },
  '.cm-tooltip': { backgroundColor: 'var(--tooltip)', color: 'var(--tooltip-foreground)', border: 'none' },
}, { dark: true });

export const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword], color: 'var(--series-5)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--good)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--series-4)' },
  { tag: tags.comment, color: 'var(--muted-foreground)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.definition(tags.variableName))], color: 'var(--series-1)' },
  { tag: tags.definition(tags.variableName), color: 'var(--series-7)' },
  { tag: tags.macroName, color: 'var(--series-1)', fontWeight: '600' },
  { tag: tags.propertyName, color: 'var(--series-7)' },
  { tag: tags.special(tags.variableName), color: 'var(--series-3)' },
  { tag: [tags.atom, tags.unit], color: 'var(--series-6)' },
  { tag: tags.namespace, color: 'var(--series-2)' },
]);

const fromElsewhere = Annotation.define();

/** A code view in `parent`: load(text) shows a script afresh, with its own undo; sync(text) takes in a change made
 *  elsewhere (an undo, the assistant). changed(text) follows each edit; run() is Ctrl Enter or Alt P. language: its
 *  language's extensions (JavaScript's by default; ayascript() for an Ayascript); keys: more keys, before the rest.
 *  @param {{ parent: Element, changed: (text: string) => void, run: () => void, language?: object, keys?: object[] }} o */
export function codeView({ parent, changed, run, language = javascript(), keys = [] }) {
  const runKeys = [{ key: 'Mod-Enter', run: () => (run(), true) }, { key: 'Alt-p', run: () => (run(), true) }];
  const extensions = [
    lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(), indentOnInput(), bracketMatching(),
    language, syntaxHighlighting(highlight), theme, lintGutter(), EditorState.tabSize.of(2),
    keymap.of([...keys, ...runKeys, ...defaultKeymap, ...historyKeymap, indentWithTab]),
    // (keys typed here stay here: the page's own keys, a jump on Space or full screen on F, never see them)
    EditorView.domEventHandlers({ keydown: (e) => { e.stopPropagation(); return false; } }),
    EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(fromElsewhere))) changed(u.state.doc.toString()); }),
  ];
  const view = new EditorView({ parent, state: EditorState.create({ extensions }) });
  return {
    view,
    load: (text) => view.setState(EditorState.create({ doc: text, extensions })),
    sync: (text) => { if (view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, annotations: fromElsewhere.of(true) }); },
  };
}

// the script's error on its line, or none
export function showError(view, error) {
  const doc = view.state.doc, line = error?.line && error.line <= doc.lines ? doc.line(error.line) : null;
  view.dispatch(setDiagnostics(view.state, line ? [{ from: line.from, to: Math.max(line.from, line.to), severity: 'error', message: error.message }] : []));
}
