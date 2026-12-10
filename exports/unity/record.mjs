// Unity's recorder for the showcase (exports/showcase): the generated runtime copied into the project
// (Assets/Aya/Runtime), then the editor run in batch mode on Assets/Aya/Editor/Record.cs. The editor is UNITY, else Unity
// Hub's install of the project's version, else one in .tools/unity/editor; it needs a license, which Unity Hub's sign-in gives.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), CODEGEN = at('../codegen/');
export const PROJECT = at('./');
const VERSION = /m_EditorVersion: (\S+)/.exec(readFileSync(join(PROJECT, 'ProjectSettings/ProjectVersion.txt'), 'utf8'))[1];
const EDITORS = [`C:/Program Files/Unity/Hub/Editor/${VERSION}/Editor/Unity.exe`, at('../../.tools/unity/editor/Editor/Unity.exe')].filter(existsSync);
// (an editor with IL2CPP first: the playtest player is built with it)
const il2cpp = (exe) => existsSync(join(exe, '../Data/PlaybackEngines/windowsstandalonesupport/Variations/win64_player_nondevelopment_il2cpp'));
export const UNITY = process.env.UNITY ?? EDITORS.find(il2cpp) ?? EDITORS[0];

// the runtime's C# as Unity compiles it: the generated modules and their support
export function syncRuntime() {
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
