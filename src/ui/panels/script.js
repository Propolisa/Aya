// A command run as the script line that runs it again, aya.run('data.set', { path: 'labs["demo"].height', value: 2 }):
// JavaScript literals, strings in single quotes so data paths read as they are written.
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const quoted = (s) => `'${JSON.stringify(s).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
const literal = (v) => (typeof v === 'string' ? quoted(v)
  : Array.isArray(v) ? `[${v.map(literal).join(', ')}]`
  : v && typeof v === 'object' ? `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${IDENTIFIER.test(k) ? k : quoted(k)}: ${literal(x)}`).join(', ')} }`
  : String(v));
export const scriptLine = ({ name, input = {} }) => `aya.run(${quoted(name)}${Object.keys(input).length ? `, ${literal(input)}` : ''})`;
