// GEM-X Body Motion on the capture backend: every person in a camera tracked and read over time, in the camera and in
// the world as the camera turns. NVIDIA's models run in Python (backend/gemx/runner.py) in a GEM-X checkout with its
// environment, at the config's mocap.gemx; the runner loads them once and answers frames in order.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../server/config.js';

const RUNNER = fileURLToPath(new URL('./gemx/runner.py', import.meta.url));
const pythonOf = (home) => [join(home, '.venv', 'Scripts', 'python.exe'), join(home, '.venv', 'bin', 'python')].find(existsSync);

// the runner: a frame in on stdin, its people out as a JSON line, answered in order
function runner() {
  const home = readConfig().mocap.gemx, python = home && pythonOf(home);
  if (!python) return Promise.reject(new Error('GEM-X needs mocap.gemx, a GEM-X checkout with its .venv'));
  const child = spawn(python, ['-I', RUNNER, home], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), queue = [];
  const next = () => new Promise((resolve, reject) => queue.push({ resolve, reject }));
  const ready = next();
  createInterface({ input: child.stdout }).on('line', (line) => line.startsWith('{') && queue.shift()?.resolve(JSON.parse(line)));
  const stop = (why) => { gemx = null; queue.splice(0).forEach((q) => q.reject(new Error(`GEM-X stopped (${why})`))); };
  child.on('exit', (code) => stop(`exit ${code}`)); child.on('error', (e) => stop(e.message));
  return ready.then((said) => ({ ...said, run(bytes) {
    const length = Buffer.alloc(4); length.writeUInt32LE(bytes.length);
    child.stdin.write(length); child.stdin.write(bytes);
    return next();
  } }));
}
let gemx = null, renderer = '';
const loaded = () => (gemx ??= runner().then((r) => { renderer = r.renderer; return r; }).catch((e) => { gemx = null; throw e; }));

export const describe = () => { const home = readConfig().mocap.gemx; return { engine: 'gemx', models: home && pythonOf(home) ? ['body-motion'] : [], delegate: 'GPU', renderer }; };

// One connection: its load, then each camera's newest frame read in turn, a frame waiting dropped (skipped) for its newer
// one. A camera's people keep their ids while tracked
export function connect(conn) {
  const say = (message) => conn.send(JSON.stringify(message)), queue = new Map();
  let run = null, busy = false;
  async function load() {
    try { const r = await loaded(); run = r.run; say({ kind: 'ready', delegate: r.delegate, renderer: r.renderer }); }
    catch (e) { say({ kind: 'error', message: e.message }); }
  }
  async function pump() {
    if (busy || !queue.size) return;
    const [cam, { header, bytes }] = queue.entries().next().value;
    queue.delete(cam); busy = true;
    const started = performance.now();
    try {
      const { actors, size } = await run(bytes);
      say({ kind: 'found', cam, time: header.time, found: { actors, size }, inference: performance.now() - started });
    } catch (e) { say({ kind: 'error', cam, message: e.message }); } finally { busy = false; pump(); }
  }
  conn.onmessage = (data, binary) => {
    if (!binary) {
      const message = JSON.parse(data);
      return message.kind === 'load' ? load() : say({ kind: 'error', message: `GEM-X takes no ${message.kind} message` });
    }
    const header = JSON.parse(data.subarray(4, 4 + data.readUInt32LE(0)).toString());
    if (!run) return say({ kind: 'error', cam: header.cam, message: 'GEM-X is not loaded yet' });
    if (header.kind === 'read') return say({ ...header, kind: 'error', message: 'GEM-X reads frames in order, not pictures on their own' });
    if (queue.has(header.cam)) say({ kind: 'skipped', cam: header.cam });
    queue.set(header.cam, { header, bytes: data }); pump();
  };
}
