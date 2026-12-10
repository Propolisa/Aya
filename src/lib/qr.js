// QR codes (Model 2, byte mode, error correction M) after Nayuki's QR Code generator, drawn as one SVG path.
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];
const bit = (v, i) => ((v >>> i) & 1) === 1;

const rawModules = (v) => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n;
};
const dataCodewords = (v) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[v] * BLOCKS[v];

const gfMul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
function rsDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = gfMul(root, 2)) for (let j = 0; j < degree; j++) { r[j] = gfMul(r[j], root); if (j + 1 < degree) r[j] ^= r[j + 1]; }
  return r;
}
function rsRemainder(data, divisor) {
  const r = divisor.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); divisor.forEach((c, i) => { r[i] ^= gfMul(c, f); }); }
  return r;
}

function codewords(bytes) {
  const v = ECC_PER_BLOCK.findIndex((_, v) => v && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= dataCodewords(v) * 8);
  if (v < 0) throw new Error('too long for a QR code');
  const bits = [], push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(4, 4); push(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => push(b, 8));
  const capacity = dataCodewords(v) * 8;
  push(0, Math.min(4, capacity - bits.length)); push(0, (8 - (bits.length % 8)) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b));
  for (let pad = 0xec; data.length < capacity / 8; pad ^= 0xec ^ 0x11) data.push(pad);
  const count = BLOCKS[v], ecc = ECC_PER_BLOCK[v], raw = Math.floor(rawModules(v) / 8), short = count - (raw % count), shortLen = Math.floor(raw / count);
  const divisor = rsDivisor(ecc), blocks = [];
  for (let i = 0, k = 0; i < count; i++) {
    const d = data.slice(k, (k += shortLen - ecc + (i < short ? 0 : 1)));
    const e = rsRemainder(d, divisor);
    if (i < short) d.push(0);
    blocks.push(d.concat(e));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ecc || j >= short) out.push(b[i]); });
  return { v, out };
}

function penalty(m) {
  const n = m.length, cols = m.map((_, x) => m.map((row) => row[x]));
  let p = 0, dark = 0;
  for (const line of [...m, ...cols]) {
    const s = line.map(Number).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) p += run.length - 2;
    p += 40 * ((s.match(/(?=10111010000|00001011101)/g) ?? []).length);
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    dark += m[y][x];
    if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  }
  return p + 10 * Math.max(0, Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1);
}

// the code's modules, true where dark
export function qrModules(text) {
  const { v, out } = codewords([...new TextEncoder().encode(text)]), n = v * 4 + 17;
  const base = Array.from({ length: n }, () => new Array(n).fill(false)), fixed = base.map((r) => r.map(() => false));
  const set = (m, x, y, dark) => { m[y][x] = dark; fixed[y][x] = true; };
  for (let i = 0; i < n; i++) { set(base, 6, i, i % 2 === 0); set(base, i, 6, i % 2 === 0); }
  const square = (cx, cy, r, dark) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < n && y < n) set(base, x, y, dark(Math.max(Math.abs(dx), Math.abs(dy)))); } };
  [[3, 3], [n - 4, 3], [3, n - 4]].forEach(([x, y]) => square(x, y, 4, (d) => d !== 2 && d !== 4));
  if (v > 1) {
    const a = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + a * 3 + 5) / (a * 4 - 4)) * 2, at = [6];
    for (let p = n - 7; at.length < a; p -= step) at.splice(1, 0, p);
    at.forEach((x, i) => at.forEach((y, j) => { if (!((i === 0 && j === 0) || (i === 0 && j === a - 1) || (i === a - 1 && j === 0))) square(x, y, 2, (d) => d !== 1); }));
  }
  const format = (m, mask) => {
    // error correction M's format bits are 00
    let r = mask;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((mask << 10) | r) ^ 0x5412;
    for (let i = 0; i <= 5; i++) set(m, 8, i, bit(b, i));
    set(m, 8, 7, bit(b, 6)); set(m, 8, 8, bit(b, 7)); set(m, 7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) set(m, 14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) set(m, n - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) set(m, 8, n - 15 + i, bit(b, i));
    set(m, 8, n - 8, true);
  };
  format(base, 0);
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), c = Math.floor(i / 3); set(base, a, c, bit(b, i)); set(base, c, a, bit(b, i)); }
  }
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - k : k;
      if (!fixed[y][x] && i < out.length * 8) { base[y][x] = bit(out[i >>> 3], 7 - (i & 7)); i++; }
    }
  }
  const masked = MASKS.map((f, mask) => {
    const m = base.map((row, y) => row.map((d, x) => (fixed[y][x] ? d : d !== (f(x, y) === 0))));
    format(m, mask);
    return m;
  });
  return masked.reduce((best, m) => (penalty(m) < penalty(best) ? m : best));
}

// an SVG path of the dark modules, one unit each, inside a 4-module quiet zone; size is the viewBox's width
export function qrPath(text) {
  const m = qrModules(text), d = [];
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d.push(`M${x + 4} ${y + 4}h1v1h-1z`); }));
  return { d: d.join(''), size: m.length + 8 };
}
