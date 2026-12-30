// Aya as a scene for the SDF Editor: her own proportions, tuned as asked (src/geometry/aya). To open one there, import the
// file. node scripts/aya-scene.mjs <out.json> [--detail full|medium|low] [--height 1.7] [--controls '{"head":2}']
import { writeFileSync } from 'node:fs';
import { CONTROLS, ownBody } from '../src/geometry/aya/index.js';

const args = process.argv.slice(2), option = (name, none) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : none), out = args[0];
if (!out || out.startsWith('--')) { console.log(`node scripts/aya-scene.mjs <out.json> [--detail full|medium|low] [--height 1.7] [--controls '{"head":2}']\ncontrols, -2 to 4: ${Object.keys(CONTROLS).join(', ')}`); process.exit(1); }
const controls = JSON.parse(option('controls', '{}')), unknown = Object.keys(controls).filter((k) => !CONTROLS[k]);
if (unknown.length) throw new Error(`no such control: ${unknown.join(', ')}`);
const { scene } = ownBody({ detail: option('detail', 'full'), height: Number(option('height', 1.7)), controls });
writeFileSync(out, JSON.stringify(scene, null, 1));
console.log(`${out}: Aya, ${JSON.stringify(scene).split('sdRoundCone').length - 1} shapes`);
