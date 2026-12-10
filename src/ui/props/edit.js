// Fields edit the document through data paths: a drag previews live with doc.set, then commits as one data.set
// command (one undo step, one Info line); a cancel leaves nothing behind.
import { computed } from 'vue';
import { formatPath, getAt, parsePath } from '@/core/paths.js';
import { schemaAt } from '@/core/doc.js';
import { doc, run, state } from '@/aya.js';

let gesture = null;
function apply(edits) {
  doc.cancel();
  const changed = edits.filter(({ path, value }) => getAt(doc.data, parsePath(path)) !== value);
  if (changed.length) (changed.length === 1 ? run('data.set', changed[0]) : run('data.set_many', { edits: changed })).catch(() => {});
}

// What a field's preview, commit and cancel do to the value at a data path; keys reach into a list or record item.
const binding = (path) => ({
  preview: (value, keys = []) => doc.set([...parsePath(path), ...keys], value),
  commit: (value, keys = []) => { const edit = { path: formatPath([...parsePath(path), ...keys]), value }; if (gesture) gesture.push(edit); else apply([edit]); },
  cancel: () => doc.cancel(),
});

// A gesture over several fields (a drag across checkboxes) commits them all as one step.
export const beginGesture = () => { gesture = []; };
export const endGesture = () => { const edits = gesture; gesture = null; if (edits) apply(edits); };

// A data path's schema, live value and edit listeners, for <Prop> and <Props>.
export const useProperty = (path) => ({
  schema: computed(() => schemaAt(path())),
  value: computed(() => getAt(state.value, parsePath(path()))),
  on: computed(() => { const b = binding(path()); return { onPreview: b.preview, onCommit: b.commit, onCancel: b.cancel }; }),
});
