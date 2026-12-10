// Scope analysis over a Babel AST: every binding with its references, assignments and the function it lives in
export class Binding {
  constructor(name, kind, node, scope) {
    Object.assign(this, { name, kind, node, scope, refs: [], writes: [], captured: false, type: 'V', declPos: node?.start ?? -1 });
  }
}

class Scope {
  constructor(kind, parent, fn) {
    Scope.all?.push(this);
    this.kind = kind; this.parent = parent; this.fn = fn ?? parent?.fn; this.bindings = new Map();
  }
  lookup(name) { for (let s = this; s; s = s.parent) { const b = s.bindings.get(name); if (b) return b; } return null; }
  declare(name, kind, node) { const b = new Binding(name, kind, node, this); this.bindings.set(name, b); return b; }
}

const isFunction = (n) => /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/.test(n.type) && n.type !== 'FunctionTypeAnnotation';

// { from, key } for a name an object pattern takes by a plain key at its top ({ key } or { key: name }), else null
function pickedFrom(declarator, id) {
  const p = declarator.id.type === 'ObjectPattern' ? declarator.id.properties.find((q) => q.type === 'ObjectProperty' && q.value === id && !q.computed) : null;
  return p && declarator.init ? { from: declarator.init, key: p.key.name ?? String(p.key.value) } : null;
}

export function patternNames(p, out = []) {
  if (!p) return out;
  switch (p.type) {
    case 'Identifier': out.push(p); break;
    case 'ObjectPattern': for (const q of p.properties) patternNames(q.type === 'RestElement' ? q.argument : q.value, out); break;
    case 'ArrayPattern': for (const q of p.elements) patternNames(q, out); break;
    case 'AssignmentPattern': patternNames(p.left, out); break;
    case 'RestElement': patternNames(p.argument, out); break;
  }
  return out;
}

// Each function: its node, scope, enclosing function, whether it reads `this` or `arguments`, and its returns
export class FnInfo {
  constructor(node, parent) { Object.assign(this, { node, parent, usesThis: false, usesArguments: false, returns: [], children: [] }); parent?.children.push(this); }
}

