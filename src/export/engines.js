// The engines a project exports to, and an export's settings. Each engine puts its code (the runtime and Aya's glue
// for it) and the Characters' packages in folders of the game's project, and what it needs set up beside them. An engine's
// play is the game a Ready to play export writes around them: files(s, project, ids, model) and the steps that run it.
import { z } from 'zod';
import { babylonGame } from './babylon-game.js';
import { godotGame } from './godot-game.js';
import { unityGame, UNITY_VERSION } from './unity-game.js';

export const ENGINES = {
  godot: { label: 'Godot', language: 'C#', generated: true, code: 'addons/aya', packages: 'aya',
    use: (s, id) => `Add an AyaCharacter3D node and set its Package to res://${s.packages}/${id}.`,
    setup: [{ path: 'Directory.Build.props', make: unsafeBlocks }],
    steps: ['Build the C# project (Godot\'s Build button, or dotnet build).'],
    play: { files: godotGame, steps: ['Open the folder in Godot 4.7 (.NET)', 'Build, then Play'] } },
  unity: { label: 'Unity', language: 'C#', generated: true, code: 'Assets/Aya', packages: 'Assets/StreamingAssets/Aya',
    use: (s, id) => `Add an AyaCharacter component and set its Package to ${`${s.packages}/`.replace(/^Assets\/StreamingAssets\//, '')}${id}.`,
    steps: ['Open the project: Aya adds glTFast and the Input System packages it needs (Assets/Aya/Setup).'],
    play: { files: unityGame, steps: [`Open the folder in Unity ${UNITY_VERSION}`, 'Press Play'] } },
  babylon: { label: 'Babylon.js', language: 'JavaScript', generated: false, code: 'src/aya', packages: 'public/aya',
    use: (s, id) => `import { AyaCharacter, GameCharacter } from '${s.code}/aya-runtime.js', then new AyaCharacter(scene, loaded, await GameCharacter.load('${`/${s.packages}`.replace(/^\/public/, '')}/${id}/')) with loaded the model's ImportMeshAsync result.`,
    steps: ['Install babylonjs and babylonjs-loaders, which aya-runtime.js imports.'],
    play: { files: babylonGame, steps: ['npm install', 'npm run dev, then open the address it prints'] } },
};
export const ENGINE_IDS = Object.keys(ENGINES);
// the played Character's glTF, beside its package
export const PLAY_MODEL = 'character.glb';

export const Settings = z.object({
  engine: z.enum(ENGINE_IDS).meta({ description: 'The engine the game is made in' }),
  characters: z.array(z.string()).default([]).meta({ description: 'The Characters to export, by id; every one when none' }),
  code: z.string().default('').meta({ description: 'Where the runtime and Aya\'s code for the engine go in the game\'s project; the engine\'s usual folder when empty' }),
  packages: z.string().default('').meta({ description: 'Where the Characters\' packages go in the game\'s project; the engine\'s usual folder when empty' }),
  ready: z.enum(['import', 'play']).default('import').meta({ description: 'What the export makes of the game\'s project', names: { import: 'Ready to import', play: 'Ready to play' },
    descriptions: { import: 'The code and packages, for a game that exists', play: 'A game around them too, that plays the first Character: its steps are in AYA-EXPORT.md' } }),
  backend: z.enum(['webgl2', 'webgpu', 'auto']).default('webgl2').meta({ description: 'What a Babylon.js game made Ready to play draws with', names: { webgl2: 'WebGL 2', webgpu: 'WebGPU', auto: 'Auto' },
    descriptions: { webgl2: 'Every browser has it', webgpu: 'WebGPU, saying so in the console where the browser has none and it draws with WebGL 2', auto: 'WebGPU where the browser has it, else WebGL 2' } }),
  runtime: z.boolean().default(true).meta({ description: 'Write the runtime and Aya\'s code too; off writes only the packages, as a game already set up needs' }),
});

// settings with each empty folder the engine's own, as paths below the game's project
export function settled(settings) {
  const s = Settings.parse(settings), e = ENGINES[s.engine], folder = (p, d) => (p || d).replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
  return { ...s, code: folder(s.code, e.code), packages: folder(s.packages, e.packages) };
}

// Directory.Build.props with unsafe code allowed, as Godot's C# project needs for Aya's scene queries: made, or added to one
function unsafeBlocks(text) {
  if (text?.includes('<AllowUnsafeBlocks>true</AllowUnsafeBlocks>')) return null;
  const group = '  <PropertyGroup>\n    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>\n  </PropertyGroup>\n';
  return text?.includes('</Project>') ? text.replace('</Project>', `${group}</Project>`) : `<Project>\n  <!-- Aya's runtime reads the scene through unsafe code -->\n${group}</Project>\n`;
}

const numbered = (title, steps) => [`## ${title}`, '', ...steps.map((step, k) => `${k + 1}. ${step}`), ''];

// AYA-EXPORT.md beside the code: what was exported, how a game plays a Character and what is left to do
export function readme(s, project, ids, warnings) {
  const e = ENGINES[s.engine], played = s.ready === 'play' && e.play;
  return [`# Aya export: ${project} for ${e.label}`, '',
    `Exported by Aya. Export again to update: only changed files are written, and files Aya wrote before that are no longer part of the export are removed (.aya-export.json lists them).`, '',
    '## Contents', '', `- \`${s.code}\`: ${s.runtime ? `Aya's runtime${e.generated ? ' as C#, generated with the project\'s scripts,' : ''} and its ${e.label} code` : 'not written in this export'}`,
    `- \`${s.packages}/<character>\`: each Character's package (character.json, model.bin, manifest.json, CREDITS.txt, prompts/), and model.glb where its Body has a build of its own: draw it with that file`,
    ...(played ? [`- ${Object.keys(e.play.files(s, project, ids, PLAY_MODEL)).map((p) => `\`${p}\``).join(', ')}: a game playing ${ids[0]}, drawn as \`${s.packages}/${ids[0]}/${PLAY_MODEL}\``] : []), '',
    '## Characters', '', ...ids.map((id) => `- ${id}: ${e.use(s, id)}`), '',
    '## Clips by name', '', `${e.generated ? 'PlayClip("name") and StopClip("name") on the component' : "character.playClip('name') and character.stopClip('name') on the GameCharacter"} play a Character's Game Clips over what it does, on the parts each Clip moves.`, '',
    ...(played ? numbered('Play it', e.play.steps) : numbered('Set up', e.steps)),
    ...(warnings.length ? ['## Warnings', '', ...warnings.map((w) => `- ${w}`), ''] : [])].join('\n');
}
