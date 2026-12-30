<script setup>
// The Console, as Blender's Python Console: an Ayascript typed and run with Enter (Shift Enter for a new line, Ctrl Shift
// Enter a test drive), what it logged and returned or where it failed shown above, and Up and Down going back through
// what was run.
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { run } from '@/aya.js';
import { codeView } from '@/scripts/code.js';
import { ayascript } from './editor.js';
import { prefJson, setPref } from '@/store/device.js';

const KEPT = 'aya:ayascript:history', MOST = 100;
const host = ref(null), out = ref(null), entries = ref([]);
const history = prefJson(KEPT, []);
let code = null, back = history.length, draft = '';

const text = () => code.view.state.doc.toString();
const show = (source) => { code.sync(source); code.view.dispatch({ selection: { anchor: source.length } }); };
const shown = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1)?.slice(0, 2000));

async function submit(ephemeral = false) {
  const source = text().trim();
  if (!source) return true;
  if (history.at(-1) !== source) { history.push(source); history.splice(0, history.length - MOST); setPref(KEPT, history); }
  back = history.length; draft = '';
  show('');
  const entry = { source, ephemeral, running: true };
  entries.value.push(entry);
  try { Object.assign(entry, await run('ayascript.run', { source, ephemeral, label: source.split('\n')[0].slice(0, 40) }), { running: false }); }
  catch (e) { Object.assign(entry, { ok: false, error: { message: e.message }, running: false }); }
  entries.value = [...entries.value];
  await nextTick(); out.value.scrollTop = out.value.scrollHeight;
  return true;
}
// Up and Down: what was run before, from the first line or the last
const onFirstLine = () => code.view.state.doc.lineAt(code.view.state.selection.main.head).number === 1;
const onLastLine = () => code.view.state.doc.lineAt(code.view.state.selection.main.head).number === code.view.state.doc.lines;
const older = () => { if (!onFirstLine() || !back) return false; if (back === history.length) draft = text(); show(history[--back]); return true; };
const newer = () => { if (!onLastLine() || back >= history.length) return false; back++; show(back === history.length ? draft : history[back]); return true; };

onMounted(() => {
  code = codeView({ parent: host.value, changed: () => {}, run: submit, language: ayascript(),
    keys: [{ key: 'Enter', run: () => (submit(), true) }, { key: 'Mod-Shift-Enter', run: () => (submit(true), true) }, { key: 'ArrowUp', run: older }, { key: 'ArrowDown', run: newer }] });
  code.load('');
  code.view.focus();
});
onBeforeUnmount(() => code.view.destroy());
</script>

<template>
  <div class="bl-ui flex size-full min-h-0 flex-col bg-region text-ui" data-ayascript-console>
    <div ref="out" class="min-h-0 flex-1 overflow-auto px-2 py-1 font-mono text-xs">
      <p v-if="!entries.length" class="m-0 text-label">Ayascript: type a command, as <code>fps 30</code> or <code>lock around=90deg</code>, and press Enter. Shift Enter adds a line; Ctrl Shift Enter test drives it, leaving the project as it was; Tab completes; Up goes back.</p>
      <div v-for="(e, k) in entries" :key="k" class="mb-1">
        <pre class="m-0 whitespace-pre-wrap text-foreground"><span class="text-label">{{ e.ephemeral ? 'test drive ' : '' }}&gt;&gt;&gt; </span>{{ e.source }}</pre>
        <pre v-for="(line, j) in e.log ?? []" :key="j" class="m-0 whitespace-pre-wrap text-label">{{ line }}</pre>
        <pre v-if="e.running" class="m-0 text-label">running…</pre>
        <pre v-else-if="e.ok && e.result !== undefined" class="m-0 whitespace-pre-wrap text-foreground">{{ shown(e.result) }}</pre>
        <pre v-if="e.ok && e.ephemeral" class="m-0 text-label">the project is as it was</pre>
        <template v-else-if="!e.ok">
          <pre v-for="(err, j) in e.errors?.length ? e.errors : [e.error]" :key="`e${j}`" class="m-0 whitespace-pre-wrap text-fail">{{ err.line ? `line ${err.line}${err.col ? `:${err.col}` : ''}: ` : '' }}{{ err.message }}</pre>
          <pre class="m-0 text-label">nothing was changed</pre>
        </template>
      </div>
    </div>
    <div ref="host" class="max-h-[40%] min-h-(--row) shrink-0 overflow-auto border-t border-border" />
  </div>
</template>
