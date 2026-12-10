// node exports/unity/play.mjs [package] [scene] [--editor]: plays a package on an exported level in Unity
// (Assets/Aya/Playtest.cs), Action Pack on the park by default: as a Windows player built with IL2CPP, rebuilt when the
// runtime or the project changed, or with --editor in the editor's play mode
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { filesOf } from '../showcase/files.mjs';
import { UNITY, PROJECT, syncRuntime } from './record.mjs';

const PLAYER = fileURLToPath(new URL('../../data/exports/unity/playtest/Aya Playtest.exe', import.meta.url));
const editor = process.argv.includes('--editor'), [pkg = 'action-pack', scene = 'park'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const { level, model, rig, pkg: dir } = await filesOf(pkg, scene);
const given = [`--glb=${level}`, `--model=${model}`, ...(rig ? [`--rig=${rig}`] : []), `--package=${dir}`];
const launch = (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref();

// the newest change under the project's own files and the runtime it copies in
const newest = (path) => statSync(path).isDirectory()
  ? Math.max(0, ...readdirSync(path).filter((n) => !['Library', 'Temp', 'Logs', 'UserSettings', 'obj', 'Runtime'].includes(n)).map((n) => newest(join(path, n))))
  : statSync(path).mtimeMs;

syncRuntime();
if (editor) launch(UNITY, ['-projectPath', PROJECT, '-releaseCodeOptimization', '-executeMethod', 'Aya.Unity.Playtest.Open', '--', ...given]);
else {
  if (!existsSync(PLAYER) || statSync(PLAYER).mtimeMs < Math.max(newest(PROJECT), newest(fileURLToPath(new URL('../codegen/gen/', import.meta.url))))) {
    console.log('building the IL2CPP player (minutes)');
    execFileSync(UNITY, ['-batchmode', '-projectPath', PROJECT, '-logFile', join(PROJECT, 'Logs/build.log'), '-executeMethod', 'Aya.Unity.Playtest.Build', '--', `--out=${PLAYER}`], { stdio: 'ignore', timeout: 3600000 });
  }
  launch(PLAYER, given);
}
console.log(`Unity${editor ? ' editor' : ''}: ${pkg} on ${scene}`);
