// A Lucide icon by its name ("thumbs-up"), loaded when first shown, for icons named in data: none for a name it lacks.
import { defineAsyncComponent } from 'vue';

const loaders = import.meta.glob('/node_modules/@lucide/vue/dist/esm/icons/*.mjs', { import: 'default' }), made = new Map();
export const iconNamed = (name) => {
  const load = name && loaders[`/node_modules/@lucide/vue/dist/esm/icons/${name}.mjs`];
  return load ? made.get(name) ?? made.set(name, defineAsyncComponent(load)).get(name) : null;
};
