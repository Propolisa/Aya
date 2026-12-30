// The store's kernels for the engines' GPUs, from the WGSL the kernel compiler makes (kernels.wgsl.js, and the draw
// prep's draw.wgsl.js, as a texture for Godot): each kernel
// as HLSL for a Unity .compute (Tint, the WGSL compiler Chrome runs) and as SPIR-V for Godot's RenderingDevice (Naga).
// Tint is a pinned Dawn release, fetched into .tools/tint and checked by its hash; Naga (wgpu's) is built at its pinned
// version by cargo. USE picks one for each target (or AYA_STORE_HLSL / AYA_STORE_SPIRV=tint|naga). The engines' runners
// call kernels(), which builds again only when the WGSL or a compiler has changed.
// node exports/store/build.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { STORE_WGSL } from '../../src/geometry/cloth/avbd/kernels.wgsl.js';
import { KERNELS } from '../../src/geometry/cloth/avbd/stages.js';
import { DRAW_WGSL, DRAW_TEXTURE_WGSL } from '../../src/geometry/cloth/avbd/draw.wgsl.js';
import { DRAW_KERNELS } from '../../src/geometry/cloth/avbd/draw-layout.js';
import { sdfHostWgsl } from './sdf-host.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const DAWN = {
  tag: 'v20261211.183201',
  asset: 'Dawn-bc30df8a89b76d564b9574ec643d438cff5c5da0-windows-latest-Release.tar.gz',
  sha256: '6095f634d7e5e43a93da3a82714e7c8bbb0c6ba78a559cf039b3c89a6d52628a',
};
export const NAGA = '31.0.1';
/** The compiler for each target. */
// (Naga's SPIR-V: Tint decorates read_write storage buffers Coherent, whose loads skip L1 on NVIDIA, 2x slower in Godot)
export const USE = { hlsl: process.env.AYA_STORE_HLSL ?? 'tint', spirv: process.env.AYA_STORE_SPIRV ?? 'naga' };
const TOOLS = at(`../../.tools/tint/${DAWN.tag}/`), TINT = join(TOOLS, 'tint.exe');
const RUST = at('../../.tools/rust/'), NAGA_EXE = at(`../../.tools/naga/${NAGA}/bin/naga.exe`);
export const UNITY_KERNELS = at('../unity/Assets/Aya/Store/Resources/AyaStore/'), GODOT_KERNELS = at('../godot/addons/aya/store/kernels/');

/** The pinned tint.exe, fetched and checked once. */
export function tint() {
  if (existsSync(TINT)) return TINT;
  mkdirSync(TOOLS, { recursive: true });
  const archive = join(TOOLS, DAWN.asset);
  execFileSync('curl', ['-sSfL', '-o', archive, `https://github.com/google/dawn/releases/download/${DAWN.tag}/${DAWN.asset}`], { stdio: 'inherit' });
  const sum = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (sum !== DAWN.sha256) throw new Error(`${DAWN.asset}: sha256 ${sum}, not ${DAWN.sha256}`);
  execFileSync('tar', ['xzf', DAWN.asset, '--strip-components=2', `${DAWN.asset.replace('.tar.gz', '')}/bin/tint.exe`], { cwd: TOOLS });
  rmSync(archive);
  writeFileSync(join(TOOLS, 'VERSION'), `Dawn ${DAWN.tag} (${DAWN.asset}), sha256 ${DAWN.sha256}\n`);
  return TINT;
}

