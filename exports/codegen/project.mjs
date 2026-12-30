// The runtime's modules generated as C#, read through the host (host.js): generate.node.mjs writes them to disk,
// generate.browser.js answers them in a page
import { host } from './host.js';
import { moduleOrder, parseText, resolveImport, rel } from './graph.mjs';
import { analyze, patternNames } from './scope.mjs';
import { makeTyper, inferModule } from './types.mjs';
import { typeParams, N_KINDS } from './values.mjs';
import { subarrayLocals } from './passes/subarrays.mjs';
import { inlineCallbacks } from './passes/inline-callbacks.mjs';
import { localParams, disagreed } from './passes/local-params.mjs';
import { localEscape } from './passes/local-escape.mjs';
import { helperSummaries, valueForms } from './passes/helper-summaries.mjs';
import { seedShapes, spreadShapes } from './passes/shapes-seed.mjs';
import { makeShapeFlow } from './passes/shapes-flow.mjs';
import { seedMaps, makeMapFlow } from './passes/map-values.mjs';
import { narrowings } from './passes/narrowing.mjs';
import { moduleParams, typeModuleParams, fixModuleParams } from './passes/module-params.mjs';
import { arrayItems, fieldItems } from './passes/array-items.mjs';
import { recordClass, twins } from './passes/shapes-emit.mjs';
import { recordMethods } from './passes/methods.mjs';
import { vectorLocals } from './passes/vector-arrays.mjs';
import { localCalls } from './passes/local-calls.mjs';
import { callSiteTypes, pickedFields } from './passes/call-site-types.mjs';
import { guardOf } from './passes/guarded-entry.mjs';
import { assignedFirst } from './passes/assigned-first.mjs';
import { recordLists, ITEM_METHODS } from './passes/record-lists.mjs';
import { parents } from './ast.mjs';
import { ModuleEmitter, valueForm, Names, topNames, patternParam, Frame, sanitize, fnValueName, str, indent, csType } from './emit.mjs';

