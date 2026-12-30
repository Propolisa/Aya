// node exports/api/generate.mjs: the game API from spec.js, aya-runtime.d.ts for Babylon and JS and Api.g.cs for Godot
// and Unity (C# views over the runtime's values: a field read when asked, nothing copied per frame).
// node exports/api/generate.mjs <package folder> <Name> [<out folder>]: a package's own names as constants, Name.g.cs
// and name.d.ts (its actions, inputs, outputs, styles, rules and HUD labels).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { metaOf } from '../../src/core/lazy.js';
import { contracts, typedefs, character, player, functions } from './spec.js';
import { packageNames } from './names.js';
import { GAME_SKELETON } from '../../src/motion/bones.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
const pascal = (s) => words(s).map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/^(\d)/, '_$1');
const camel = (s) => { const p = pascal(s); return p[0].toLowerCase() + p.slice(1); };
const describe = (s) => metaOf(s)?.description ?? '';
const tsDoc = (text, pad = '') => (text ? `${pad}/** ${text.replace(/\*\//g, '*\\/')} */\n` : '');
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const csDoc = (text, pad = '') => (text ? `${pad}/// <summary>${xml(text)}</summary>\n` : '');

// ---- zod, unwrapped: its core and whether it may be left out
const WRAPS = new Set(['optional', 'nullable', 'default', 'prefault', 'catch', 'readonly']);
function unwrap(s) {
  let optional = false, nullable = false;
  while (WRAPS.has(s.def.type)) { if (s.def.type === 'nullable') nullable = true; else if (s.def.type !== 'readonly') optional = true; s = s.def.innerType; }
  return { s, optional, nullable };
}
const named = new Map(Object.entries(contracts).map(([name, s]) => [s, name]));
const nameOf = (s) => named.get(s) ?? named.get(unwrap(s).s);
const numbers = (s, n) => s.def.type === 'tuple' && s.def.items.length === n && s.def.items.every((x) => unwrap(x).s.def.type === 'number');

// ---- TypeScript
// a project's own names narrow these fields (Names, generated per package)
const NARROW = { 'Intent.action': "N['actions']", 'Intent.offer': "N['rules']", 'Intent.style': "Partial<Record<N['styles'], number>>",
  'Intent.inputs': "Partial<N['inputs']>", 'Intent.actions': "Partial<Record<N['actions'], number>>", 'Event.name': "N['outputs']",
  'Event.rule': "N['rules']", 'Frame.prompts': "Partial<Record<N['actions'], string>>", 'Frame.hud': "Partial<Record<N['hud'], string>>",
  'Offer.rule': "N['rules']", 'Offer.button': "N['actions']", 'CharacterState.rule': "N['rules']", 'ControlRow.action': "N['actions']",
  Actions: "Partial<Record<N['actions'], number | [number, number]>>" };
const generic = new Set(Object.keys(NARROW).map((k) => k.split('.')[0]));
// (a contract holding a narrowed one is generic too)
const holds = (s, seen = new Set()) => { const { s: c } = unwrap(s); if (seen.has(c)) return false; seen.add(c); const n = nameOf(c); if (n && generic.has(n)) return true;
  return Object.values(c.def.shape ?? {}).some((x) => holds(x, seen)) || [c.def.element, c.def.valueType, ...(c.def.items ?? []), ...(c.def.options ?? [])].some((x) => x && holds(x, seen)); };
for (const [name, s] of Object.entries(contracts)) if (Object.values(s.shape ?? {}).some((x) => holds(x))) generic.add(name);
const ref = (name) => (generic.has(name) ? `${name}<N>` : name);

function ts(s, owner, top = true) {
  const { s: c, nullable } = unwrap(s), t = c.def.type, name = nameOf(c);
  const type = name && !top ? ref(name) : t === 'string' ? 'string' : t === 'number' ? 'number' : t === 'boolean' ? 'boolean'
    : t === 'literal' ? JSON.stringify(c.def.values[0]) : t === 'enum' ? c.options.map((v) => JSON.stringify(v)).join(' | ')
    : t === 'array' ? `${paren(ts(c.def.element, owner, false))}[]` : t === 'record' ? `Record<string, ${ts(c.def.valueType, owner, false)}>`
    : numbers(c, 2) ? 'Ground' : numbers(c, 3) ? 'Vec3' : numbers(c, 4) ? 'Quat' : t === 'tuple' ? `[${c.def.items.map((x) => ts(x, owner, false)).join(', ')}]`
    : t === 'union' ? c.def.options.map((x) => ts(x, owner, false)).join(' | ') : t === 'custom' ? 'Float32Array'
    : t === 'object' ? `{\n${fields(c, owner, '  ')}}` : 'unknown';
  return nullable ? `${type} | null` : type;
}
const paren = (t) => (/[|&]/.test(t) ? `(${t})` : t);
const fields = (c, owner, pad = '') => Object.entries(c.shape).map(([key, f]) => {
  const { optional } = unwrap(f), text = NARROW[`${owner}.${key}`] ?? ts(f, `${owner}.${key}`, false);
  return `${tsDoc(describe(f), `${pad}  `)}${pad}  ${key}${optional ? '?' : ''}: ${text};\n`;
}).join('');

