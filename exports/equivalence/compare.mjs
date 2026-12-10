// node compare.mjs <a.json> <b.json>
import { readFileSync } from 'node:fs';
import { compare } from './compare.js';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const r = compare(a, b);
console.log(JSON.stringify(r));
process.exit(r.equivalent ? 0 : 1);
