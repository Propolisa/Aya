// node exports/unity/play.mjs [package] [scene] [--editor] [--here]: plays a package on an exported level in Unity
// (Assets/Aya/Playtest.cs), Action Pack on the park by default: as a Windows player built with IL2CPP, rebuilt when the
// runtime or the project changed, or with --editor in the editor's play mode; on Desktop 2, or with --here where it opens
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { filesOf } from '../showcase/files.mjs';
import { UNITY, PROJECT, syncRuntime, stale, buildPlayer, launch } from './record.mjs';

const PLAYER = fileURLToPath(new URL('../../data/exports/unity/playtest/Aya Playtest.exe', import.meta.url));

export async function play(pkg = 'action-pack', scene = 'park', { editor = false, here = false } = {}) {
  const { level, model, rig, pkg: dir } = await filesOf(pkg, scene);
  const given = [`--glb=${level}`, `--model=${model}`, ...(rig ? [`--rig=${rig}`] : []), `--package=${dir}`];
  syncRuntime();
  if (editor) return launch(UNITY, ['-projectPath', PROJECT, '-releaseCodeOptimization', '-executeMethod', 'Aya.Unity.Playtest.Open', '--', ...given], here);
  if (stale(PLAYER)) {
    console.log('building the IL2CPP player (minutes)');
    buildPlayer('Aya.Unity.Playtest.Build', PLAYER, join(PROJECT, 'Logs/build.log'));
  }
  return launch(PLAYER, given, here);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pkg, scene] = process.argv.slice(2).filter((a) => !a.startsWith('--')), editor = process.argv.includes('--editor');
  await play(pkg, scene, { editor, here: process.argv.includes('--here') });
  console.log(`Unity${editor ? ' editor' : ''}: ${pkg ?? 'action-pack'} on ${scene ?? 'park'}`);
}
