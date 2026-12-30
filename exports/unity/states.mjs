// The graphics states Aya's Characters draw with in Unity, traced for Pipelines.cs to warm while a Character waits hidden:
// a development build of the playtest player (Assets/Aya/Playtest.cs), as only those trace, plays the archer on the park
// and a cloth Body (try-shirt, no Scripts) with --trace-states on Desktop 2. The trace is kept as
// Store/Resources/AyaStates/<graphics API>.bytes, and the hash of what decides those states in states.source.txt;
// syncRuntime warns while that hash is stale.
// node exports/unity/states.mjs
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { filesOf } from '../showcase/files.mjs';
import { modelFiles } from '../models.mjs';
import { syncRuntime, buildPlayer, launch, PROJECT } from './record.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DIR = at('Assets/Aya/Store/Resources/AyaStates/'), SOURCE = at('states.source.txt'), API = 'Direct3D12', PLAYER = at('../../data/exports/unity/states/Aya Playtest.exe');
const WAIT = 300000;
// (what decides the states drawn: the shaders and the code that draws, the packages and the graphics settings)
const INPUTS = ['Assets/Aya/Look.shader', 'Assets/Aya/Look.cs', 'Assets/Aya/Level.cs', 'Assets/Aya/UnityGeometry.cs', 'Assets/Aya/UnityProps.cs', 'Assets/Aya/Store/ComputeDraw.cs',
  'Assets/Aya/Playtest.cs', 'Packages/manifest.json', 'ProjectSettings/GraphicsSettings.asset', 'ProjectSettings/QualitySettings.asset', 'ProjectSettings/ProjectVersion.txt'];

export const statesHash = () => createHash('sha256').update(INPUTS.map((f) => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n')).join('\0')).digest('hex').slice(0, 16);
export const statesStale = () => !existsSync(SOURCE) || readFileSync(SOURCE, 'utf8').trim() !== statesHash();

// one play traced into `trace`, until the player quits after its frames
async function traced(files, trace) {
  const args = ['-screen-fullscreen', '0', '-screen-width', '1280', '-screen-height', '720', '-logFile', `${trace}.${files.name}.log`, `--glb=${files.level}`,
    `--model=${files.model}`, ...(files.rig ? [`--rig=${files.rig}`] : []), `--package=${files.pkg}`, '--frames=600', `--trace-states=${trace}`];
  const player = launch(PLAYER, args);
  player.ref();
  const code = await new Promise((done) => { const t = setTimeout(() => player.kill(), WAIT); player.on('exit', (c) => { clearTimeout(t); done(c); }); });
  if (code !== 0) throw new Error(`the ${files.name} trace stopped (${code}): ${trace}.${files.name}.log`);
}

export async function recordStates() {
  const shirt = at('../../data/exports/packages/try-shirt/default/'), { glb, rig } = modelFiles(JSON.parse(readFileSync(join(shirt, 'character.json'), 'utf8')).skeleton?.model ?? 'sophie');
  const plays = [{ name: 'archer', ...(await filesOf('archer', 'park')) }, { name: 'cloth', ...(await filesOf('archer', 'park')), model: glb, rig, pkg: shirt }];
  syncRuntime();
  buildPlayer('Aya.Unity.Playtest.Build', PLAYER, join(PROJECT, 'Logs/states-build.log'), '--development');
  const trace = join(PLAYER, '../trace.graphicsstate');
  rmSync(trace, { force: true });
  for (const play of plays) await traced(play, trace);
  if (!JSON.parse(readFileSync(trace, 'utf8')).m_VariantInfoMap?.length) throw new Error(`the players traced no graphics states: ${trace}.*.log`);
  mkdirSync(DIR, { recursive: true });
  copyFileSync(trace, join(DIR, `${API}.bytes`));
  writeFileSync(SOURCE, statesHash());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await recordStates().then(() => console.log(`traced: Store/Resources/AyaStates/${API}.bytes`));
