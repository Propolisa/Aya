// The packages the timing tools play (exports/equivalence/packages.js; `--packages=hello,default` picks some), each
// with its folder as the C# harness takes it, and the command line's arguments that are not flags.
import { resolve } from 'node:path';
import { ROOT } from './host.node.mjs';
import { pickedPackages } from '../equivalence/packages.js';

export const packages = pickedPackages().map((p) => ({ ...p, dir: resolve(ROOT, 'data/exports/packages', p.dir) + '/' }));
export const plainArgs = () => process.argv.slice(2).filter((a) => !a.startsWith('--'));
