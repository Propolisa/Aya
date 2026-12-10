// A run immune to other agents' work in progress: the commit (HEAD unless given) unpacked by git archive into one fixed
// folder beside the repository, gen built there, then the command run there. What is not in git and only read is
// linked from the repository (node_modules, .tools, data but the equivalence server's state); Godot's import cache is
// copied.
// `--codegen` lays this tree's changed generator files over the commit, to check a generator change on committed src.
// node exports/codegen/snapshot.mjs [--commit=<rev>] [--codegen] [--no-build] -- <command...>
import { execFileSync } from 'node:child_process';
import { connect } from 'node:net';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, symlinkSync, unlinkSync, linkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './host.node.mjs';

const DIR = resolve(ROOT, '../Aya-snapshot');
const PORT = 6768;
// (folders as junctions, files as hard links: data/exports holds both)
const OWN = new Set(['data/exports', 'data/exports/equivalence']);
const LINK_ROOTS = ['', 'data', 'data/exports'];
const dash = process.argv.indexOf('--'), flags = process.argv.slice(2, dash < 0 ? undefined : dash);
const command = dash < 0 ? [] : process.argv.slice(dash + 1);
const flag = (name) => flags.find((f) => f.startsWith(`--${name}`))?.split('=')[1] ?? flags.includes(`--${name}`);
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short', flag('commit') || 'HEAD');

// (links are removed alone first, so clearing the folder never reaches into what they point at)
function clear() {
  for (const at of LINK_ROOTS.map((r) => resolve(DIR, r)).reverse()) for (const e of existsSync(at) ? readdirSync(at) : []) {
    const p = resolve(at, e);
    if (isLink(p)) { try { unlinkSync(p); } catch { rmdirSync(p); } }
  }
  for (const e of existsSync(DIR) ? readdirSync(DIR) : []) rmSync(resolve(DIR, e), { recursive: true, force: true });
}
// what is untracked and only read, linked: node_modules, .tools and data's entries but those the snapshot keeps its own
function link() {
  const entries = (r) => readdirSync(resolve(ROOT, r), { withFileTypes: true }).map((e) => ({ rel: r ? `${r}/${e.name}` : e.name, dir: e.isDirectory() }));
  const linked = [...entries('data'), ...entries('data/exports'), { rel: 'node_modules', dir: true }, { rel: '.tools', dir: true }].filter((e) => !OWN.has(e.rel));
  for (const { rel, dir } of linked) {
    const to = resolve(DIR, rel);
    if (existsSync(to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    if (dir) symlinkSync(resolve(ROOT, rel), to, 'junction'); else linkSync(resolve(ROOT, rel), to);
  }
}
// the snapshot's Godot server stopped, as it holds files in the folder
async function quitGodot() {
  const state = resolve(DIR, 'data/exports/equivalence/godot.json');
  if (!existsSync(state)) return;
  const { port } = JSON.parse(readFileSync(state, 'utf8'));
  await new Promise((done) => { const s = connect(port, '127.0.0.1', () => s.end('{"op":"quit"}\n')); s.on('close', done); s.on('error', done); setTimeout(done, 3000); });
  await new Promise((r) => setTimeout(r, 2000));
}
function isLink(p) { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } }

await quitGodot();
clear();
mkdirSync(DIR, { recursive: true });
const tar = resolve(DIR, '../Aya-snapshot.tar');
git('archive', '-o', tar, commit);
execFileSync('tar', ['-xf', '../Aya-snapshot.tar'], { cwd: DIR });
rmSync(tar);
link();
if (existsSync(resolve(ROOT, 'exports/godot/.godot'))) cpSync(resolve(ROOT, 'exports/godot/.godot'), resolve(DIR, 'exports/godot/.godot'), { recursive: true });
if (flag('codegen')) {
  const changed = git('ls-files', '-m', '-o', '--exclude-standard', 'exports/codegen').split('\n').filter((f) => f && existsSync(resolve(ROOT, f)));
  for (const f of changed) cpSync(resolve(ROOT, f), resolve(DIR, f));
  console.log(`snapshot: generator files from the working tree: ${changed.join(', ') || 'none'}`);
}
console.log(`snapshot: ${commit} in ${DIR}`);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: DIR, stdio: 'inherit', env: { ...process.env, AYA_GODOT_PORT: String(PORT) } });
if (!flag('no-build')) run('sh', ['exports/codegen/build.sh']);
if (command.length) {
  try { run(command[0], command.slice(1)); } catch (e) { console.log(`snapshot: ${commit}: exit ${e.status}`); process.exit(e.status ?? 1); }
}
console.log(`snapshot: ${commit}: exit 0`);