const classOf = (file) => 'M_' + rel(file).replace(/^src\//, '').replace(/^node_modules\//, 'nm_').replace(/\.(m?js|json)$/, '').replace(/[^A-Za-z0-9]/g, '_');
const isFn = (n) => n && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression');

// One module's facts the others need: its bindings, imports, exports and direct functions
function loadModule(file) {
  const mod = { file, rel: rel(file), cls: classOf(file), exports: new Map(), stars: [], directFns: [], knownFns: [], candidates: [], localParams: [] };
  const text = host().read(file);
  mod.hash = host().hash(text);
  if (file.endsWith('.json')) { mod.json = text; mod.exports.set('default', { b: { cs: '_default', type: 'V' } }); return mod; }
  mod.ast = parseText(text);
  mod.an = analyze(mod.ast.program);
  mod.loops = inlineCallbacks(mod.ast.program);
  mod.literals = localEscape(mod.loops);
  const root = mod.an.root;
  for (const s of mod.ast.program.body) {
    if (s.type === 'ImportDeclaration') {
      const from = resolveImport(file, s.source.value) ?? s.source.value;
      for (const sp of s.specifiers) root.bindings.get(sp.local.name).importOf = { from, name: sp.type === 'ImportNamespaceSpecifier' ? '*' : sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.imported.name ?? sp.imported.value };
    } else if (s.type === 'ExportNamedDeclaration') {
      const from = s.source ? resolveImport(file, s.source.value) ?? s.source.value : null;
      if (s.declaration) {
        const d = s.declaration;
        const names = d.type === 'VariableDeclaration' ? d.declarations.flatMap((v) => patternNames(v.id).map((i) => i.name)) : [d.id.name];
        for (const n of names) mod.exports.set(n, { local: n });
      }
      for (const sp of s.specifiers) {
        const exported = sp.exported.name ?? sp.exported.value;
        if (from) mod.exports.set(exported, { from, name: sp.type === 'ExportNamespaceSpecifier' ? '*' : sp.local.name });
        else mod.exports.set(exported, { local: sp.local.name });
      }
    } else if (s.type === 'ExportDefaultDeclaration') {
      const d = s.declaration;
      if (d.id) mod.exports.set('default', { local: d.id.name }); else mod.exports.set('default', { b: { cs: '_default', type: 'V' }, field: true });
    } else if (s.type === 'ExportAllDeclaration') mod.stars.push(resolveImport(file, s.source.value) ?? s.source.value);
  }
  for (const b of root.bindings.values()) {
    b.cs = sanitize(b.name);
    const node = b.kind === 'function' ? b.node : b.kind === 'const' && isFn(b.init) ? b.init : null;
    if (node && !node.generator && !node._fn.usesThis && !node._fn.usesArguments && b.writes.length === 0) {
      const last = node.params.at(-1), rest = last?.type === 'RestElement';
      b.fn = { direct: true, node, arity: node.params.length - (rest ? 1 : 0), rest, ret: '?', cs: b.cs, name: b.name };
      mod.directFns.push(b.fn);
    }
  }
  // (a local function never reassigned: what it returns is known, though it is called through the value model)
  for (const sc of mod.an.scopes) for (const b of sc.bindings.values()) {
    const node = b.kind === 'function' ? b.node : b.kind === 'const' && isFn(b.init) ? b.init : null;
    if (!node || b.fn || b.writes.length || node.generator || node.async) continue;
    const last = node.params.at(-1), rest = last?.type === 'RestElement';
    b.known = { known: true, node, arity: node.params.length - (rest ? 1 : 0), rest, ret: '?' };
    mod.knownFns.push(b.known);
  }
  for (const sc of mod.an.scopes) for (const b of sc.bindings.values()) if ((b.kind === 'let' || b.kind === 'const') && (b.picked || b.of || (b.init && !b.destructured)) && !b.fn && !isFn(b.init)) { b.type = '?'; mod.candidates.push(b); }
  for (const b of assignedFirst(mod, parents(mod.ast.program))) { b.type = '?'; mod.candidates.push(b); }
  // (an iterating callback's item, the record its receiver's items are when it is a record list)
  for (const { method, receiver, callback } of mod.loops.values()) {
    const p = callback.params[0];
    if (ITEM_METHODS.has(method) && p?.type === 'Identifier' && !p._b.writes.length && !mod.candidates.includes(p._b)) { p._b.itemsOf = receiver; p._b.type = '?'; mod.candidates.push(p._b); }
  }
  return mod;
}

// emits a function with its parameters' bindings typed as one form takes them (a value form's numbers), then as before
function withParamTypes(node, types, shapeOf, emit) {
  const typed = node.params.flatMap((p, i) => {
    if (p.type === 'Identifier' && p._b.type !== types[i]) return [[p._b, types[i]]];
    return p.type === 'ArrayPattern' && N_KINDS.has(types[i]) ? p.elements.map((e) => [e._b, 'd']) : pickedFields(p, types[i], shapeOf);
  });
  const was = typed.map(([b]) => b.type);
  typed.forEach(([b, t]) => { b.type = t; });
  try { return emit(); } finally { typed.forEach(([b], k) => { b.type = was[k]; }); }
}

// (lines: #line directives naming each source file on this machine, for the profiling tools; off for an export)
export function buildProject(entry, { lines = true } = {}) {
  const { order, external } = moduleOrder(entry);
  const mods = new Map();
  for (const f of order) mods.set(f, loadModule(f));
  const project = {
    mods, lines,
    resolveExport(mod, name, seen = new Set()) {
      if (!mod || seen.has(mod)) return null;
      seen.add(mod);
      if (name === '*') return { namespace: true, mod };
      const e = mod.exports.get(name);
      if (e?.b) return { mod, b: e.b };
      if (e?.local) {
        const b = mod.an.root.bindings.get(e.local);
        return b?.kind === 'import' ? project.resolveImport(b, seen) : b ? { mod, b } : null;
      }
      if (e?.from) return project.resolveExport(mods.get(e.from), e.name, seen);
      for (const s of mod.stars) { const r = project.resolveExport(mods.get(s), name, seen); if (r) return r; }
      return null;
    },
    resolveImport(b, seen) {
      const i = b.importOf;
      return i ? project.resolveExport(mods.get(i.from), i.name, seen) : null;
    },
  };
  const typer = makeTyper((b) => { const t = project.resolveImport(b); return t?.b ? { type: t.b.type, fn: t.b.fn, shape: t.b.shape } : null; });
  project.typer = typer;
  typer.setParamType(typeParams([...mods.values()], typer.fnOf));
  subarrayLocals([...mods.values()], typer.paramType);
  for (const m of mods.values()) if (m.an) { localCalls(m); m.localParams = localParams(m); }
  const resolve = (b) => (b.kind === 'import' ? project.resolveImport(b)?.b : b);
  const params = moduleParams([...mods.values()], resolve, mods.get(entry)?.file);
  const shapes = seedShapes([...mods.values()], resolve), flow = makeShapeFlow([...mods.values()], shapes, typer, resolve);
  typer.setShapes(shapes);
  project.shapes = shapes;
  const maps = seedMaps([...mods.values()]), mapFlow = makeMapFlow([...mods.values()], maps, typer);
  typer.setMaps(maps);
  const settle = () => {
    for (let pass = 0, changed = true; changed && pass < 50; pass++) {
      changed = false;
      for (const m of mods.values()) if (m.an && inferModule(m, typer)) changed = true;
      if (flow.round()) changed = true;
      if (mapFlow.round()) changed = true;
      if (!changed && mapFlow.finish()) changed = true;
      if (!changed && spreadShapes([...mods.values()], typer, flow.addsKeys)) { typer.setShapes(shapes); changed = true; }
      if (!changed && narrowings([...mods.values()], shapes, typer, resolve)) changed = true;
      if (!changed && arrayItems([...mods.values()], typer)) changed = true;
      if (!changed && fieldItems([...mods.values()], shapes, typer)) changed = true;
      if (!changed && recordLists([...mods.values()], typer, resolve)) changed = true;
      if (typeModuleParams(params, typer)) changed = true;
    }
    fixModuleParams(params);
    for (const m of mods.values()) for (const b of [...m.candidates, ...m.localParams]) if (b.type === '?') b.type = 'V';
    for (const m of mods.values()) for (const f of [...m.directFns, ...m.knownFns]) if (f.ret === '?') f.ret = 'V';
  };
  settle();
  helperSummaries([...mods.values()], typer.fnOf);
  valueForms([...mods.values()]);
  // (a parameter given to a value form takes its type: typed again once value forms are known)
  if (retyped(mods, typer)) { settle(); valueForms([...mods.values()]); }
  // (arrays of fresh vectors need the helpers' summaries; what holds them is typed again)
  if (vectorLocals([...mods.values()], typer.fnOf)) settle();
  flow.finish();
  twins(shapes);
  recordMethods([...mods.values()], shapes, typer);
  project.withForm = callSiteTypes([...mods.values()], typer, resolve).within;
  // (a record cleared by a computed key, where an overload shows it: its record fields dynamic code writes may hold null)
  for (const sh of shapes) if (sh.cleared && !sh.demoted) for (const fd of sh.fields.values()) if (fd.dynamic && typer.shapeOf(fd.type)) fd.type = typer.meet(fd.type, 'null');
  for (const m of mods.values()) (m.shapeNotes ??= []).push(...disagreed(m.localParams, typer.typeOf));
  return { project, mods, order, external };
}

// whether typing the parameters again changed any
function retyped(mods, typer) {
  const fns = [...mods.values()].flatMap((m) => (m.an ? m.directFns : [])), was = fns.map((f) => f.paramTypes.join());
  typer.setParamType(typeParams([...mods.values()], typer.fnOf));
  return fns.some((f, i) => f.paramTypes.join() !== was[i]);
}

// Local C# names, one Names per JS scope (see Names); a function's own scope also holds its generated locals
function assignNames(mod) {
  const top = topNames(mod), init = new Names(top, true), of = new Map([[mod.an.root, init]]);
  const namesOf = (sc) => {
    if (!of.has(sc)) of.set(sc, new Names(namesOf(sc.parent), sc.kind === 'function'));
    return of.get(sc);
  };
  for (const sc of mod.an.scopes) if (sc.kind !== 'module') for (const b of sc.bindings.values()) b.cs = namesOf(sc).take(b.name, b.name);
  // (each function's scope, by its FnInfo)
  const byFn = new Map(mod.an.scopes.filter((sc) => sc.kind === 'function').map((sc) => [sc.fn, namesOf(sc)]));
  return { namesOf: (fn) => (fn && byFn.has(fn) ? byFn.get(fn) : init), namesOfScope: namesOf };
}

export function emitModule(mod, project) {
  if (mod.json) return { cs: `using Aya.Js;\nnamespace Aya.Gen\n{\npublic static class ${mod.cls}\n{\n  public static V _default;\n  static bool _init;\n  public static void Init() { if (_init) return; _init = true; _default = Json.Parse(${str(mod.json)}); }\n  public static JsObject Exports() { Init(); return R.Obj(new[] { "default" }, new V[] { _default }); }\n}\n}\n`, blockers: new Map(), sites: [] };
  const em = new ModuleEmitter(mod, project), { namesOf, namesOfScope } = assignNames(mod), root = mod.an.root, members = [];
  Object.assign(em, { namesOf, namesOfScope });
  for (const { node, reason } of mod.shapeNotes ?? []) em.sites.push({ kind: 'shape', reason, node, fn: enclosingFunction(node, mod.parent) });
  const deps = [...new Set(mod.ast.program.body.filter((s) => s.source).map((s) => resolveImport(mod.file, s.source.value)).filter((f) => f && project.mods.has(f)))];
  for (const s of mod.ast.program.body) if (s.source && !resolveImport(mod.file, s.source.value)) em.block(`import '${s.source.value}'`);
  const externalImports = new Set(mod.ast.program.body.filter((s) => s.type === 'ImportDeclaration' && !resolveImport(mod.file, s.source.value)).flatMap((s) => s.specifiers.map((sp) => sp.local.name)));

  for (const b of root.bindings.values()) {
    if (b.kind === 'import' || b.fn?.direct) continue;
    const t = b.type && b.type !== '?' ? b.type : 'V';
    members.push(`public static ${csType(t)} ${b.cs};`);
  }
  if ([...mod.exports.values()].some((e) => e.field)) members.push('public static V _default;');

  // direct functions as static methods with fixed parameters, and each one's value form made once
  // a direct function as a static method answering `ret`, named with `form` after its name
  const method = (f, ret, form = '', types = f.paramTypes) => {
    const node = f.node, names = namesOf(node._fn);
    em.frame = new Frame(node._fn, null, names);
    em.frame.self = 'default(V)';
    em.frame.ret = ret;
    const params = node.params.map((p, i) => {
      if (p.type === 'RestElement') return { p, csName: names.take('rest'), rest: null };
      // (a pattern's parameter is named once, for both forms)
      const pattern = () => ((f.patternNames ??= [])[i] ??= names.take(patternParam(node.params, i), '(pattern)'));
      return { p, csName: p.type === 'Identifier' ? p._b.cs : p.type === 'AssignmentPattern' && p.left.type === 'Identifier' ? p.left._b.cs : pattern(), vector: p.type === 'ArrayPattern' && N_KINDS.has(types[i]), record: pickedFields(p, types[i], project.typer.shapeOf).length ? project.typer.shapeOf(types[i]) : null };
    });
    const sig = params.map(({ p, csName }, i) => (p.type === 'RestElement' ? `JsArray ${csName}` : `${csType(types[i] ?? 'V')} ${csName}`)).join(', ');
    let body = withParamTypes(node, types, project.typer.shapeOf, () => em.functionBody(node, params.map((x) => ({ ...x, from: x.csName, rest: x.p.type === 'RestElement' ? `new V(${x.csName})` : null })), ret));
    const untyped = !form && types === f.paramTypes && ret === f.ret;
    const guards = untyped ? (f.forms ?? []).map((typed) => guardOf(f, typed, params.map((x) => x.csName), project.typer.shapeOf, (n) => names.take(n), (e, t) => em.as(e, t))).filter(Boolean) : [];
    if (guards.length) body = body.replace('{\n', `{\n${guards.map((g) => `  ${g}\n`).join('')}`);
    return `public static ${csType(ret)} ${f.cs}${form}(${sig})\n${body}`;
  };
  for (const f of mod.directFns) {
    const node = f.node;
    members.push(method(f, f.ret));
    // (a helper fresh with 3 or 4 items also as its value form, for callers that read what it gives as N3 or N4; its
    // sites are the function's own, already listed)
    const kind = f.ret === 'V' ? { 3: 'N3', 4: 'N4' }[f.fresh] : f.valueParams ? f.ret : null;
    if (kind) {
      const listed = em.sites.length;
      members.push(f.valueParams ? method(f, kind, '', f.valueParams) : method(f, kind, valueForm(kind)));
      em.sites.length = listed;
    }
    // (its overload for typed callers, its sites the function's own)
    for (const typed of f.forms ?? []) {
      const listed = em.sites.length;
      members.push(project.withForm(f, typed, () => method(f, typed.ret, '', typed.types)));
      em.sites.length = listed;
    }
    const callArgs = node.params.map((p, i) => (p.type === 'RestElement' ? `R.Rest(a, ${i})` : N_KINDS.has(f.paramTypes[i]) ? `${f.paramTypes[i]}.Of(R.Arg(a, ${i}))` : project.typer.shapeOf(f.paramTypes[i]) ? `R.As<${csType(f.paramTypes[i])}>(R.Arg(a, ${i}), ${str(f.name)})` : `R.Arg(a, ${i})`)).join(', ');
    const value = em.V({ c: `${f.cs}(${callArgs})`, t: f.ret });
    const bare = f.cs.replace(/^@/, '');
    members.push(`static V _${bare}_fn;\npublic static V ${fnValueName(f.cs)} => _${bare}_fn.O != null ? _${bare}_fn : (_${bare}_fn = new V(R.Fn(${str(f.name)}, (V s, V[] a) => ${value})));`);
  }

  em.frame = new Frame(mod.an.fns[0], null, namesOf(null));
  em.frame.self = 'default(V)';
  const init = em.stmts(mod.ast.program.body, root);
  // (the builtins' methods first, as a realm has them before any module runs)
  members.push(`static bool _init;\npublic static void Init()\n{\n  if (_init) return;\n  _init = true;\n${indent(['B.Init();', ...deps.map((d) => `${project.mods.get(d).cls}.Init();`), ...em.frame.temps, ...init]).join('\n')}\n}`);

  const exp = [];
  const allExports = new Map(mod.exports);
  for (const s of mod.stars) { const sm = project.mods.get(s); if (sm) for (const [k] of collectExports(sm, project)) if (!allExports.has(k) && k !== 'default') allExports.set(k, { star: sm }); }
  for (const [name, e] of allExports) {
    const t = e.star ? project.resolveExport(e.star, name) : e.b ? { mod, b: e.b } : project.resolveExport(mod, name);
    if (!t) continue;
    const q = t.namespace ? `${t.mod.cls}.Exports()` : t.b.fn?.direct ? `${t.mod.cls}.${fnValueName(t.b.fn.cs)}` : `${t.mod.cls}.${t.b.cs}`;
    const type = t.namespace || t.b.fn?.direct ? 'V' : t.b.type && t.b.type !== '?' ? t.b.type : 'V';
    exp.push([name, type === 'd' ? `new V(${q})` : type === 'b' ? `V.Bool(${q})` : type === 'V' ? q : `new V(${q})`]);
  }
  members.push(`public static JsObject Exports()\n{\n  Init();\n  return R.Obj(new string[] { ${exp.map(([n]) => str(n)).join(', ')} }, new V[] { ${exp.map(([, v]) => v).join(', ')} });\n}`);

  if (em.fields.length) members.push(em.fields.join('\n'));
  for (const s of project.shapes) if (s.mod === mod && !s.demoted) members.push(recordClass(s));
  // (the module's own records by their bare names)
  const body = members.join('\n\n').replaceAll(`${mod.cls}.`, '');
  const cs = `// Generated from ${mod.rel} by exports/codegen. Do not edit.\nusing Aya.Js;\n#pragma warning disable\nnamespace Aya.Gen\n{\npublic static class ${mod.cls}\n{\n${indent(body.split('\n')).join('\n')}\n}\n}\n`;
  return { cs, blockers: em.blockers, externalImports, sites: em.sites };
}
function collectExports(mod, project, seen = new Set()) {
  if (seen.has(mod)) return new Map();
  seen.add(mod);
  const all = new Map(mod.exports);
  for (const s of mod.stars) { const sm = project.mods.get(s); if (sm) for (const [k, v] of collectExports(sm, project, seen)) if (!all.has(k)) all.set(k, v); }
  return all;
}

// every module from an entry (its path from the repository's root; the runtime's by default) as C#: { files: class name
// -> C# source, report: each module, generated or why not }; progress(done, total, module) after each
export function generateFiles(entry, { progress = () => {}, lines = true } = {}) {
  const { project, mods, order } = buildProject(entry, { lines }), files = {}, report = [];
  order.forEach((f, k) => {
    const mod = mods.get(f);
    try {
      const { cs, blockers } = emitModule(mod, project);
      files[mod.cls] = cs;
      report.push({ module: mod.rel, cls: mod.cls, hash: mod.hash, generated: true, blockers: Object.fromEntries(blockers) });
    } catch (e) {
      report.push({ module: mod.rel, cls: mod.cls, hash: mod.hash, generated: false, error: String(e.stack ?? e).split('\n').slice(0, 3).join(' | ') });
    }
    progress(k + 1, order.length, mod.rel);
  });
  for (const mod of mods.values()) if (mod.ast && isKernelModule(mod)) files[`${mod.cls}_Native`] = nativeKernels(mod);
  return { files, report };
}

// A kernel module (in the flat kernel dialect) carries its kernels as native C# beside it, <name>.cs.js, made by the
// kernel compiler's C# target with its WGSL; an engine's CPU runs those (support/Store.cs, support/Draw.cs)
const isKernelModule = (mod) => host().exists(mod.file.replace(/\.js$/, '.cs.js'));
function nativeKernels(mod) {
  const text = host().read(mod.file.replace(/\.js$/, '.cs.js'));
  const decl = parseText(text).program.body.find((n) => n.type === 'ExportNamedDeclaration').declaration.declarations[0];
  // (the sources it was made from, which an engine's GPU kernels must share (exports/store/build.mjs): StoreKernels'
  // in StoreSources; what adds to another's kernels, as the colliders' SDF interpreter, names none)
  const sources = /Sources ([0-9a-f]+)/.exec(text)?.[1], holder = /class (\w+)Kernels/.exec(decl.init.value)[1];
  return sources ? `${decl.init.value}\nnamespace Avbd { public static class ${holder}Sources { public const string Hash = "${sources}"; } }\n` : `${decl.init.value}\n`;
}

// the function a node is in, or null at the module's top
function enclosingFunction(node, parent) {
  for (let p = parent.get(node); p; p = parent.get(p)) if (/Function|Method/.test(p.type)) return p;
  return null;
}
