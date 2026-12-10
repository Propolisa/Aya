<script setup>
// Markdown written for the user (the assistant's replies): drawn with the Manual's key terms linked, each with its card
// on hover, and links to manual pages opening the Manual. Raw HTML in it is shown as text.
import { Marked } from 'marked';
import { ref, watchPostEffect } from 'vue';
import { pages, manualHash } from './pages.js';
import { markTerms, termCards } from './terms.js';

const props = defineProps({ text: { type: String, required: true } });
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const markdown = new Marked({ renderer: { html: ({ text }) => escape(text) } });
const root = ref(null);

watchPostEffect(() => {
  const el = root.value;
  if (!el) return;
  el.innerHTML = markdown.parse(props.text);
  for (const a of el.querySelectorAll('a[href]')) {
    const [path, section] = a.getAttribute('href').split('#');
    if (path in pages) a.href = `docs.html#${manualHash(path, { section })}`;
    a.target = 'aya-manual';
  }
  markTerms(el);
  termCards(el);
});
</script>

<template>
  <div ref="root" class="doc-text" />
</template>

<style scoped>
.doc-text :deep(p) { margin: 0 0 0.5em; }
.doc-text :deep(p:last-child) { margin-bottom: 0; }
.doc-text :deep(ul), .doc-text :deep(ol) { margin: 0 0 0.5em; padding-left: 1.2em; }
.doc-text :deep(code) { font-size: 0.92em; padding: 0 3px; border-radius: 3px; background: var(--secondary); }
.doc-text :deep(a:not(.doc-term)) { color: var(--text-hi); }
</style>
