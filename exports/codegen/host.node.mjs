// The generator's host in Node: the repository's files on disk (host.js). Importing it installs it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useHost } from './host.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
useHost({ root: ROOT, path: { dirname, resolve, relative }, read: (file) => readFileSync(file, 'utf8'), exists: existsSync,
  hash: (text) => createHash('sha1').update(text).digest('hex') });
