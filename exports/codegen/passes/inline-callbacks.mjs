// inline-callbacks: finds calls of an array method given a literal callback, xs.map((x, i) => ...) or
// Array.from(xs, (x, i) => ...), that can run as a loop with the callback as a local function: no function object is
// made and no call goes through the value model. Proves only the call's shape: the receiver's kind is checked where it
// runs (loops.mjs), and one the loop cannot run over fails loudly. Gives up on a callback that is async, a generator,
// named, reads `arguments`, reads its own `this` or has a rest parameter or more parameters than the method gives, and
// on a call that passes more than the callback (and reduce's start).
import { walk } from '../ast.mjs';

// each method: how many arguments its callback is given, and whether it takes a start value after the callback
export const LOOP_METHODS = {
  forEach: { given: 3 },
  map: { given: 3 },
  filter: { given: 3 },
  flatMap: { given: 3 },
  some: { given: 3 },
  every: { given: 3 },
  find: { given: 3 },
  findIndex: { given: 3 },
  reduce: { given: 4, start: true },
};
// Array.from(source, callback): the callback is given (item, index)
const FROM = { given: 2 };

const isPlainCallback = (fn) => (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression') && !fn.async && !fn.generator && !fn.id;
const readsOwnThis = (fn) => fn._fn.usesArguments || (fn.type === 'FunctionExpression' && fn._fn.usesThis);
const hasRest = (fn) => fn.params.some((p) => p.type === 'RestElement');
const isGlobal = (n, name) => n.type === 'Identifier' && n.name === name && !n._b;

// the method called, its receiver and its arguments after the receiver, or null for another call
function methodCall(call) {
  const callee = call.callee;
  if (callee.type !== 'MemberExpression' || callee.computed || callee.object.type === 'Super') return null;
  if (isGlobal(callee.object, 'Array') && callee.property.name === 'from') {
    const [receiver, ...args] = call.arguments;
    return receiver && receiver.type !== 'SpreadElement' ? { name: 'from', method: FROM, receiver, args } : null;
  }
  const method = Object.hasOwn(LOOP_METHODS, callee.property.name) ? LOOP_METHODS[callee.property.name] : null;
  return method ? { name: callee.property.name, method, receiver: callee.object, args: call.arguments } : null;
}

function loopOf(call) {
  const found = methodCall(call);
  if (!found) return null;
  const { name, method, receiver, args: [callback, ...rest] } = found;
  if (!callback || !isPlainCallback(callback) || readsOwnThis(callback) || hasRest(callback)) return null;
  if (rest.length > (method.start ? 1 : 0) || rest.some((a) => a.type === 'SpreadElement')) return null;
  if (callback.params.length > method.given) return null;
  return { method: name, receiver, callback, start: method.start && rest.length ? rest[0] : null };
}

// the loops in a module: each call node with its method, receiver, callback and start value (reduce's, when given)
export function inlineCallbacks(program) {
  const loops = new Map();
  walk(program, (n) => {
    if (n.type !== 'CallExpression') return;
    const loop = loopOf(n);
    if (loop) loops.set(n, loop);
  });
  return loops;
}