const TS_TOKENS = { Ground: 'Ground', Vec3: 'Vec3', Float32Array: 'Float32Array', World: 'World', Package: 'Package', Devices: 'Device[]', Part: 'Part', number: 'number', string: 'string', boolean: 'boolean', void: 'void', unknown: 'unknown' };
function tsToken(token) {
  let m;
  if ((m = token.match(/^Promise<(.+)>$/))) return `Promise<${tsToken(m[1])}>`;
  if ((m = token.match(/^Record<(.+)>$/))) return `Record<string, ${tsToken(m[1])}>`;
  if (token.endsWith('[]')) return `${tsToken(token.slice(0, -2))}[]`;
  if (token.endsWith('?')) return `${tsToken(token.slice(0, -1))} | null`;
  return TS_TOKENS[token] ?? ([character.name, player.name].includes(token) ? `${token}<N>` : contracts[token] ? ref(token) : token);
}
const tsArgs = (args) => args.map(([n, t]) => `${n}${t.endsWith('?') ? '?' : ''}: ${tsToken(t.replace(/\?$/, ''))}${t.endsWith('?') ? ' | null' : ''}`).join(', ');
const argDocs = (args, pad) => args.filter(([, , d]) => d).map(([n, , d]) => `${pad} * @param ${n} ${d}\n`).join('');
const memberDoc = (m, pad) => (m.args?.some(([, , d]) => d) ? `${pad}/**\n${pad} * ${m.describe}\n${argDocs(m.args, pad)}${pad} */\n` : tsDoc(m.describe, pad));
const tsMembers = (cls) => [...cls.methods.map((m) => `${memberDoc(m, '  ')}  ${m.name}(${tsArgs(m.args)}): ${tsToken(m.returns)};\n`),
  ...cls.properties.map((p) => `${tsDoc(p.describe, '  ')}  readonly ${p.name}: ${tsToken(p.type)};\n`)].join('');

function typedefText(name) {
  const src = readFileSync(at('../../src/motion/contracts.js'), 'utf8').replace(/\r\n/g, '\n');
  const m = src.match(new RegExp(`/\\*\\*((?:(?!\\*/)[\\s\\S])*?)@typedef \\{((?:(?!\\*/)[\\s\\S])*?)\\} ${name} \\*/`));
  if (!m) throw new Error(`no typedef ${name} in contracts.js`);
  const strip = (s) => s.split('\n').map((l) => l.replace(/^\s*\*\s?/, '')).join(' ').replace(/\s+/g, ' ').trim();
  const body = m[2].split('\n').map((l) => l.replace(/^\s*\*/, '')).join('\n').trim();
  return `${tsDoc(strip(m[1]))}export type ${name} = ${body.replace(/\bFrame\b/g, 'Placement')};\n`;
}

