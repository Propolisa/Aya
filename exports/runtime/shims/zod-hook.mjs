// A Node resolve hook giving a second copy of a module graph the defaults-only zod: a module imported with ?zod=shim
// imports zod as shims/zod.js and passes the tag on to the modules it imports
const SHIM = new URL('./zod.js', import.meta.url).href, TAG = 'zod=shim';

export async function resolve(specifier, context, next) {
  if (!context.parentURL?.includes(TAG)) return next(specifier, context);
  if (specifier === 'zod') return { url: SHIM, shortCircuit: true };
  const found = await next(specifier, context);
  return found.url.startsWith('file:') && !found.url.includes('node_modules') ? { ...found, url: `${found.url}?${TAG}` } : found;
}
