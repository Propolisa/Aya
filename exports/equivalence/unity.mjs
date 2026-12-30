// Unity as the equivalence tests ask it: the equivalence server (exports/unity/Assets/Aya/Equivalence.cs) as a Windows
// player built with IL2CPP, run in batch mode with no window and kept running between runs, built and started again when
// the project or the runtime changed. Unity's axes are the runtime's, so levels and answers cross as they are.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync, mkdirSync, openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { PROJECT, syncRuntime, stale, buildPlayer } from '../unity/record.mjs';
import { send } from './godot.mjs';
import { assertFresh } from '../codegen/stale.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), DATA = at('../../data/exports/equivalence/');
const PLAYER = at('../../data/exports/unity/equivalence/Aya Equivalence.exe'), STATE = join(DATA, 'unity.json');
const PORT = Number(process.env.AYA_UNITY_PORT ?? 6768), WAIT = 60000;
const alive = async (port) => { try { await send(port, [{ op: 'none' }]); return true; } catch { return false; } };

// a running server, built and started if the project or the runtime is newer than it
export async function unity() {
  const state = existsSync(STATE) && JSON.parse(readFileSync(STATE, 'utf8'));
  syncRuntime();
  if (state && !stale(PLAYER) && state.built >= statSync(PLAYER).mtimeMs && await alive(state.port)) return state.port;
  // (gone before it is built over: a quitting player keeps its files mapped until it exits)
  if (state) await send(state.port, [{ op: 'quit' }]).catch(() => {});
  for (const until = Date.now() + WAIT; state && Date.now() < until && await alive(state.port); await new Promise((r) => setTimeout(r, 200)));
  if (stale(PLAYER)) {
    console.log('building the IL2CPP equivalence player (minutes)');
    buildPlayer('Aya.Unity.Playtest.BuildEquivalence', PLAYER, join(PROJECT, 'Logs/equivalence-build.log'));
  }
  mkdirSync(DATA, { recursive: true });
  const log = openSync(join(DATA, 'unity.log'), 'w');
  spawn(PLAYER, ['-batchmode', '-nographics', '-logFile', '-', `--port=${PORT}`], { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  for (const until = Date.now() + WAIT; Date.now() < until; await new Promise((r) => setTimeout(r, 200))) {
    if (await alive(PORT)) { writeFileSync(STATE, JSON.stringify({ port: PORT, built: statSync(PLAYER).mtimeMs })); return PORT; }
  }
  throw new Error(`Unity's equivalence player did not answer in ${WAIT / 1000} s (data/exports/equivalence/unity.log)`);
}

// one request to the server, answered (the runtime it plays is gen as built, which must be from the src as it is)
export async function unityAsk(request) {
  assertFresh(at('../../'));
  const [r] = await send(await unity(), [request]);
  if (r.error) throw new Error(r.error);
  return r;
}