function typescript() {
  const names = `/** A project's own names, as generate.mjs writes them for a package: each one's ids, and its inputs' values */
export interface Names {
  actions: string;
  inputs: Record<string, number | Vec3>;
  outputs: string;
  styles: string;
  rules: string;
  hud: string;
}
`;
  const out = [`// Generated by exports/api/generate.mjs from src/motion/contracts.js and exports/api/spec.js: edit those, not this file.
import type * as BABYLON from 'babylonjs';

/** A point or direction [x, y, z], m */
export type Vec3 = [number, number, number];
/** A turn [w, x, y, z] */
export type Quat = [number, number, number, number];
/** A ground point or velocity [x, z] */
export type Ground = [number, number];
/** Where a thing is: its place and its turn [w, x, y, z] */
export type Placement = { at: Vec3; turn: Quat };
/** A package's files as read (readPackage): its manifest, its data and its model */
export interface Package { manifest: { version: number } & Record<string, unknown>; data: Record<string, unknown>; model: Record<string, unknown> }
/** A part of Aya's skeleton, as every Character plays it, or a model's own bone name */
export type Part = ${GAME_SKELETON.names.map((n) => JSON.stringify(n)).join(' | ')} | (string & {});
/** An input device as a Player reads it once a frame: a press log's frame (pressLog) */
export interface Device { id: string; kind: 'keyboard' | 'gamepad' | 'touch' | (string & {}); frame: { value(path: string): number | [number, number]; presses(path: string): number; repeats(path: string): number } }
`, names];
  for (const [name, s] of Object.entries(contracts)) {
    const params = generic.has(name) ? '<N extends Names = Names>' : '';
    out.push(s.shape ? `${tsDoc(describe(s))}export interface ${name}${params} {\n${fields(s, name)}}\n` : `${tsDoc(describe(s))}export type ${name}${params} = ${NARROW[name] ?? ts(s, name)};\n`);
  }
  for (const t of typedefs) out.push(typedefText(t));
  const events = character.events.map((e) => `${tsDoc(e.describe, '  ')}  ${e.name}: ${tsToken(e.type)};\n`).join('');
  out.push(`/** The kinds ${character.name} on() takes and what each hands */\nexport interface ${character.name}Events<N extends Names = Names> {\n${events}}\n`);
  const statics = character.statics.map((m) => `${memberDoc(m, '  ')}  static ${m.name}<N extends Names = Names>(${tsArgs(m.args)}): ${tsToken(m.returns)};\n`);
  out.push(`${tsDoc(character.describe)}export class ${character.name}<N extends Names = Names> {
  constructor(pkg: Package, place?: Place);
${statics.join('')}${tsMembers(character)}  /** Listens for a kind; answers the function that stops it */
  on<K extends keyof ${character.name}Events<N>>(kind: K, fn: (e: ${character.name}Events<N>[K]) => void): () => void;
}
`);
  out.push(`${tsDoc(player.describe)}export interface ${player.name}<N extends Names = Names> {\n${tsMembers(player)}}\n`);
  out.push(`/** A Character played from devices on a model; rig: the model's Skeleton block when it is not the Character's */
export function ${player.make}<N extends Names = Names>(character: ${character.name}<N>, options?: { rig?: unknown }): ${player.name}<N>;
/** What a black box kept of play: JSON, for Aya's scripts/black-box.mjs */
export interface Tape { format: string; package: { project: string; id: string; version: string | number }; data: unknown; parts: unknown[] }
/** Keeps the last seconds (30) that went into a Character's runtime, in a game under development. drawn(): a picture was drawn; note(): a point of the game's own kept with the last step; remove(): off the Character again */
export function blackBox(character: ${character.name}, options?: { seconds?: number }): { drawn(): void; note(name: string, value: unknown): void; tape(): Tape; remove(): void };
/** A tape played again on a Character of the same package: each step with how far it now is from where it went, m, and the first question the tape cannot answer */
export function replayed(tape: Tape, character: ${character.name}): { off: number; odd: { step: number; asked: string; args: unknown[] } | null; step: Record<string, unknown> }[];
/** A press log an engine writes its device's controls to, read by a Player as a Device */
export function pressLog(): { down(path: string, repeat?: boolean): void; up(path: string): void; set(path: string, value: number | [number, number]): void; move(path: string, delta: [number, number]): void; clear(): void; frame(): Device['frame'] };
/** A game page's keyboard, mouse (a click on element locks the pointer) and standard pads; read(): those connected now, each read once for this frame */
export function browserDevices(element?: HTMLElement): { read(): Device[] };
`);
  for (const f of functions) out.push(`${memberDoc(f, '')}export function ${f.name}(${tsArgs(f.args)}): ${tsToken(f.returns)};\n`);
  out.push(`/** Keeps a Character to its package as Aya edits it; answers the function that stops it */
export function follow(character: ${character.name}<any>, options: { project?: string; id: string; base: string; hot?: unknown }): () => void;

/** The World of a Babylon scene, answered from its live meshes */
export function babylonWorld(scene: BABYLON.Scene): World;

/** Seconds since the scene last drew, as AyaCharacter steps by */
export function frameTime(scene: BABYLON.Scene): number;

/** A loaded glTF's Skeleton, detected from its bones: createPlayer's rig for a model without a Skeleton block */
export function modelSkeleton(loaded: { meshes: BABYLON.AbstractMesh[]; skeletons: BABYLON.Skeleton[] }): unknown;

/** A Character played on a loaded glTF in a Babylon scene: stepped before each render, posed on the model, its events as Observables */
export class AyaCharacter<N extends Names = Names> {
  constructor(scene: BABYLON.Scene, loaded: { meshes: BABYLON.AbstractMesh[]; skeletons: BABYLON.Skeleton[]; transformNodes?: BABYLON.TransformNode[] }, character: ${character.name}<N>, options?: { world?: World; autoUpdate?: boolean; ready?: boolean });
  /** What the game asks of it, read each step: change it in place */
  intent: Intent<N>;
  readonly character: ${character.name}<N>;
  readonly world: World;
  /** Every Event, whatever its kind */
  readonly onEventObservable: BABYLON.Observable<Event<N>>;
  /** Each step's Frame */
  readonly onStepObservable: BABYLON.Observable<Frame<N>>;
  /** A newer package taken */
  readonly onSwapObservable: BABYLON.Observable<Swap>;
  /** One step, when autoUpdate is off */
  update(dt: number): Frame<N>;
  readonly position: BABYLON.Vector3;
  readonly heading: number;
  readonly state: CharacterState<N>;
  /** The model's bone node for an Aya part (RightWrist) or by its own name, null when it has none: where a held thing goes */
  bone(name: Part): BABYLON.TransformNode | null;
  dispose(): void;
}
`);
  return out.join('\n');
}

