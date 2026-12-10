// A setting kept outside the document (a preference, an overlay's setting) edited by a field: shown live in its holder as
// a drag goes, committed once as `commit(key, value)` (its command: one Info line), put back on cancel. live(key) gives a
// field's listeners: v-bind="live(key)".
export function liveSetting(holder, commit) {
  const before = {};
  return (key) => ({
    onPreview: (value) => { if (!(key in before)) before[key] = holder[key]; holder[key] = value; },
    onCancel: () => { if (key in before) holder[key] = before[key]; delete before[key]; },
    onCommit: (value) => { delete before[key]; commit(key, value); },
  });
}
