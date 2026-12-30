// The generator's host in Node: the repository's files on disk (host.js). Importing it installs it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useHost } from './host.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const diskHost = { root: ROOT, path: { dirname, resolve, relative }, read: (file) => readFileSync(file, 'utf8'), exists: existsSync,
  hash: (text) => createHash('sha1').update(text).digest('hex') };
useHost(diskHost);
// the files on disk with others laid over them, by path from the repository's root
export const overlaidHost = (files) => {
  const over = new Map(Object.entries(files).map(([path, text]) => [resolve(ROOT, path), text]));
  return { ...diskHost, read: (file) => over.get(resolve(file)) ?? diskHost.read(file), exists: (file) => over.has(resolve(file)) || existsSync(file) };
};