// ---- C#: views over the runtime's values, an Intent written in place, and the Character
const views = new Map(); // C# type name -> source
// a C# reading of value `x` as schema `s`: [type, expression]
function read(s, x, owner, key) {
  const { s: c, optional, nullable } = unwrap(s), t = c.def.type, maybe = optional || nullable, name = nameOf(c);
  const opt = (type, expr) => (maybe ? [`${type}?`, `${x}.IsNullish ? null : ${expr}`] : [type, expr]);
  if (name) { viewOf(c, name); return opt(name, `new ${name}(${x})`); }
  if (t === 'number') return opt('double', `R.Num(${x})`);
  if (t === 'string' || t === 'literal') return maybe ? ['string?', `${x}.IsNullish ? null : R.Str(${x})`] : ['string', `R.Str(${x})`];
  if (t === 'boolean') return ['bool', `R.Truthy(${x})`];
  if (t === 'enum') { const e = enumOf(c, `${owner}${pascal(key)}`); return opt(e, `Read.Parse${e}(R.Str(${x}))`); }
  if (numbers(c, 2)) return opt('(double X, double Z)', `Read.Ground(${x})`);
  if (numbers(c, 3)) return opt('Vec3', `Read.Vec3(${x})`);
  if (numbers(c, 4)) return opt('Quat', `Read.Quat(${x})`);
  if (t === 'custom') return ['ReadOnlySpan<float>', `${x}.O is F32 f ? f.Span : default`];
  if (t === 'array') { const l = listOf(c.def.element, owner, key); return [l, `new ${l}(${x})`]; }
  if (t === 'record') { const m = mapOf(c.def.valueType, owner, key); return [m, `new ${m}(${x})`]; }
  if (t === 'object') { const v = viewOf(c, name ?? `${owner}${pascal(key)}`); return opt(v, `new ${v}(${x})`); }
  return ['V', x];
}
// (a list's or map's name from its item's C# type: V is any value)
const typeWord = (type) => (type === 'V' ? 'Value' : pascal(type.replace(/[^A-Za-z0-9]/g, ' ')));
const enums = new Map();
function enumOf(c, wanted) {
  if (enums.has(c)) return enums.get(c);
  enums.set(c, wanted);
  const cases = c.options.map((v) => `            "${v}" => ${wanted}.${pascal(v)},\n`).join('');
  views.set(wanted, `${csDoc(describe(c))}public enum ${wanted} { ${c.options.map(pascal).join(', ')} }\n`);
  readers.push(`    public static ${wanted} Parse${wanted}(string s) => s switch\n        {\n${cases}            _ => throw new ArgumentException($"no ${wanted} {s}"),\n        };\n`);
  return wanted;
}
const readers = [];
// contracts whose C# is shaped by hand: an action reads as a number whether a button's or a stick's
const CS_SHAPED = { Actions: `/// <summary>Each Input Action's value this frame: a button's 0 to 1, a stick's [x, y]</summary>
public readonly struct Actions
{
    public readonly V Raw;
    public Actions(V value) { Raw = value; }
    V Of(string id) => Raw.IsNullish ? V.Undefined : R.Get(Raw, id);
    /// <summary>A button's value or a stick's length; 0 when it made none</summary>
    public double this[string id] { get { var x = Of(id); if (x.O is JsArray) { var (a, b) = Axis(id); return Math.Sqrt(a * a + b * b); } return x.IsNullish ? 0 : R.Num(x); } }
    /// <summary>A stick's [x, y], up positive; a button's value as x</summary>
    public (double X, double Y) Axis(string id) { var x = Of(id); return x.O is JsArray a ? (R.Num(a[0]), R.Num(a[1])) : (x.IsNullish ? 0 : R.Num(x), 0); }
    public List<string> Names => Raw.O is JsObject o ? o.EnumKeys() : new List<string>();
}
` };
const VIEW_HEAD = (name, text) => `${csDoc(text)}public readonly struct ${name}\n{\n    public readonly V Raw;\n    public ${name}(V value) { Raw = value; }\n`;
function viewOf(c, name) {
  if (views.has(name)) return name;
  views.set(name, CS_SHAPED[name] ?? '');
  if (CS_SHAPED[name]) return name;
  const props = Object.entries(c.shape).map(([key, f]) => {
    const [type, expr] = read(f, 'x', name, key);
    return `${csDoc(describe(f), '    ')}    public ${type} ${pascal(key) === name ? `${pascal(key)}Raw` : pascal(key)} { get { var x = R.Get(Raw, "${key}"); return ${expr}; } }\n`;
  }).join('');
  views.set(name, `${VIEW_HEAD(name, describe(c))}${props}}\n`);
  return name;
}
function listOf(element, owner, key) {
  const probe = read(element, 'x', owner, key.replace(/s$/, '')), name = `${typeWord(probe[0])}List`;
  if (views.has(name)) return name;
  views.set(name, `/// <summary>A list, read in place</summary>
public readonly struct ${name}
{
    public readonly V Raw;
    public ${name}(V value) { Raw = value; }
    public int Count => Raw.O is JsArray a ? a.Length : 0;
    public ${probe[0]} this[int i] { get { var x = ((JsArray)Raw.O)[i]; return ${probe[1]}; } }
    public ${probe[0]}[] ToArray() { var a = new ${probe[0]}[Count]; for (var i = 0; i < a.Length; i++) a[i] = this[i]; return a; }
    public Enumerator GetEnumerator() => new(this);
    public struct Enumerator
    {
        readonly ${name} list; int i;
        public Enumerator(${name} list) { this.list = list; i = -1; }
        public bool MoveNext() => ++i < list.Count;
        public ${probe[0]} Current => list[i];
    }
}
`);
  return name;
}
function mapOf(valueType, owner, key) {
  const probe = read(valueType, 'x', owner, key), name = `${typeWord(probe[0])}Map`;
  if (views.has(name)) return name;
  views.set(name, `/// <summary>Values by name, read in place</summary>
public readonly struct ${name}
{
    public readonly V Raw;
    public ${name}(V value) { Raw = value; }
    public bool TryGet(string name, out ${probe[0]} value)
    {
        var x = Raw.IsNullish ? V.Undefined : R.Get(Raw, name);
        if (x.IsUndefined) { value = default!; return false; }
        value = ${probe[1]};
        return true;
    }
    public ${probe[0]} this[string name] => TryGet(name, out var v) ? v : throw new KeyNotFoundException(name);
    public List<string> Names => Raw.O is JsObject o ? o.EnumKeys() : new List<string>();
}
`);
  return name;
}

