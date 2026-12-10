// The keys training keeps results under: what made them (source bytes, settings) and the declared versions of the
// stages they went through (training/versions.js), never a hash of code.
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { versionOf } from '../versions.js';

const bytesOf = (p) => (p instanceof Uint8Array ? p : utf8ToBytes(typeof p === 'string' ? p : JSON.stringify(p)));
// (strings as UTF-8, bytes as they are, anything else as its JSON)
export const sha = (...parts) => { const h = sha1.create(); for (const p of parts) h.update(bytesOf(p)); return bytesToHex(h.digest()).slice(0, 20); };
export const hashBytes = (bytes) => bytesToHex(sha1(bytes));
// a compiled clip: its file's bytes, its cut, its set's props file, the compile version its set is at, and when its
// source checks' decision is applied (`clean`), their version and its owner's decision; a mirrored twin apart
export const compileKey = (set, source, cut, props, clean = '', mirrored = false) => sha('compile', versionOf('compile', set), source, cut ?? '', props ?? '', clean, ...(mirrored ? ['mirrored'] : []));