/** naga.exe at NAGA, built once by a rustup-installed cargo in .tools/rust. */
export function naga() {
  if (existsSync(NAGA_EXE)) return NAGA_EXE;
  const env = { ...process.env, RUSTUP_HOME: join(RUST, 'rustup'), CARGO_HOME: join(RUST, 'cargo') }, cargo = join(RUST, 'cargo/bin/cargo.exe');
  if (!existsSync(cargo)) {
    mkdirSync(RUST, { recursive: true });
    execFileSync('curl', ['-sSfL', '-o', join(RUST, 'rustup-init.exe'), 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe'], { stdio: 'inherit' });
    execFileSync(join(RUST, 'rustup-init.exe'), ['-y', '--profile', 'minimal', '--no-modify-path'], { env, stdio: 'inherit' });
  }
  execFileSync(cargo, ['install', 'naga-cli', '--version', NAGA, '--locked', '--root', at(`../../.tools/naga/${NAGA}/`)], { env, stdio: 'inherit' });
  return NAGA_EXE;
}

// each kernel compiled alone, robustness off as native code has none (Tint's flag; Naga's default is unchecked)
function compile(compiler, format, source, kernel, out) {
  const wgsl = join(TOOLS, 'store.wgsl');
  writeFileSync(wgsl, source);
  const args = compiler === 'naga' ? [wgsl, out, '--entry-point', kernel, '--compact', ...(format === 'hlsl' ? ['--shader-model', '50'] : [])]
    : ['--format', format === 'hlsl' ? 'hlsl-fxc' : format, '--ep', kernel, '--disable-robustness', 'true', '-o', out, wgsl];
  execFileSync(compiler === 'naga' ? naga() : tint(), args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

const wordsOf = (bytes) => new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

// each instruction of a SPIR-V module: its opcode and words
function* instructions(words) {
  for (let k = 5; k < words.length; k += words[k] >>> 16) yield [words[k] & 0xffff, words.subarray(k, k + (words[k] >>> 16))];
}

// the bindings a kernel's SPIR-V uses (OpDecorate ... Binding n)
const bindingsOf = (words) => [...instructions(words)].filter(([op, w]) => op === 71 && w[2] === 33).map(([, w]) => w[3]).sort();

// SPIR-V's entry point named main, as Godot's RenderingDevice calls every stage (Tint and Naga keep the kernel's name)
function entryMain(words) {
  const out = [...words.slice(0, 5)];
  for (let k = 5; k < words.length;) {
    const count = words[k] >>> 16, op = words[k] & 0xffff;
    if (op !== 15) { out.push(...words.slice(k, k + count)); k += count; continue; }
    let end = k + 3;
    while (words[end] >>> 24) end++;
    const name = [0x6e69616d, 0], rest = words.slice(end + 1, k + count);
    out.push(((3 + name.length + rest.length) << 16) | 15, words[k + 1], words[k + 2], ...name, ...rest);
    k += count;
  }
  return new Uint8Array(Uint32Array.from(out).buffer);
}

function fresh(dir) {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (!f.endsWith('.meta')) rmSync(join(dir, f));
}

// (Unity's copy of a span of one store's floats into another, as a store made again keeps its sets' points: WebGPU and
// Godot copy buffer ranges directly)
const KEEP_HLSL = `#pragma kernel keep
ByteAddressBuffer From;
RWByteAddressBuffer To;
uint Src, Dst, Count;
[numthreads(64, 1, 1)]
void keep(uint3 id : SV_DispatchThreadID)
{
  if (id.x < Count) To.Store(4 * (Dst + id.x), From.Load(4 * (Src + id.x)));
}
`;

// (each set of kernels: its WGSL for Unity's HLSL and for Godot's SPIR-V, and the generated file naming its sources;
// the store's with the SDF interpreter for any collider's program)
const STORE = `${STORE_WGSL}\n${sdfHostWgsl()}`;
const SETS = [
  { file: 'kernels.wgsl.js', sources: 'sources.txt', hlsl: STORE, spirv: STORE, kernels: KERNELS },
  { file: 'draw.wgsl.js', sources: 'draw-sources.txt', hlsl: DRAW_WGSL, spirv: DRAW_TEXTURE_WGSL, kernels: DRAW_KERNELS },
];

export function build() {
  fresh(UNITY_KERNELS);
  fresh(GODOT_KERNELS);
  // (each kernel's SPIR-V binds only the buffers it reads, which a RenderingDevice's uniform set must match)
  const bindings = {}, by = (compiler) => (compiler === 'naga' ? `Naga ${NAGA}` : `Tint (Dawn ${DAWN.tag})`);
  let cbuffers;
  for (const set of SETS) {
    for (const kernel of set.kernels) {
      const hlsl = join(UNITY_KERNELS, `${kernel}.hlsl`);
      compile(USE.hlsl, 'hlsl', set.hlsl, kernel, hlsl);
      const code = readFileSync(hlsl, 'utf8');
      cbuffers ??= [...code.matchAll(/cbuffer (\w+) : register\(b(\d)\)/g)].reduce((o, m) => ({ ...o, [m[2]]: m[1] }), {});
      writeFileSync(join(UNITY_KERNELS, `${kernel}.compute`), `// Generated by exports/store/build.mjs from ${set.file} with ${by(USE.hlsl)}: do not edit.\n#pragma kernel ${kernel}\n${code}`);
      rmSync(hlsl);
      const spv = join(GODOT_KERNELS, `${kernel}.spv`);
      compile(USE.spirv, 'spirv', set.spirv, kernel, spv);
      const words = wordsOf(readFileSync(spv));
      writeFileSync(spv, entryMain(words));
      bindings[kernel] = bindingsOf(words);
    }
    const sources = /Sources ([0-9a-f]+)/.exec(readFileSync(at(`../../src/geometry/cloth/avbd/${set.file}`), 'utf8'))?.[1] ?? '';
    for (const dir of [GODOT_KERNELS, UNITY_KERNELS]) writeFileSync(join(dir, set.sources), sources);
  }
  for (const dir of [GODOT_KERNELS, UNITY_KERNELS]) {
    writeFileSync(join(dir, 'bindings.json'), JSON.stringify(bindings));
    writeFileSync(join(dir, 'source'), stamp());
  }
  writeFileSync(join(UNITY_KERNELS, 'cbuffers.json'), JSON.stringify(cbuffers));
  writeFileSync(join(UNITY_KERNELS, 'keep.compute'), `// Generated by exports/store/build.mjs: do not edit.\n${KEEP_HLSL}`);
  return SETS.flatMap((s) => s.kernels);
}

const stamp = () => createHash('sha256').update(`${DAWN.tag} ${NAGA} ${USE.hlsl} ${USE.spirv}\n${SETS.map((s) => s.hlsl + s.spirv).join('\n')}${KEEP_HLSL}`).digest('hex');
const built = (dir) => existsSync(join(dir, 'source')) && readFileSync(join(dir, 'source'), 'utf8') === stamp();

/** The engines' kernels, built when stale. */
export function kernels() {
  if (!built(GODOT_KERNELS) || !built(UNITY_KERNELS)) build();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`${build().length} kernels: HLSL by ${USE.hlsl}, SPIR-V by ${USE.spirv}`);
