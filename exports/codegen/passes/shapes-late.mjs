// shapes-late: a key a write adds to an object literal's record after it is made is a field of its own, read and written
// directly (`s.Joints = joints`), V-typed as it reads undefined until written. To dynamic code it is present once
// written, in the order keys were added (support/Records.cs). Proves each write names its key and goes through a value
// of the record. Gives up (the key stays a property added to the record, listed where it is written) for a class's
// record, a key Object.prototype has, and past 64 such keys.
import { fieldNames } from './shapes-seed.mjs';

const MOST = 64;
const INHERITED = new Set(Object.getOwnPropertyNames(Object.prototype));

// each record's keys added by writes, in the order the writes are found
function addedKeys(writes, shapeOf, typeOf) {
  const added = new Map();
  for (const w of writes) {
    const s = !w.deletes && !w.member.computed ? shapeOf(typeOf(w.member.object)) : null, k = w.member.property?.name;
    if (!s || s.demoted || s.family || s.fields.has(k) || INHERITED.has(k)) continue;
    if (!added.has(s)) added.set(s, []);
    if (!added.get(s).includes(k)) added.get(s).push(k);
  }
  return added;
}

// adds the fields (s.late: their keys, after s.keys in the record's layout)
export function lateFields(writes, shapeOf, typeOf) {
  for (const [s, keys] of addedKeys(writes, shapeOf, typeOf)) {
    s.late = keys.slice(0, MOST);
    const names = fieldNames([...s.keys, ...s.late], s.name);
    for (const k of s.late) s.fields.set(k, { key: k, cs: names.get(k), type: 'V', late: true });
  }
}