// an input contract as a class written in place: kept across frames, each set changing only its own field
function writerOf(c, name) {
  const nested = [], cached = [];
  const zeroed = Object.entries(c.shape).filter(([, f]) => !unwrap(f).optional && numbers(unwrap(f).s, 2)).map(([key]) => `${pascal(key)} = (0, 0); `).join('');
  const props = Object.entries(c.shape).filter(([key]) => !(name === 'Intent' && key === 'view')).map(([key, f]) => {
    const { s: x } = unwrap(f), t = x.def.type, P = pascal(key), doc = csDoc(describe(f), '    ');
    if (t === 'number') return `${doc}    public double? ${P} { get => Read.Num(Raw, "${key}"); set => Write.Num(Raw, "${key}", value); }\n`;
    if (t === 'string') return `${doc}    public string? ${P} { get => Read.Str(Raw, "${key}"); set => Write.Str(Raw, "${key}", value); }\n`;
    if (numbers(x, 2)) return `${doc}    public (double X, double Z)? ${P} { get => Read.Ground(Raw, "${key}"); set => Write.Ground(Raw, "${key}", value); }\n`;
    if (numbers(x, 3)) return `${doc}    public Vec3? ${P} { get => Read.Vec3(Raw, "${key}"); set => Write.Vec3(Raw, "${key}", value); }\n`;
    if (t === 'record' && numbers(x.def.valueType, 3)) { cached.push(`    Points? ${key};\n`); return `${doc}    public Points ${P} => ${key} ??= new(Raw, "${key}");\n`; }
    if (t === 'record') { cached.push(`    Named? ${key};\n`); return `${doc}    public Named ${P} => ${key} ??= new(Raw, "${key}");\n`; }
    if (t === 'object') { const n = `${name}${P}`; nested.push(writerOf(x, n)); cached.push(`    ${n}? ${key};\n`); return `${doc}    public ${n} ${P} => ${key} ??= new(Write.Inner(Raw, "${key}"));\n`; }
    if (t === 'array' && x.def.element.def.type === 'object') { const n = `${name}${P.replace(/s$/, '')}`; nested.push(writerOf(x.def.element, n)); return `${doc}    public ${n}[]? ${P} { set => Write.List(Raw, "${key}", value is null ? null : System.Array.ConvertAll(value, (v) => v.Raw)); }\n`; }
    throw new Error(`${name}.${key}: no writer for ${t}`);
  }).join('');
  return `${csDoc(describe(c))}public sealed class ${name}
{
    public readonly JsObject Raw;
    public ${name}() : this(R.Obj()) { ${zeroed}}
    public ${name}(JsObject value) { Raw = value; }
${cached.join('')}${props}}
${nested.join('')}`;
}