export function analyze(program) {
  const scopes = Scope.all = [];
  const moduleFn = new FnInfo(program, null), root = new Scope('module', null, moduleFn), globals = new Map();
  const fns = [moduleFn];

  function hoist(stmts, block, fnScope) {
    for (const s of stmts) {
      const d = s.type === 'ExportNamedDeclaration' || s.type === 'ExportDefaultDeclaration' ? s.declaration : s;
      if (!d) continue;
      if (d.type === 'VariableDeclaration') {
        const target = d.kind === 'var' ? fnScope : block;
        for (const v of d.declarations) for (const id of patternNames(v.id)) if (!target.bindings.has(id.name) || d.kind !== 'var') { const b = target.declare(id.name, d.kind, id); b.declPos = id.start; if (v.id === id) b.init = v.init; else { b.destructured = true; b.picked = pickedFrom(v, id); } }
      } else if (d.type === 'FunctionDeclaration' && d.id) { d.id._b = block.declare(d.id.name, 'function', d); d.id._b.declPos = -1; }
      else if (d.type === 'ClassDeclaration' && d.id) { d.id._b = block.declare(d.id.name, 'class', d); d.id._b.declPos = d.start; }
      else if (d.type === 'ImportDeclaration') for (const sp of d.specifiers) block.declare(sp.local.name, 'import', sp);
    }
    // var inside nested blocks is function-scoped
    const varsIn = (n) => {
      if (!n || typeof n !== 'object' || isFunction(n)) return;
      if (n.type === 'VariableDeclaration' && n.kind === 'var') for (const v of n.declarations) for (const id of patternNames(v.id)) if (!fnScope.bindings.has(id.name)) fnScope.declare(id.name, 'var', id);
      for (const k in n) if (k !== 'loc' && k[0] !== '_' && n[k] && typeof n[k] === 'object') Array.isArray(n[k]) ? n[k].forEach(varsIn) : varsIn(n[k]);
    };
    if (block === fnScope) stmts.forEach((s) => s.type !== 'VariableDeclaration' && varsIn(s));
  }

  function ref(id, scope, write = false, site = null) {
    const b = scope.lookup(id.name);
    id._scope = scope;
    if (!b) { if (!globals.has(id.name)) globals.set(id.name, []); globals.get(id.name).push(id); return; }
    id._b = b;
    (write ? b.writes : b.refs).push(id);
    if (write) (b.assigns ??= []).push(site ?? { type: 'Pattern' });
    if (b.scope.fn !== scope.fn) b.captured = true;
  }

  function pattern(p, scope, declaring) {
    if (!p) return;
    switch (p.type) {
      case 'Identifier': if (declaring) { const b = scope.lookup(p.name); p._b = b; p._scope = scope; } else ref(p, scope, true); break;
      case 'ObjectPattern': for (const q of p.properties) { if (q.type === 'RestElement') pattern(q.argument, scope, declaring); else { if (q.computed) walk(q.key, scope); pattern(q.value, scope, declaring); } } break;
      case 'ArrayPattern': for (const q of p.elements) pattern(q, scope, declaring); break;
      case 'AssignmentPattern': pattern(p.left, scope, declaring); walk(p.right, scope); break;
      case 'RestElement': pattern(p.argument, scope, declaring); break;
      case 'MemberExpression': walk(p, scope); break;
      default: walk(p, scope);
    }
  }

  function func(n, scope) {
    const info = new FnInfo(n, scope.fn); fns.push(info); n._fn = info; info.arrow = n.type === 'ArrowFunctionExpression';
    const fs = new Scope('function', scope, info);
    n._scope = fs;
    if (n.type === 'FunctionExpression' && n.id) fs.declare(n.id.name, 'fname', n);
    for (const p of n.params) for (const id of patternNames(p)) fs.declare(id.name, 'param', id);
    for (const p of n.params) pattern(p, fs, true);
    if (n.body.type === 'BlockStatement') { hoist(n.body.body, fs, fs); n.body._scope = fs; for (const s of n.body.body) walk(s, fs); }
    else walk(n.body, fs);
  }

  function block(stmts, scope, node) {
    const bs = new Scope('block', scope); node._scope = bs;
    hoist(stmts, bs, scope.fn === moduleFn && scope === root ? root : nearestFnScope(scope));
    for (const s of stmts) walk(s, bs);
  }
  const nearestFnScope = (s) => { while (s.kind === 'block') s = s.parent; return s; };

  function walk(n, scope) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((c) => walk(c, scope)); return; }
    if (isFunction(n)) {
      if (n.type === 'ObjectMethod' || n.type === 'ClassMethod') { if (n.computed) walk(n.key, scope); }
      func(n, scope); return;
    }
    switch (n.type) {
      case 'Identifier': ref(n, scope); return;
      case 'BlockStatement': block(n.body, scope, n); return;
      case 'VariableDeclaration': for (const d of n.declarations) { pattern(d.id, scope, true); walk(d.init, scope); } return;
      case 'FunctionDeclaration': return func(n, scope);
      case 'ClassDeclaration': case 'ClassExpression':
        if (n.id) n.id._b = scope.lookup(n.id.name);
        walk(n.superClass, scope);
        for (const m of n.body.body) walk(m, scope);
        return;
      case 'MemberExpression': case 'OptionalMemberExpression': walk(n.object, scope); if (n.computed) walk(n.property, scope); return;
      case 'ObjectProperty': if (n.computed) walk(n.key, scope); walk(n.value, scope); return;
      case 'AssignmentExpression': if (n.left.type === 'Identifier') ref(n.left, scope, true, n); else pattern(n.left, scope, false); walk(n.right, scope); if (n.operator !== '=' && n.left.type === 'Identifier') ref(n.left, scope); return;
      case 'UpdateExpression': if (n.argument.type === 'Identifier') { ref(n.argument, scope, true, n); ref(n.argument, scope); } else walk(n.argument, scope); return;
      case 'ForStatement': { const s = new Scope('block', scope); n._scope = s; if (n.init?.type === 'VariableDeclaration') hoist([n.init], s, nearestFnScope(scope)); walk(n.init, s); walk(n.test, s); walk(n.update, s); walk(n.body, s); return; }
      case 'ForOfStatement': case 'ForInStatement': {
        const s = new Scope('block', scope); n._scope = s;
        walk(n.right, scope);
        if (n.left.type === 'VariableDeclaration') {
          hoist([n.left], s, nearestFnScope(scope)); for (const d of n.left.declarations) pattern(d.id, s, true);
          // (a for-of's own name, typed from what it runs over)
          const id = n.left.declarations[0].id;
          if (n.type === 'ForOfStatement' && !n.await && n.left.kind !== 'var' && id.type === 'Identifier') s.bindings.get(id.name).of = n.right;
        } else pattern(n.left, s, false);
        walk(n.body, s); return;
      }
      case 'CatchClause': { const s = new Scope('block', scope); n._scope = s; for (const id of patternNames(n.param)) s.declare(id.name, 'catch', id); pattern(n.param, s, true); walk(n.body, s); return; }
      case 'ThisExpression': for (let f = scope.fn; f; f = f.parent) { if (!f.arrow) { f.usesThis = true; break; } } return;
      case 'LabeledStatement': walk(n.body, scope); return;
      case 'BreakStatement': case 'ContinueStatement': return;
      case 'ReturnStatement': scope.fn.returns.push(n); walk(n.argument, scope); return;
      case 'ImportDeclaration': case 'ExportAllDeclaration': return;
      case 'ExportNamedDeclaration': if (n.declaration) walk(n.declaration, scope); else if (!n.source) for (const sp of n.specifiers) ref(sp.local, scope); return;
      case 'ExportDefaultDeclaration': walk(n.declaration, scope); return;
      case 'MetaProperty': return;
    }
    if (n.type === 'Identifier' && n.name === 'arguments') scope.fn.usesArguments = true;
    for (const k in n) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments' || k === 'extra' || k[0] === '_') continue;
      const v = n[k];
      if (v && typeof v === 'object') walk(v, scope);
    }
  }

  program._scope = root;
  hoist(program.body, root, root);
  for (const s of program.body) walk(s, root);
  for (const [name, ids] of globals) if (name === 'arguments') for (const id of ids) id._scope.fn.usesArguments = true;
  Scope.all = null;
  return { root, globals, fns, scopes };
}
