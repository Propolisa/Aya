// Where the dev server and tools keep things on disk: everything made or downloaded lives under data/.
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
export const ROOT = at(''), DATA = at('data/'), CACHE = at('data/cache/');
export const EXPORTS = process.env.EXPORTS ?? at('data/exports/');
