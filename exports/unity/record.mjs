// Unity's recorder for the showcase (exports/showcase): the generated runtime copied into the project
// (Assets/Aya/Runtime), then the editor run in batch mode on Assets/Aya/Editor/Record.cs. The editor is UNITY, else Unity
// Hub's install of the project's version, else one in .tools/unity/editor; it needs a license, which Unity Hub's sign-in gives.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { kernels } from '../store/build.mjs';
import { statesStale } from './states.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), CODEGEN = at('../codegen/');
export const PROJECT = at('./');
const MOVER = at('../../.tools/virtualdesktop/VirtualDesktop.exe');
const VERSION = /m_EditorVersion: (\S+)/.exec(readFileSync(join(PROJECT, 'ProjectSettings/ProjectVersion.txt'), 'utf8'))[1];
const EDITORS = [`C:/Program Files/Unity/Hub/Editor/${VERSION}/Editor/Unity.exe`, at('../../.tools/unity/editor/Editor/Unity.exe')].filter(existsSync);
// (an editor with IL2CPP first: the playtest player is built with it)
const il2cpp = (exe) => existsSync(join(exe, '../Data/PlaybackEngines/windowsstandalonesupport/Variations/win64_player_nondevelopment_il2cpp'));
export const UNITY = process.env.UNITY ?? EDITORS.find(il2cpp) ?? EDITORS[0];

// the newest change under the project's own files and the runtime it copies in
const newest = (path) => statSync(path).isDirectory()
  ? Math.max(0, ...readdirSync(path).filter((n) => !['Library', 'Temp', 'Logs', 'UserSettings', 'obj', 'Runtime'].includes(n)).map((n) => newest(join(path, n))))
  : statSync(path).mtimeMs;
// whether a player built from the project is missing or older than it or the runtime
export const stale = (player) => !existsSync(player) || statSync(player).mtimeMs < Math.max(newest(PROJECT), newest(join(CODEGEN, 'gen')), newest(join(CODEGEN, 'support')));
// an IL2CPP player built by an editor method (Editor/Playtest.cs) into `player`, its exe touched as Unity keeps its stub's time
export function buildPlayer(method, player, log, ...options) {
  execFileSync(UNITY, ['-batchmode', '-projectPath', PROJECT, '-logFile', log, '-executeMethod', method, '--', `--out=${player}`, ...options], { stdio: 'ignore', timeout: 3600000 });
  utimesSync(player, new Date(), new Date());
}

// a Unity window launched on Desktop 2, never shown on the owner's desktop, or where it opens with `here`
export function launch(file, args, here = false) {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' });
  child.unref();
  if (!here) (async () => {
    for (let k = 0; k < 600 && child.exitCode === null; k++) {
      if (await new Promise((done) => execFile(MOVER, ['/GetDesktop:1', `/MoveWindow:${child.pid}`], (error) => done(!error)))) return;
      await new Promise((done) => setTimeout(done, 50));
    }
  })();
  return child;
}

// the runtime's C# as Unity compiles it: the generated modules and their support, with the store's GPU kernels built
// from the same kernels.js, as the runtime refuses any others; warned where the traced graphics states are stale
export function syncRuntime() {
  kernels();
  if (statesStale()) console.warn('Unity: the traced graphics states are stale, so a Character may hitch as it first draws: node exports/unity/states.mjs');
  const into = join(PROJECT, 'Assets/Aya/Runtime/');
  rmSync(into, { recursive: true, force: true });
  for (const dir of ['gen', 'gen/passes', 'support']) {
    mkdirSync(join(into, dir), { recursive: true });
    for (const f of readdirSync(join(CODEGEN, dir)).filter((n) => n.endsWith('.cs'))) cpSync(join(CODEGEN, dir, f), join(into, dir, f));
  }
}

// a scenario's frames and digests into `out`, its files as the showcase gives them, at `size` [width, height]
export function recordUnity({ level, model, rig, pkg }, scenario, out, size) {
  if (!UNITY || !existsSync(UNITY)) throw new Error(`no Unity ${VERSION}: install it with Unity Hub and sign in, or set UNITY to its Unity.exe`);
  syncRuntime();
  execFileSync(UNITY, ['-batchmode', '-projectPath', PROJECT, '-logFile', join(out, 'unity.log'), '-executeMethod', 'Aya.Unity.Record.Run', '--',
    `--glb=${level}`, `--model=${model}`, ...(rig ? [`--rig=${rig}`] : []), `--package=${pkg}`, `--scenario=${scenario}`, `--out=${out}`, `--size=${size.join('x')}`], { stdio: 'ignore', timeout: 1800000 });
}
