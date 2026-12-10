// src/scripts/compile.js where a runtime cannot run a source (the generated C#): each script's module was generated with
// the runtime at export (exports/codegen/scripts.js) and is found by its source.
export const built = new Map();

export class ScriptError extends Error {
  constructor(message, line = null) { super(message); this.line = line; }
}
export const lineOf = () => null;
export const exportLine = (source, name) => {
  const k = source.split('\n').findIndex((l) => l.trimStart().startsWith('export') && l.includes(name));
  return k < 0 ? null : k + 1;
};

export function compile(source, name) {
  if (!built.has(source)) throw new ScriptError(`script ${name} was not generated with this runtime: export its package again`);
  return built.get(source);
}
