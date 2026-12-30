// What a script can say, described for people and editors: every command, shorthand and word of the language with
// its fields (type, unit, default, whether it is needed), as completion, hover and VS Code read it.
import { z } from 'zod';
import { commands } from '../core/commands.js';
import { shorthands } from './shorthands.js';
import { builtins } from './builtins.js';

export const typeOf = (s) => {
  if (!s) return 'any';
  if (s.thunk) return '{condition}';
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.anyOf ?? s.oneOf) return (s.anyOf ?? s.oneOf).map(typeOf).join(' | ');
  if (s.type === 'array') return s.prefixItems ? `[${s.prefixItems.map(typeOf).join(', ')}]` : `${typeOf(s.items)}[]`;
  if (s.type === 'integer') return 'int';
  if (s.type === 'object' && s.properties) return `{ ${Object.keys(s.properties).join(', ')} }`;
  return s.type ?? 'any';
};
export const schemaOf = (input) => { try { return z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }); } catch { return {}; } };

// a schema's fields: { name, type, unit, default, needed, describe, fields (an object's own) }
export function fieldsOf(json) {
  const needed = new Set(json?.required ?? []);
  return Object.entries(json?.properties ?? {}).map(([name, s]) => ({
    name, type: typeOf(s), unit: s.unit ?? null, default: s.default, needed: needed.has(name), describe: s.description ?? s.title ?? '',
    ...(s.type === 'object' && s.properties ? { fields: fieldsOf(s) } : {}),
  }));
}

const entry = (name, def, kind, extra = {}) => {
  const input = schemaOf(def.input);
  return { kind, name, describe: def.describe ?? '', effect: def.effect ?? null, positional: def.positional ?? (input.required ?? []), input, fields: fieldsOf(input), ...extra };
};

/** Every name a script can use, as plain data (JSON for VS Code). */
export function vocabulary() {
  return {
    commands: [...commands.values()].map((c) => entry(c.name, c, 'command')),
    shorthands: [...shorthands.values()].filter((s) => commands.has(s.to)).map((s) => {
      const c = commands.get(s.to), input = schemaOf(c.input), at = s.under ? input.properties?.[s.under] : input;
      return { kind: 'shorthand', name: s.name, to: s.to, describe: s.describe ?? c.describe, effect: c.effect, positional: s.positional, under: s.under ?? null, fixed: s.fixed, fields: fieldsOf(at).filter((f) => !(f.name in s.fixed)) };
    }),
    builtins: [...builtins.values()].map((b) => entry(b.name, b, 'builtin', { rest: b.rest ?? null })),
  };
}

// one name's line of usage, as command lines' usage reads: `lock <around:deg> [<tilt:deg>=78] [height=<m>=1.3]`
export function usage(e) {
  const by = new Set(e.positional ?? []);
  const field = (f) => {
    const value = `<${by.has(f.name) ? `${f.name}:` : ''}${f.unit ?? f.type}>`, written = `${by.has(f.name) ? '' : `${f.name}=`}${value}${f.default !== undefined ? `=${JSON.stringify(f.default)}` : ''}`;
    return f.needed ? written : `[${written}]`;
  };
  const fields = [...e.fields].sort((a, b) => (by.has(b.name) - by.has(a.name)) || ((e.positional ?? []).indexOf(a.name) - (e.positional ?? []).indexOf(b.name)));
  return [e.name, ...(e.rest ? [`<${e.rest}>...`] : fields.map(field))].join(' ');
}
