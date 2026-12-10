// local-calls: a function declared in a function and never reassigned (a known function) that is only ever called by
// its name is a C# local function, called directly: no function object is made and no array of arguments. Proves
// every reference to the name is the callee of a call without spreads and with no more arguments than parameters.
// Gives up (keeps a function value, called through the value model) on any other reference, a generator or async
// function, a rest parameter and a function reading `arguments`.

// whether a reference to a function's name is a plain call of it
function isPlainCall(ref, parent, arity) {
  const call = parent.get(ref);
  return call?.type === 'CallExpression' && call.callee === ref && call.arguments.length <= arity && call.arguments.every((a) => a.type !== 'SpreadElement');
}

// whether a known function may be a C# local function
function isLocalCall(b, parent) {
  const node = b.known?.node;
  if (!node || node.async || node.generator || node._fn.usesArguments || node.params.some((p) => p.type === 'RestElement')) return false;
  return b.refs.length > 0 && b.refs.every((r) => isPlainCall(r, parent, node.params.length));
}

// marks each such function (b.known.local); the module's parent map comes from values.mjs
export function localCalls(mod) {
  for (const sc of mod.an.scopes) for (const b of sc.bindings.values()) if (b.known && mod.parent && isLocalCall(b, mod.parent)) b.known.local = true;
}
