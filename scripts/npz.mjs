// Reads NumPy's .npz: each array's name to a function giving { shape, data }.
import { readFileSync } from 'node:fs'; import { inflateRawSync } from 'node:zlib';

const NUMBERS = { '<f4': Float32Array, '<f8': Float64Array, '<i4': Int32Array, '<i8': BigInt64Array, '|b1': Uint8Array, '|u1': Uint8Array };
function array(bytes) {
  const long = bytes[6] > 1, at = long ? 12 : 10, size = long ? bytes.readUInt32LE(8) : bytes.readUInt16LE(8), head = bytes.toString('latin1', at, at + size), shape = head.match(/'shape': \(([^)]*)\)/)[1].split(',').filter((s) => s.trim()).map(Number), type = head.match(/'descr': '([^']*)'/)[1], body = bytes.subarray(at + size), buffer = body.buffer.slice(body.byteOffset, body.byteOffset + body.length);
  if (NUMBERS[type]) return { shape, data: new NUMBERS[type](buffer) };
  if (!type.startsWith('<U')) throw new Error(`npz: ${type} arrays are not read`);
  const wide = +type.slice(2), codes = new Uint32Array(buffer); return { shape, data: Array.from({ length: codes.length / wide }, (_, i) => String.fromCodePoint(...codes.subarray(i * wide, (i + 1) * wide)).replaceAll('\0', '')) };
}
export function npz(file) {
  const b = readFileSync(file), out = {}; let end = b.length - 22; while (b.readUInt32LE(end) !== 0x06054b50) end--; let at = b.readUInt32LE(end + 16);
  for (let left = b.readUInt16LE(end + 10); left > 0; left--) {
    const packed = b.readUInt16LE(at + 10) !== 0, size = b.readUInt32LE(at + 20), [name, extra, note] = [28, 30, 32].map((o) => b.readUInt16LE(at + o)), from = b.readUInt32LE(at + 42), start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    out[b.toString('utf8', at + 46, at + 46 + name).replace(/\.npy$/, '')] = () => { const raw = b.subarray(start, start + size); return array(packed ? inflateRawSync(raw) : Buffer.from(raw)); }; at += 46 + name + extra + note;
  }
  return out;
}
