// The panels of an editor's region whose poll passes in an area: a poll reads the command context and the area the
// region is in (ctx.area), and may read the document, which is not reactive itself, so they are asked again whenever it
// changes.
import { panels } from '@/ui/registry.js';
import { ctx, state } from '@/aya.js';

export function panelsIn(editor, region, area) {
  state.value;
  const context = Object.assign(Object.create(ctx), { area });
  return [...panels.values()].filter((p) => p.editor === editor && p.region === region && (!p.poll || p.poll(context))).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
