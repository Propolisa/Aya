// Floating cards over an editor (FloatingCard.vue): each moved where it is dragged, or docked as a panel in the
// editor's sidebar, and kept so on this device.
import { h, reactive, watch } from 'vue';
import { PictureInPicture2 } from '@lucide/vue';
import { definePanel } from '@/ui/registry.js';
import { prefJson, setPref } from '@/store/device.js';
import { ownerOf, showRegion } from '@/ui/screen/screen.js';

const KEY = 'aya:cards:v1';
// at: each card's place (its top left within its editor, a share of the editor's width and height); docked: the cards
// shown as sidebar panels
export const cards = reactive({ at: {}, docked: {}, ...prefJson(KEY) });
watch(cards, () => setPref(KEY, { at: cards.at, docked: cards.docked }), { deep: true });

// a card docked in its editor's sidebar, on its tab, or floating again
export function dock(id, { editor, category }, on = true) {
  cards.docked[id] = on;
  const area = on && ownerOf(editor);
  if (area) showRegion(area, 'sidebar', category);
}

// A card's docked panel, in its editor's sidebar on its tab while it is docked (and `poll` holds): the card's body with
// a Float button, which floats it again where it was. Returns where it docks, for FloatingCard's `dock`.
export function defineCard({ id, label, body, editor = 'view3d', category, poll = () => true }) {
  const to = { editor, category }, float = () => dock(id, to, false);
  const component = { render: () => h('div', { class: 'flex flex-col gap-1 text-ui' }, [
    h('button', { type: 'button', class: 'flex h-row items-center gap-1 self-end rounded-widget px-1.5 text-label hover:bg-widget-hover', 'data-card-float': id, onClick: float }, [h(PictureInPicture2, { class: 'size-3.5' }), 'Float']),
    h(body)]) };
  definePanel({ id: `CARD_${id}`, editor, region: 'sidebar', category, label, poll: (ctx) => !!cards.docked[id] && poll(ctx), menu: () => [{ label: 'Float', run: float }], component });
  return to;
}
