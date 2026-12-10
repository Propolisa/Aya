// local-escape: finds literals that never leave the loop inline-callbacks made of the call they are the receiver of,
// so the literal need not be made. [a, b, c].map((x) => ...) loops over its items on the stack, and
// Array.from({ length: n }, (_, i) => ...) over the length alone. Proves the literal is reachable only as the receiver:
// the callback is not given the array. Gives up on a literal with a spread or a hole, on more than MOST items, and on
// an Array.from source with anything but its length.
const MOST = 16;

// how many of its arguments a callback takes before the array: reduce's accumulator comes first
const beforeArray = (method) => (method === 'reduce' ? 3 : 2);

const isItems = (n) => n.type === 'ArrayExpression' && n.elements.length <= MOST && n.elements.every((e) => e && e.type !== 'SpreadElement');
const keyName = (p) => (p.computed ? null : p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null);
const isLengthOnly = (n) => n.type === 'ObjectExpression' && n.properties.length === 1 && n.properties[0].type === 'ObjectProperty' && keyName(n.properties[0]) === 'length';

// what a loop's receiver literal is: { literal: 'elements', items } or { literal: 'length', length }, or null
function literalOf({ method, receiver, callback }) {
  if (callback.params.length > beforeArray(method)) return null;
  if (method !== 'from' && isItems(receiver)) return { literal: 'elements', items: receiver.elements };
  if (method === 'from' && isLengthOnly(receiver)) return { literal: 'length', length: receiver.properties[0].value };
  return null;
}

// each loop call whose receiver need not be made, with what stands for it
export function localEscape(loops) {
  const literals = new Map();
  for (const [call, loop] of loops) {
    const literal = literalOf(loop);
    if (literal) literals.set(call, literal);
  }
  return literals;
}