function csharp() {
  for (const [n, s] of Object.entries(contracts)) if (!['Intent', 'Place'].includes(n)) viewOf(s, n);
  const tokenCs = (token) => ({ number: ['double', (a) => a, (x) => `R.Num(${x})`], string: ['string', (a) => a, (x) => `R.Str(${x})`], boolean: ['bool', (a) => a, (x) => `R.Truthy(${x})`],
    void: ['void', null, null], Ground: ['(double X, double Z)', (a) => `Write.Array(${a}.X, ${a}.Z)`, (x) => `Read.Ground(${x})`],
    Intent: ['Intent', (a) => `${a}.Raw`, null], World: ['World', (a) => `${a}.Raw`, null], Package: ['Package', (a) => `${a}.Raw`, (x) => `new Package(${x})`],
    Place: ['Place', (a) => `${a}.Raw`, null], Vec3: ['Vec3', (a) => `Write.Array(${a}.X, ${a}.Y, ${a}.Z)`, (x) => `Read.Vec3(${x})`], Float32Array: ['ReadOnlySpan<float>', null, (x) => `${x}.O is F32 f ? f.Span : default`],
    'Record<number>': [contacts, null, (x) => `new ${contacts}(${x})`], 'Offer[]': [offers, null, (x) => `new ${offers}(${x})`], 'GameClip[]': [clips, null, (x) => `new ${clips}(${x})`],
    'string[]': [strings, null, (x) => `new ${strings}(${x})`], Part: ['string', (a) => a, null], unknown: ['V', (a) => a, (x) => x], Devices: ['Devices', (a) => `${a}.Raw`, null],
    [character.name]: ['Character', (a) => `${a}.Raw`, null] }[token]
    ?? (views.has(token) ? [token, (a) => `${a}.Raw`, (x) => `new ${token}(${x})`] : (() => { throw new Error(`no C# for ${token}`); })()));
  const contacts = mapOf(unwrap(contracts.Frame.shape.contacts).s.def.valueType, 'Frame', 'contacts'), offers = listOf(contracts.Offer, 'Character', 'offers'), clips = listOf(contracts.GameClip, 'Character', 'clips');
  const strings = listOf(contracts.Binding.shape.names.def.element, 'Player', 'names');
  const arg = ([n, t]) => { const opt = t.endsWith('?'), [type] = tokenCs(t.replace(/\?$/, '')); return `${type}${opt ? '?' : ''} ${n === 'base' ? '@base' : n}${opt ? ' = null' : ''}`; };
  const pass = ([n, t]) => { const opt = t.endsWith('?'), [, to] = tokenCs(t.replace(/\?$/, '')), v = n === 'base' ? '@base' : n; return opt ? `${v} is { } ${v}Given ? ${to(`${v}Given`)} : V.Undefined` : to(v); };
  const call = (m, self) => `R.Invoke(${self}, "${m.name}"${m.args.map((a) => `, ${pass(a)}`).join('')})`;
  const members = (cls) => [...cls.methods.map((m) => {
    const maybe = m.returns.endsWith('?'), [type, , from] = tokenCs(m.returns.replace(/\?$/, ''));
    const body = type === 'void' ? `${call(m, 'Raw')};` : maybe ? `var x = ${call(m, 'Raw')}; return x.IsNullish ? null : ${from('x')};` : `return ${from(call(m, 'Raw'))};`;
    return `${csDoc(m.describe, '    ')}    public ${type}${maybe ? '?' : ''} ${m.cs ?? pascal(m.name)}(${m.args.map(arg).join(', ')}) { ${body} }\n`;
  }), ...cls.properties.map((p) => { const t = p.type.replace(/\?$/, ''), [type, , from] = tokenCs(t);
    return `${csDoc(p.describe, '    ')}    public ${type} ${p.cs ?? pascal(p.name)} { get { var x = R.Get(Raw, "${p.name}"); return ${from('x')}; } }\n`; })].join('');
  const events = character.events.map((e) => `${csDoc(e.describe, '    ')}    public event Action<${e.type}>? ${e.cs ?? pascal(e.name)};\n`).join('');
  const kinds = character.events.filter((e) => e.type === 'Event' && e.name !== 'event').map((e) => `            case "${e.name}": ${pascal(e.name)}?.Invoke(e); break;\n`).join('');
  const load = character.statics[0];
  return `// Generated by exports/api/generate.mjs from src/motion/contracts.js and exports/api/spec.js: edit those, not this file.
// The game API in C#: views read the runtime's values in place, so a Frame costs nothing to hold or pass on.
#nullable enable
using System;
using System.Collections.Generic;
using Aya.Js;

namespace Aya.Api
{
${[...views.values()].filter(Boolean).join('\n').replace(/^(?=.)/gm, '    ')}
${writerOf(contracts.Intent, 'Intent').replace(/^(?=.)/gm, '    ')}
${writerOf(contracts.Place, 'Place').replace(/^(?=.)/gm, '    ')}
    /// <summary>Points by name written in place: where a wanted pose's joints would be</summary>
    public sealed class Points
    {
        readonly JsObject owner; readonly string key;
        public Points(JsObject owner, string key) { this.owner = owner; this.key = key; }
        public Vec3? this[string name] { get => Read.Vec3(Write.Inner(owner, key), name); set => Write.Vec3(Write.Inner(owner, key), name, value); }
    }
    /// <summary>Values by name written in place: an Intent's inputs, styles or actions</summary>
    public sealed class Named
    {
        readonly JsObject owner; readonly string key;
        public Named(JsObject owner, string key) { this.owner = owner; this.key = key; }
        JsObject Values => Write.Inner(owner, key);
        public double this[string name] { get => R.Num(R.Get(Values, name)); set => R.Set(Values, name, new V(value)); }
        public void Set(string name, Vec3 point) => R.Set(Values, name, Write.Array(point.X, point.Y, point.Z));
        public void Remove(string name) => Values.Delete(name);
        public void Clear() => R.Delete(owner, key);
    }

    /// <summary>The parts of Aya's skeleton every Character plays, for Player.Bone</summary>
    public static class Parts
    {
${GAME_SKELETON.names.map((n) => `        public const string ${n} = "${n}";\n`).join('')}    }

    /// <summary>A package's files as read: its manifest, data and model</summary>
    public readonly struct Package
    {
        public readonly V Raw;
        public Package(V value) { Raw = value; }
        public int Version => (int)R.Num(R.Get(R.Get(Raw, "manifest"), "version"));
        /// <summary>A package's files read from a folder, a URL</summary>
        public static Package Read(string @base) => new(R.Await(R.Call(R.Get(Runtime.Module, "readPackage"), default(V), @base)));
    }

    /// <summary>The World an engine answers (Aya.IWorld), as the runtime asks it</summary>
    public readonly struct World
    {
        public readonly V Raw;
        public World(V value) { Raw = value; }
        /// <summary>An engine whose axes are the runtime's: left-handed, +x the character's right at heading 0 (Babylon, Unity)</summary>
        public static World Of(IWorld world) => new(WorldValue.Of(world));
        /// <summary>An engine whose axes are canonical, right-handed (Godot): mirrored as the runtime asks it</summary>
        public static World Canonical(IWorld world) => new(R.Call(R.Get(Runtime.Module, "canonicalWorld"), default(V), WorldValue.Of(world)));
    }

    /// <summary>The runtime's module, made once</summary>
    public static class Runtime
    {
        static V module;
        public static V Module => module.IsUndefined ? module = Gen.M_exports_codegen_entry.Exports() : module;
    }

${csDoc(character.describe, '    ')}    public sealed class Character
    {
        public readonly V Raw;
        public Character(V value)
        {
            Raw = value;
            R.Invoke(Raw, "on", "event", R.Fn("event", (V x) => { var e = new Event(x); AnyEvent?.Invoke(e); switch (R.Str(R.Get(x, "kind"))) { ${kinds.trim().replace(/\n\s*/g, ' ')} } return V.Undefined; }));
${character.events.filter((e) => e.type !== 'Event').map((e) => `            R.Invoke(Raw, "on", "${e.name}", R.Fn("${e.name}", (V x) => { ${e.cs ?? pascal(e.name)}?.Invoke(new ${e.type}(x)); return V.Undefined; }));\n`).join('')}        }
${csDoc(load.describe, '        ')}        public static Character Load(string @base, Place? place = null) => new(R.Await(R.Invoke(R.Get(Runtime.Module, "GameCharacter"), "load", @base, place is { } p ? p.Raw : V.Undefined)));
${(members(character) + events).replace(/^(?=.)/gm, '    ')}    }

${csDoc(player.describe, '    ')}    public sealed class ${player.name}
    {
        public readonly V Raw;
        public readonly Character Character;
        /// <summary>rig: the model's Skeleton block as JSON, when it is not the Character's</summary>
        public ${player.name}(Character character, string? rig = null)
        {
            Character = character;
            Raw = R.Call(R.Get(Runtime.Module, "${player.make}"), default(V), character.Raw, Json.Parse(rig is null ? "{}" : $"{{\\"rig\\":{rig}}}"));
        }
${members(player).replace(/^(?=.)/gm, '    ')}    }

    /// <summary>The devices a Player reads: the keyboard and mouse and a pad, each a press log the engine writes once a frame</summary>
    public sealed class Devices
    {
        public readonly PressLog Keyboard = Log(), Gamepad = Log();
        /// <summary>Whether a pad is read this frame</summary>
        public bool Pad;
        /// <summary>The device kind in hand, as prompts and the controls overlay show it: keyboard or gamepad</summary>
        public string Hand = "keyboard";
        readonly JsObject keyboard = Device("keyboard", "keyboard"), gamepad = Device("gamepad:0", "gamepad");
        readonly JsArray list = new();
        static PressLog Log() => new(R.Call(R.Get(Runtime.Module, "pressLog"), default(V)));
        static JsObject Device(string id, string kind) { var d = new JsObject(); d.Define("id", id); d.Define("kind", kind); return d; }
        // (read once a frame: each log's presses since the last read, in the devices kept)
        public V Raw
        {
            get
            {
                list.Length = 0;
                keyboard.Define("frame", R.Invoke(Keyboard.Value, "frame"));
                list.Push(keyboard);
                if (Pad) { gamepad.Define("frame", R.Invoke(Gamepad.Value, "frame")); list.Push(gamepad); }
                return list;
            }
        }
    }

    static class Read
    {
        public static (double X, double Z) Ground(V x) => (R.Num(R.Get(x, 0d)), R.Num(R.Get(x, 1d)));
        public static Vec3 Vec3(V x) => new(R.Num(R.Get(x, 0d)), R.Num(R.Get(x, 1d)), R.Num(R.Get(x, 2d)));
        public static Quat Quat(V x) => new(R.Num(R.Get(x, 0d)), R.Num(R.Get(x, 1d)), R.Num(R.Get(x, 2d)), R.Num(R.Get(x, 3d)));
        public static double? Num(JsObject o, string k) { var x = R.Get(o, k); return x.IsNullish ? null : R.Num(x); }
        public static string? Str(JsObject o, string k) { var x = R.Get(o, k); return x.IsNullish ? null : R.Str(x); }
        public static (double X, double Z)? Ground(JsObject o, string k) { var x = R.Get(o, k); return x.IsNullish ? null : Ground(x); }
        public static Vec3? Vec3(JsObject o, string k) { var x = R.Get(o, k); return x.IsNullish ? null : Vec3(x); }
${readers.join('').replace(/^(?=.)/gm, '    ')}    }

    static class Write
    {
        public static void Num(JsObject o, string k, double? v) { if (v is { } d) R.Set(o, k, new V(d)); else o.Delete(k); }
        public static void Str(JsObject o, string k, string? v) { if (v is { } s) R.Set(o, k, s); else o.Delete(k); }
        public static JsArray Array(params double[] v) { var a = new JsArray(v.Length); foreach (var d in v) a.Push(d); return a; }
        public static void List(JsObject o, string k, JsObject[]? v) { if (v is null) { o.Delete(k); return; } var a = new JsArray(v.Length); foreach (var x in v) a.Push(x); R.Set(o, k, a); }
        // (a point written into the array it has, so a field set each frame allocates nothing)
        static void Into(JsObject o, string k, double a, double b, double? c = null)
        {
            if (R.Get(o, k).O is JsArray arr && arr.Length == (c is null ? 2 : 3)) { R.Set(arr, 0, a); R.Set(arr, 1, b); if (c is { } z) R.Set(arr, 2, z); }
            else R.Set(o, k, c is { } z2 ? Array(a, b, z2) : Array(a, b));
        }
        public static void Ground(JsObject o, string k, (double X, double Z)? v) { if (v is { } g) Into(o, k, g.X, g.Z); else o.Delete(k); }
        public static void Vec3(JsObject o, string k, Vec3? v) { if (v is { } p) Into(o, k, p.X, p.Y, p.Z); else o.Delete(k); }
        public static JsObject Inner(JsObject o, string k) { if (R.Get(o, k).O is JsObject inner) return inner; var made = R.Obj(); R.Set(o, k, made); return made; }
    }
}
`;
}

