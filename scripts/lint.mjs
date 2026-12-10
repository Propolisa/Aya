// Code hidden by a comment: this code's comments are `// (...)`, and a line where text follows the comment's closing
// parenthesis has code that the comment swallowed (it never runs). Lists each; the course runs it first and stops on any. Usage: node scripts/lint.mjs (exit code 1 when one is found)
import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
// (every module of the app, its server, scripts and tools)
const root = path.join(here, '..'), files = ['src', 'server', 'scripts', 'tools'].flatMap((d) => readdirSync(path.join(root, d), { recursive: true }).filter((f) => /\.m?js$/.test(f) && !f.includes('node_modules')).map((f) => path.join(root, d, f)));
// (the text after a `// (` comment's matching parenthesis, outside strings before it)
const after = (line) => {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '/' && line[i + 1] === '/') {
      if (!line.slice(0, i).trim()) return null; // (a comment line of its own hides nothing)
      let j = i + 2; while (line[j] === ' ') j++; if (line[j] !== '(') return null;
      let depth = 0; for (let k = j; k < line.length; k++) { if (line[k] === '(') depth++; else if (line[k] === ')' && --depth === 0) return line.slice(k + 1).trim(); }
      return null;
    }
  }
  return null;
};
export function hiddenCode() {
  const found = [];
  for (const file of files) readFileSync(file, 'utf8').split('\n').forEach((line, n) => { const rest = after(line); if (rest && !rest.startsWith('//') && /[A-Za-z_$]/.test(rest) && /[;(){}=]/.test(rest)) found.push(`${path.relative(here, file)}:${n + 1}: ${rest.slice(0, 80)}`); });
  return found;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const found = hiddenCode(); console.log(found.length ? `code hidden by a comment:\n${found.join('\n')}` : 'no code hidden by a comment'); process.exitCode = found.length ? 1 : 0;
}
