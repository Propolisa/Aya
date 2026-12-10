// Moving an Aya folder's data/ from one place to another (a browser's storage into a dev server's checkout): what the
// moved files are grouped into, and the receipt both sides compute from the files' hashes, so the browser can know its
// files arrived whole before it lets them go. Shared by aya-export.js (the browser) and server/import.js.
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const MANIFEST = 'aya-folder.json';
// (data/cache is worked out again wherever Aya runs, so it never moves)
export const LEFT_OUT = /^cache(\/|$)/;

// a relative path that stays inside the folder it names a file of
export const safePath = (path) => typeof path === 'string' && !!path && !path.startsWith('/') && !/^[a-z]:/i.test(path) && path.split('/').every((p) => p && p !== '.' && p !== '..' && !p.includes('\\'));

// the item a file under data/ moves as, what a person chooses for: the working project and each project whole, a clip
// set whole, Global's datablocks, media and exports one file each
export function unitOf(path) {
  const [area, first] = path.split('/');
  if (area === 'project') return { id: 'project', kind: 'working', label: 'This browser\'s project' };
  if (area === 'projects') return { id: `projects/${first}`, kind: 'project', label: `Project ${first}` };
  if (area === 'mocap') return { id: `mocap/${first}`, kind: 'set', label: `Clip set ${first}` };
  return { id: path, kind: 'file', label: path };
}

// the receipt of a set of files ({ path, size, sha1 } each): the same files give the same receipt wherever it is worked out
export const receiptOf = (files) => bytesToHex(sha1(utf8ToBytes([...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => `${f.path} ${f.size} ${f.sha1}`).join('\n')))).slice(0, 10);
export const hasher = () => sha1.create();
export { bytesToHex };
