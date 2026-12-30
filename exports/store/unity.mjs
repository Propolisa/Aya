// The store's scenes played in Unity (Editor/StoreCheck.cs) on its CPU (Burst) and GPU (compute shaders), in the editor
// in batch mode, which has a graphics device and no window.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UNITY, PROJECT, syncRuntime } from '../unity/record.mjs';
import { scenePath, everyOf, DRAW_EVERY } from './scenes.mjs';

const OUT = fileURLToPath(new URL('../../data/exports/store/unity/', import.meta.url)), WAIT = 900000;

/** Each scene on each device: { scene, device, adapter, steps, kept, ms, frames (Float32Array) }. */
export async function unityStore(names, devices = ['cpu', 'gpu']) {
  syncRuntime();
  mkdirSync(OUT, { recursive: true });
  const log = `${OUT}unity.log`;
  const args = ['-batchmode', '-projectPath', PROJECT, '-logFile', log, '-executeMethod', 'Aya.Unity.StoreCheck.Run', '--',
    `--scenes=${names.map(scenePath).join(',')}`, `--every=${names.map(everyOf).join(',')}`, `--devices=${devices.join(',')}`, `--out=${OUT}`];
  await new Promise((done) => execFile(UNITY, args, { timeout: WAIT }, () => done()));
  const text = readFileSync(log, 'utf8'), lines = text.split('\n').filter((l) => l.startsWith('STORE ')).map((l) => JSON.parse(l.slice(6)));
  if (!lines.length || lines.some((l) => l.error)) throw new Error(`Unity played no store scene: ${lines.find((l) => l.error)?.error ?? text.split('\n').filter((l) => /error/i.test(l)).slice(0, 20).join('\n')}`);
  for (const l of lines) { const b = readFileSync(`${OUT}${l.scene}.${l.device}.bin`); l.frames = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }
  return lines;
}

/** Each scene with its draw prep on each device, in the editor in batch mode: { scene, device, kept, drawMs, frames (drawn vertices) }. */
export async function unityDraw(names, devices = ['cpu', 'gpu']) {
  syncRuntime();
  mkdirSync(OUT, { recursive: true });
  const log = `${OUT}unity-draw.log`;
  await new Promise((done) => execFile(UNITY, ['-batchmode', '-projectPath', PROJECT, '-logFile', log, '-executeMethod', 'Aya.Unity.StoreCheck.Run', '--',
    `--draws=${names.map(scenePath).join(',')}`, `--draw-every=${names.map(DRAW_EVERY).join(',')}`, `--devices=${devices.join(',')}`, `--out=${OUT}`], { timeout: WAIT }, () => done()));
  const text = readFileSync(log, 'utf8'), lines = text.split('\n').filter((l) => /^(DRAW|STORE) /.test(l)).map((l) => JSON.parse(l.slice(l.indexOf(' ') + 1)));
  if (!lines.length || lines.some((l) => l.error)) throw new Error(`Unity drew no scene: ${lines.find((l) => l.error)?.error ?? text.split('\n').filter((l) => /error/i.test(l)).slice(0, 20).join('\n')}`);
  for (const l of lines) { const b = readFileSync(`${OUT}${l.scene}.draw.${l.device}.bin`); l.frames = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }
  return lines;
}

const PLAYER = fileURLToPath(new URL('../../data/exports/store/player/Aya Store.exe', import.meta.url));
const MOVER = fileURLToPath(new URL('../../.tools/virtualdesktop/VirtualDesktop.exe', import.meta.url));

/** The same in a built IL2CPP player with a frame loop (Store/StoreBench.cs), its window on Desktop 2; gpuMsPerStep is a step's GPU time, a step a frame;
 * show: [scene, dir, frames] saves that scene's frames drawn. */
export async function unityPlayerStore(names, devices = ['cpu', 'gpu', 'gpu-noread'], show = null, showDraw = null) {
  syncRuntime();
  mkdirSync(OUT, { recursive: true });
  const log = `${OUT}player.log`;
  execFileSync(UNITY, ['-batchmode', '-projectPath', PROJECT, '-logFile', `${OUT}build.log`, '-executeMethod', 'Aya.Unity.StoreCheck.Build', '--', `--out=${PLAYER}`], { stdio: 'ignore', timeout: WAIT });
  const player = spawn(PLAYER, ['-screen-fullscreen', '0', '-screen-width', '640', '-screen-height', '360', '-logFile', log, '--',
    ...(names.length ? [`--scenes=${names.map(scenePath).join(',')}`, `--every=${names.map(everyOf).join(',')}`] : []), `--devices=${devices.join(',')}`, `--out=${OUT}`,
    ...(show ? [`--show=${scenePath(show[0])},${show[1]}`, `--frames=${show[2] ?? 100000}`] : []),
    ...(showDraw ? [`--show-draw=${scenePath(showDraw[0])},${showDraw[1]},${showDraw[2] ?? 'gpu'}`] : [])], { stdio: 'ignore', windowsHide: true });
  // (moved to Desktop 2 as soon as its window exists)
  for (let k = 0; k < 50 && player.exitCode === null; k++) {
    if (await new Promise((done) => execFile(MOVER, ['/GetDesktop:1', `/MoveWindow:${player.pid}`], (error) => done(!error)))) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  const timer = setTimeout(() => player.kill(), WAIT);
  if (player.exitCode === null) await new Promise((done) => player.on('exit', done));
  clearTimeout(timer);
  const text = readFileSync(log, 'utf8'), lines = text.split('\n').filter((l) => l.startsWith('STORE ')).map((l) => JSON.parse(l.slice(6)));
  if (!lines.length && names.length) throw new Error(`the Unity player played no store scene (${log})`);
  lines.shown = text.split('\n').filter((l) => l.startsWith('SHOWDRAW ')).map((l) => JSON.parse(l.slice(9)));
  for (const l of lines) { const b = readFileSync(`${OUT}${l.scene}.${l.device}.bin`); l.frames = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }
  return lines;
}
