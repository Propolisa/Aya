// shapes-emit: a shape as a sealed C# class, a field per key with the type shapes-flow proved, and a constructor taking
// them in the literal's order. A class's record is made from its prototype, its constructor filling the fields, and a
// subclass's record extends its base's. To dynamic code the class is a JsObject (support/Records.cs): Read and Write
// reach a field by its place in Fields; a write of another type fails there, naming the field.
// Shapes of one key list made in different modules whose fields came out alike are twins: each later one a class of
// the first with nothing of its own, so code typed for the first takes them all, as JS engines share a hidden class.
import { csType, sanitize, str } from '../emit.mjs';
import { nullable } from '../types.mjs';

const UNBOXED_READ = { d: (f) => `new V(${f})`, b: (f) => `V.Bool(${f})`, V: (f) => f, 'N3[]': (f) => `${f}.View()`, 'N4[]': (f) => `${f}.View()` };
const UNBOXED_WRITE = { d: (k) => `Num(v, ${str(k)})`, b: (k) => `Bool(v, ${str(k)})`, V: () => 'v', 'N3[]': () => 'Vectors<N3>.Of(v)', 'N4[]': () => 'Vectors<N4>.Of(v)' };

// a field read as a JS value, and a JS value written into a field
const readOf = (f) => (UNBOXED_READ[f.type] ?? (nullable(f.type) ? (x) => `V.NullOr(${x})` : (x) => `new V(${x})`))(f.cs);
const writeOf = (f) => (UNBOXED_WRITE[f.type] ?? ((k) => `${nullable(f.type) ? 'ObjOrNull' : 'Obj'}<${csType(f.type)}>(v, ${str(k)})`))(f.key);

// a key added after the record is made: a field marked present when written
const lateField = (f, i) => {
  const own = sanitize(f.cs[0].toLowerCase() + f.cs.slice(1));
  return [`  V ${own};`, `  public V ${f.cs} { get => ${own}; set { ${own} = value; Added(${i}); } }`];
};

// marks twins (s.twinOf: the first of them), after the fields' types are final
export function twins(shapes) {
  const first = new Map(), alike = (f) => [...f.values()].map((x) => `${x.key}:${x.type}:${x.cs}:${!!x.late}:${!!x.items}`).join();
  for (const s of shapes) {
    if (s.demoted || s.classNode || s.parent || s.methodCode?.length || s.late?.length) continue;
    const k = JSON.stringify(s.keys) + alike(s.fields), was = first.get(k);
    if (!was) first.set(k, s);
    else { s.twinOf = was; (was.twins ??= []).push(s); }
  }
}

export function recordClass(s) {
  if (s.twinOf) {
    const param = (f) => sanitize(f.cs[0].toLowerCase() + f.cs.slice(1)), fields = [...s.fields.values()];
    return [`public sealed class ${s.name} : ${s.twinOf.cs}`, '{', `  public ${s.name}(${fields.map((f) => `${csType(f.type)} ${param(f)}`).join(', ')}) : base(${fields.map(param).join(', ')}) { }`, '}'].join('\n');
  }
  const fields = [...s.fields.values()], own = fields.filter((f) => !s.parent?.fields.has(f.key) && !f.late);
  const made = fields.filter((f) => !f.late), late = fields.filter((f) => f.late);
  const head = `public ${s.children?.length || s.twins ? '' : 'sealed '}class ${s.name} : ${s.parent?.cs ?? 'JsRecord'}`;
  const param = (f) => sanitize(/^[A-Za-z_][\w]*$/.test(f.key) ? f.key : f.cs[0].toLowerCase() + f.cs.slice(1));
  return [
    head,
    '{',
    `  static readonly Shape Fields = Shape.Of(${[...s.keys, ...(s.late ?? [])].map(str).join(', ')});`,
    ...own.map((f) => `  public ${csType(f.type)} ${f.cs};`),
    ...late.flatMap(lateField),
    '',
    ...(s.classNode ? [`  public ${s.name}(JsObject proto) : base(proto) { }`] : [
      `  public ${s.name}(${made.map((f) => `${csType(f.type)} ${param(f)}`).join(', ')})`,
      '  {',
      ...made.map((f) => `    this.${f.cs} = ${param(f)};`),
      '  }',
    ]),
    '',
    '  public override Shape Layout => Fields;',
    ...(late.length ? [`  protected override int LateFrom => ${made.length};`] : []),
    `  public override V Read(int i) => i switch { ${fields.map((f, i) => `${i} => ${readOf(f)}, `).join('')}_ => default };`,
    '  public override void Write(int i, V v)',
    '  {',
    '    switch (i)',
    '    {',
    ...fields.map((f, i) => `      case ${i}: ${f.cs} = ${writeOf(f)}; break;`),
    '    }',
    '  }',
    ...(s.methodCode ?? []).flatMap((m) => ['', ...m.split('\n').map((l) => '  ' + l)]),
    '}',
  ].join('\n');
}
