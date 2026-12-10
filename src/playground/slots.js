// Where each playground panel's rows show: its sidebar panel while one is on screen, else the scene's hidden holder.
// The stage holds these elements, so they are moved, never made twice.
import { defineComponent, h, onBeforeUnmount, onMounted, shallowReactive, useTemplateRef } from 'vue';

export const slots = shallowReactive(new Map());
export const panelSlot = (title) => defineComponent({
  name: 'PlaygroundPanelSlot',
  setup() {
    const el = useTemplateRef('el');
    onMounted(() => slots.set(title, el.value));
    onBeforeUnmount(() => slots.delete(title));
    return () => h('div', { ref: 'el', class: 'playground flex min-w-0 flex-col gap-(--panel-gap) text-ui' });
  },
});
