// Ayascript in VS Code: errors as you type, completion and hovers, all answered by the repo's own checker
// (scripts/ayascript.mjs serve, the same code Aya's editor runs), Run in Aya (Ctrl Enter) and Test Drive in Aya (Ctrl Shift
// Enter: ephemeral, the project left as it was, its videos saved beside the script), in the owner's Chrome.
const vscode = require('vscode');
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const REPO = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO, 'scripts', 'ayascript.mjs');
const KINDS = { keyword: vscode.CompletionItemKind.Keyword, function: vscode.CompletionItemKind.Function, field: vscode.CompletionItemKind.Property, unit: vscode.CompletionItemKind.Unit };

// the checker, kept running: one JSON request a line, answered in order
function checker(output) {
  let child = null, next = 0;
  const waiting = new Map();
  const start = () => {
    child = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [SCRIPT, 'serve'], { cwd: REPO });
    readline.createInterface({ input: child.stdout }).on('line', (line) => { const { id, result } = JSON.parse(line); waiting.get(id)?.(result); waiting.delete(id); });
    child.stderr.on('data', (d) => output.append(String(d)));
    child.on('exit', () => { for (const done of waiting.values()) done(null); waiting.clear(); child = null; });
  };
  return {
    ask(request) {
      if (!child) start();
      const id = ++next;
      return new Promise((done) => { waiting.set(id, done); child.stdin.write(`${JSON.stringify({ id, ...request })}\n`); });
    },
    restart() { child?.kill(); child = null; },
    dispose() { child?.kill(); },
  };
}

// the script open run in Aya, ephemeral (a test drive: the project left as it was) or kept as one undo step
async function runInAya(ephemeral) {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || doc.languageId !== 'ayascript') return;
  await doc.save();
  const settings = vscode.workspace.getConfiguration('ayascript'), project = settings.get('project'), out = settings.get('out') || path.dirname(doc.fileName);
  output.clear(); output.show(true); output.appendLine(`${ephemeral ? 'Test driving' : 'Running'} ${path.basename(doc.fileName)} in ${project}…`);
  const run = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [SCRIPT, 'run', doc.fileName, '--project', project, '--out', out, ...(ephemeral ? ['--ephemeral'] : [])], { cwd: REPO });
  run.stdout.on('data', (d) => output.append(String(d)));
  run.stderr.on('data', (d) => output.append(String(d)));
  run.on('exit', (code) => output.appendLine(code ? 'Failed: nothing was changed.' : ephemeral ? 'Done: the project is as it was.' : 'Done.'));
}

let output = null;
function activate(context) {
  output = vscode.window.createOutputChannel('Ayascript');
  const check = checker(output), problems = vscode.languages.createDiagnosticCollection('ayascript');
  const selector = { language: 'ayascript' }, timers = new Map();
  context.subscriptions.push(output, problems, check);

  const lint = async (doc) => {
    if (doc.languageId !== 'ayascript') return;
    const errors = (await check.ask({ op: 'check', source: doc.getText() })) ?? [];
    problems.set(doc.uri, errors.map(({ line, col, message }) => {
      const at = doc.lineAt(Math.min(Math.max(line - 1, 0), doc.lineCount - 1)), from = Math.max(0, (col ?? 1) - 1);
      const word = at.text.slice(from).match(/^\S+/)?.[0].length ?? 1;
      return new vscode.Diagnostic(new vscode.Range(at.lineNumber, from, at.lineNumber, from + word), message, vscode.DiagnosticSeverity.Error);
    }));
  };
  const soon = (doc) => { clearTimeout(timers.get(doc.uri.toString())); timers.set(doc.uri.toString(), setTimeout(() => lint(doc), 250)); };
  vscode.workspace.textDocuments.forEach(lint);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidChangeTextDocument((e) => soon(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => problems.delete(doc.uri)),

    vscode.languages.registerCompletionItemProvider(selector, {
      async provideCompletionItems(doc, pos, _, context) {
        const line = doc.lineAt(pos.line).text, found = await check.ask({ op: 'complete', line, col: pos.character, forced: context.triggerKind === vscode.CompletionTriggerKind.Invoke });
        if (!found) return [];
        const range = new vscode.Range(pos.line, found.from, pos.line, pos.character);
        return found.options.map((o) => Object.assign(new vscode.CompletionItem(o.label, KINDS[o.kind] ?? vscode.CompletionItemKind.Text), {
          range, detail: o.detail, documentation: o.describe ? new vscode.MarkdownString(o.describe) : undefined,
          insertText: o.insert ? new vscode.SnippetString(o.insert.replace('{ }', '{ $0 }')) : o.label,
        }));
      },
    }, '.', ' ', '='),

    vscode.languages.registerHoverProvider(selector, {
      async provideHover(doc, pos) {
        const m = await check.ask({ op: 'hover', line: doc.lineAt(pos.line).text, col: pos.character });
        if (!m) return null;
        const text = new vscode.MarkdownString().appendCodeblock(m.title, 'ayascript');
        if (m.describe) text.appendMarkdown(`\n${m.describe}`);
        return new vscode.Hover(text, new vscode.Range(pos.line, m.from, pos.line, m.to));
      },
    }),

    vscode.commands.registerCommand('ayascript.run', () => runInAya(false)),
    vscode.commands.registerCommand('ayascript.drive', () => runInAya(true)),

    vscode.commands.registerCommand('ayascript.vocabulary', () => {
      const project = vscode.workspace.getConfiguration('ayascript').get('project');
      output.show(true); output.appendLine('Reading the vocabulary from Aya…');
      const run = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [SCRIPT, 'vocabulary', '--project', project], { cwd: REPO });
      run.stdout.on('data', (d) => output.append(String(d)));
      run.stderr.on('data', (d) => output.append(String(d)));
      run.on('exit', () => { check.restart(); vscode.workspace.textDocuments.forEach(lint); });
    }),
  );
  // (a vocabulary made again, here or by another, is read again)
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(__dirname, 'vocabulary.json'));
  watcher.onDidChange(() => { check.restart(); vscode.workspace.textDocuments.forEach(lint); });
  context.subscriptions.push(watcher);
}

module.exports = { activate, deactivate: () => {} };
