// map-values: a Map or WeakMap made empty or from entries (`new Map(xs.map((x) => [k, v]))`) whose every set the generator sees puts one record shape holds that record.
// It is a JsMap, and get() answers the record or undefined (null): `kinds.Get<KSet>(kind)`, set() the map. Proves each
// set through a value typed as the map gives a value of the shape, to a fixed point with types.mjs. A set it cannot
// see, once the map reaches dynamic code (listed there), is checked where a typed get reads it: a value of another class
// fails there. Gives up (the map stays V) on a set of anything else and on a map made from other entries.
import { walk } from '../ast.mjs';
import { globalName } from '../types.mjs';

const isSet = (n) => n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && n.callee.property.name === 'set' && n.arguments.length === 2 && n.arguments.every((a) => a.type !== 'SpreadElement');

// the value an entries argument gives, xs.map((x) => [key, value]); undefined for any other argument
function entryOf(args) {
  const cb = args.length === 1 && args[0].type === 'CallExpression' && args[0].callee.type === 'MemberExpression' && !args[0].callee.computed && args[0].callee.property.name === 'map' ? args[0].arguments[0] : null;
  return cb?.type === 'ArrowFunctionExpression' && cb.body.type === 'ArrayExpression' && cb.body.elements.length === 2 ? cb.body.elements[1] : undefined;
}

// each Map made empty or from such entries, as { type, value }: its type names it (Map#n), value is the shape it holds ('?' until known)
export function seedMaps(mods) {
  const maps = [];
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    const g = n.type === 'NewExpression' ? globalName(n.callee) : null, entry = n.arguments?.length ? entryOf(n.arguments) : null;
    if ((g === 'Map' || g === 'WeakMap') && entry !== undefined) maps.push((n._map = { type: `${g}#${maps.length}`, value: '?', entry }));
  });
  return maps;
}

export function makeMapFlow(mods, maps, typer) {
  const sets = [];
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => { if (isSet(n)) sets.push(n); });
  // one round: each map's value from the sets through it; whether any changed
  function round() {
    const given = new Map(maps.map((x) => [x.type, x.entry ? typer.typeOf(x.entry) : '?']));
    for (const n of sets) {
      const t = typer.typeOf(n.callee.object);
      if (given.has(t)) given.set(t, typer.meet(given.get(t), typer.typeOf(n.arguments[1])));
    }
    let changed = false;
    for (const x of maps) {
      if (x.value === 'V') continue;
      const t = given.get(x.type), value = t === '?' || typer.shapeOf(t) ? t : 'V';
      if (value !== x.value) { x.value = value; changed = true; }
    }
    return changed;
  }
  // after the fixed point: a map never given a record holds V; whether any did
  const finish = () => maps.filter((x) => x.value === '?').map((x) => (x.value = 'V')).length > 0;
  return { round, finish };
}
