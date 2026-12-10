// The training set dataset.mjs writes, read back: each array by name, records with their ranges `width` floats a row
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readDataset(file = join(dirname(fileURLToPath(import.meta.url)), 'out/cycles')) {
  const info = JSON.parse(readFileSync(`${file}.json`, 'utf8')), bytes = readFileSync(`${file}.bin`), all = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const arrays = Object.fromEntries(Object.entries(info.shapes).map(([name, { offset, length }]) => [name, all.subarray(offset, offset + length)]));
  return { ...info, ...arrays, width: info.record + info.ranges, folds: Array.from(arrays.folds) };
}