// ---- a package's own names
// a package's names as files, by name: Name.g.cs and name.ts
export function packageFiles(dir, Name) {
  const names = packageNames(JSON.parse(readFileSync(join(dir, 'character.json'), 'utf8')));
  const csGroup = (group, list) => `    public static class ${group}\n    {\n${list.map((n) => `${csDoc(n.describe, '        ')}        public const string ${pascal(n.id)} = "${n.id}";\n`).join('')}    }\n`;
  const groups = { Actions: names.actions, Inputs: names.inputs, Outputs: names.outputs, Styles: names.styles, Rules: names.rules, Clips: names.clips, Hud: names.hud };
  const cs = `// Generated by exports/api/generate.mjs from its package: generate again when the project changes.
namespace Aya.Packages
{
${csDoc(`The names ${Name}'s package plays: each one's id, its description beside it`, '    ')}    public static class ${Name}
    {
${Object.entries(groups).map(([g, list]) => csGroup(g, list).replace(/^(?=.)/gm, '    ')).join('')}    }
}
`;
  const union = (list) => (list.length ? list.map((n) => JSON.stringify(n.id)).join(' | ') : 'never');
  const consts = Object.entries(groups).map(([g, list]) => `  ${camel(g)}: {\n${list.map((n) => `${tsDoc(n.describe, '    ')}    ${camel(n.id)}: ${JSON.stringify(n.id)},\n`).join('')}  },\n`).join('');
  const ts = `// Generated by exports/api/generate.mjs from its package: generate again when the project changes.
import type { Names, Vec3 } from './aya-runtime';

/** The names ${Name}'s package plays, as GameCharacter<${Name}Names> takes them */
export interface ${Name}Names extends Names {
  actions: ${union(names.actions)};
  inputs: {
${names.inputs.map((n) => `${tsDoc(n.describe, '    ')}    ${JSON.stringify(n.id)}: ${n.type === 'point' ? 'Vec3' : 'number'};\n`).join('')}  };
  outputs: ${union(names.outputs)};
  styles: ${union(names.styles)};
  rules: ${union(names.rules)};
  hud: ${union(names.hud)};
}

/** Each name by its own, for completion */
export const ${Name} = {
${consts}} as const;
`;
  return { [`${Name}.g.cs`]: cs, [`${camel(Name)}.ts`]: ts };
}

// the API's own files, by path (once a run: the C# views are made as they are met)
export const apiFiles = () => ({ [at('./aya-runtime.d.ts')]: typescript(), [at('../codegen/support/Api.g.cs')]: csharp() });

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, Name, out = '.'] = process.argv.slice(2);
  const files = dir ? Object.fromEntries(Object.entries(packageFiles(dir, Name)).map(([n, text]) => [join(out, n), text])) : apiFiles();
  for (const [path, text] of Object.entries(files)) writeFileSync(path, text);
  console.log(Object.keys(files).join('\n'));
}
