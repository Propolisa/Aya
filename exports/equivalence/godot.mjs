// Godot as the equivalence tests ask it: one headless Godot kept running between runs (harness/EquivalenceServer.cs),
// started once, built and started again only when its C# changed. The runtime's World is asked in the game API's axes and
// Godot answers in its own (canonical) ones, so queries and answers cross through handedness.js's canonicalWorld.
import { spawn, execFile, execFileSync } from 'node:child_process';
import { connect } from 'node:net';
import { existsSync, readFileSync, writeFileSync, statSync, readdirSync, mkdirSync, openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { canonicalWorld, toEngine, headingToEngine } from '../../src/motion/handedness.js';
import { assertFresh } from '../codegen/stale.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), PROJECT = at('../godot/'), STATE = at('../../data/exports/equivalence/godot.json');
const TOOLS = at('../../.tools/');
export const GODOT = join(TOOLS, 'godot/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe'), DOTNET = join(TOOLS, 'dotnet10');
const MOVER = join(TOOLS, 'virtualdesktop/VirtualDesktop.exe');
// a process's window moved to Desktop 2, its children's too (the console exe runs Godot as a child, which opens the
// window), tried each second for ten seconds so a window opened late is moved as well
export function toDesktop2(pid) {
  const move = (p) => execFile(MOVER, ['/GetDesktop:1', `/MoveWindow:${p}`], () => {});
  let tries = 0;
  const attempt = () => {
    move(pid);
    execFile('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}").ProcessId`], (_, out) => String(out ?? '').split(/\s+/).filter(Boolean).forEach(move));
    if (++tries < 10) setTimeout(attempt, 1000);
  };
  setTimeout(attempt, 300);
}
// (a snapshot run, exports/codegen/snapshot.mjs, keeps a server of its own on another port)
const PORT = Number(process.env.AYA_GODOT_PORT ?? 6767), WAIT = 60000;

// the newest change to the C# Godot runs
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['.godot', 'bin', 'obj', 'demo'].includes(e.name) ? [] : sources(join(dir, e.name))) : e.name.endsWith('.cs') ? [join(dir, e.name)] : []));
const changed = () => Math.max(...[...sources(PROJECT), ...sources(at('../codegen/support/')), ...sources(at('../codegen/gen/'))].map((f) => statSync(f).mtimeMs));

export function send(port, lines) {
  return new Promise((done, fail) => {
    const socket = connect(port, '127.0.0.1'), answers = []; let buffer = '';
    socket.on('error', fail);
    socket.on('close', () => fail(new Error(`port ${port} closed before it answered`)));
    socket.on('data', (d) => {
      buffer += d; let k;
      while ((k = buffer.indexOf('\n')) >= 0) { answers.push(JSON.parse(buffer.slice(0, k))); buffer = buffer.slice(k + 1); if (answers.length === lines.length) { socket.end(); done(answers); } }
    });
    socket.write(lines.map((l) => JSON.stringify(l) + '\n').join(''));
  });
}
const alive = async (port) => { try { await send(port, [{ op: 'world', queries: [] }]); return true; } catch { return false; } };

// Godot's environment, its .NET found, and its project's C# built. Its methods are optimised once called 30 times, not
// after the 100 ms of quiet .NET waits for, which a long play never gives, so a warmed-up run times steady code.
export const GODOT_ENV = { ...process.env, DOTNET_ROOT: DOTNET, PATH: `${DOTNET};${process.env.PATH}`, DOTNET_TC_CallCountingDelayMs: '0' };
export const buildGodot = () => execFileSync(join(DOTNET, 'dotnet.exe'), ['build', join(PROJECT, 'Aya.csproj'), '-v', 'q', '-nologo'], { env: GODOT_ENV, stdio: 'ignore' });

// a running server, built and started if its C# is newer than it
export async function godot() {
  const state = existsSync(STATE) && JSON.parse(readFileSync(STATE, 'utf8')), newest = changed();
  if (state && state.built >= newest && await alive(state.port)) return state.port;
  if (state) await send(state.port, [{ op: 'quit' }]).catch(() => {});
  buildGodot();
  mkdirSync(at('../../data/exports/equivalence/'), { recursive: true });
  const log = openSync(at('../../data/exports/equivalence/godot.log'), 'w');
  spawn(GODOT, ['--headless', '--path', PROJECT, 'res://harness/server.tscn', '--', `--port=${PORT}`], { env: GODOT_ENV, detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  for (const until = Date.now() + WAIT; Date.now() < until; await new Promise((r) => setTimeout(r, 200))) {
    if (await alive(PORT)) { writeFileSync(STATE, JSON.stringify({ port: PORT, built: newest })); return PORT; }
  }
  throw new Error(`Godot's equivalence server did not answer in ${WAIT / 1000} s (data/exports/equivalence/godot.log)`);
}

// a level of boxes laid in Godot, given in the game API's axes
export async function godotLevel({ boxes = [] }) {
  const port = await godot(), mirror = (b) => ({ ...b, x: toEngine([b.x, 0, b.z])[0], yaw: headingToEngine(b.yaw ?? 0) });
  const [r] = await send(port, [{ op: 'level', boxes: boxes.map(mirror) }]);
  if (r.error) throw new Error(r.error);
  return port;
}

// a GLB scene loaded in Godot, kept loaded while its file is unchanged
export async function godotScene(path) {
  const port = await godot(), [r] = await send(port, [{ op: 'scene', path, stamp: statSync(path).mtimeMs }]);
  if (r.error) throw new Error(r.error);
  return port;
}

// a batch of World queries ([name, ...args], the game API's axes) answered by Godot: each asked through canonicalWorld,
// so it reaches Godot in its axes, then its answers handed back through the same to come out in the game API's
export async function godotAnswers(port, batch) {
  const asked = [];
  const recorder = Object.fromEntries(['ground', 'surface', 'ray', 'frame', 'sweep', 'markup', 'overlap', 'props'].map((n) => [n, (...args) => { asked.push([n, ...args]); return n === 'markup' ? [] : null; }]));
  const mirrored = canonicalWorld(recorder);
  batch.forEach(([name, ...args]) => mirrored[name](...args));
  const [r] = await send(port, [{ op: 'world', queries: asked }]);
  if (r.error) throw new Error(r.error);
  let i = 0;
  const player = Object.fromEntries(Object.keys(recorder).map((n) => [n, () => r.answers[i++] ?? (n === 'markup' ? [] : null)]));
  const back = canonicalWorld(player);
  return batch.map(([name, ...args]) => back[name](...args) ?? null);
}

// one request to the server, answered (a runtime played there runs gen, which must be from the src as it is)
export async function godotAsk(request) {
  assertFresh(at('../../'));
  const [r] = await send(await godot(), [request]);
  if (r.error) throw new Error(r.error);
  return r;
}
