// Node loads Aya's modules as Vite serves them, for tests of the interface's logic: '@/' is src/, and import.meta.glob
// finds nothing (a test imports what it needs). node --import ./scripts/node-vite.mjs <test>
import { registerHooks } from 'node:module';

const SRC = new URL('../src/', import.meta.url).href, ALIASES = { '@/': SRC };
const aliased = (specifier) => Object.entries(ALIASES).reduce((s, [alias, to]) => (s.startsWith(alias) ? to + s.slice(alias.length) : s), specifier);

registerHooks({
  resolve: (specifier, context, next) => next(aliased(specifier), context),
  load: (url, context, next) => {
    const loaded = next(url, context);
    return url.startsWith(SRC) ? { ...loaded, source: String(loaded.source).replace(/import\.meta\.glob\([^)]*\)/g, '({})') } : loaded;
  },
});
