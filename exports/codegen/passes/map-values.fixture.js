// Fuzz cases for map-values: a Map whose every set puts one record holds it, get answering the record or undefined

const layoutOf = () => {
  const kinds = new Map();
  const part = (kind, size) => {
    const k = kinds.get(kind) ?? kinds.set(kind, { at: [], size: 0 }).get(kind);
    k.at.push(k.size); k.size += size;
    return k.at.length - 1;
  };
  return { kinds, part };
};

export const laidOut = (xs) => {
  const layout = layoutOf();
  xs.forEach((x, i) => layout.part(i % 2 ? 'a' : 'b', (Math.abs(Math.round(x)) % 4) + 1));
  const a = layout.kinds.get('a'), none = layout.kinds.get('c');
  return [a?.size ?? -1, layout.kinds.get('b')?.at.length ?? -1, none === undefined, layout.kinds.has('a'), [...layout.kinds.keys()].join()];
};

// a Map given another value too stays a plain Map
export const mixed = (xs) => {
  const m = new Map();
  m.set('a', { v: xs[0] }); m.set('b', xs[1]);
  return [m.get('a').v, m.get('b')];
};
