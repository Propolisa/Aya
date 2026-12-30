// The colliders' programs on an engine: the SDF core's interpreter for every op a collider may hold (SDF_OPS), in C#
// for the runtime's native store kernels (exports/runtime/shims/sdf-host.cs.js, which the generator compiles beside
// them) and in WGSL for its GPU kernels (build.mjs). node exports/store/sdf-host.mjs writes the C#.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATALOGUE } from '@propolisa/sdf/catalogue.js';
import { programOps } from '@propolisa/sdf/program.js';
import { cs } from '@propolisa/sdf/dialect/cs.js';
import { LIBRARY as csLibrary } from '@propolisa/sdf/gen/library.cs.js';
import { wgsl } from '@propolisa/sdf/dialect/wgsl.js';
import { LIBRARY as wgslLibrary } from '@propolisa/sdf/gen/library.wgsl.js';
import { interpreter } from '@propolisa/sdf/shader.js';
import { sdfColliders } from '../../src/geometry/cloth/avbd/sdf.js';

export const SDF_OPS = new Set(programOps(Object.keys(CATALOGUE).filter((op) => CATALOGUE[op].safe)));
export const SDF_CS_FILE = fileURLToPath(new URL('../runtime/shims/sdf-host.cs.js', import.meta.url));
/** The C# the runtime is generated with, as the file holds it. */
export const sdfHostCs = () =>
  `// Generated from the SDF core by exports/store/sdf-host.mjs: do not edit.\nexport const SDF_HOST_CS = ${JSON.stringify(sdfColliders({ interpreter, cs, csLibrary }).cs(SDF_OPS))};\n`;
/** The WGSL the engines' GPU kernels take after the store's: the interpreter, as they are built before any program. */
export const sdfHostWgsl = () => sdfColliders({ interpreter, wgsl, wgslLibrary }).wgsl([[0, { ops: SDF_OPS, structure: '' }]]);

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(SDF_CS_FILE, sdfHostCs());
