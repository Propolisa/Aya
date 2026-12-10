// Clips named and tagged. A Clip's key stays its identity (strips play it by key); its name is what it is called. Tags
// are words on a Clip, each in a colour: its own when one is set (a Tag in Global, so every project shares it), else one
// made from the tag itself, so a tag looks the same wherever it shows. Tags in use are offered as one is typed.
import { computed } from 'vue';
import { z } from 'zod';
import { state } from '@/aya.js';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineType } from '../core/doc.js';
import { GLOBAL, globalCollection } from '../core/global.js';
import { parsePath } from '../core/paths.js';
import { clipAt, clipKeys, keptResolver } from './library.js';
import { chosen, setIn } from './clips.commands.js';

export const Tag = defineType({
  name: 'Tag', collection: 'tags', schema: z.object({ colour: z.string().regex(/^#[0-9a-f]{6}$/i).optional().meta({ description: "The tag's colour, over the one made from its name" }) }),
  describe: 'A word Clips are tagged with, and its colour',
});

// ---- colours: a hue from the tag's letters (FNV-1a), at one lightness and saturation so every tag reads alike
const SATURATION = 0.55, LIGHTNESS = 0.5;
function hashed(tag) {
  let h = 2166136261; for (const c of tag) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const hue = (h >>> 0) % 360, a = SATURATION * Math.min(LIGHTNESS, 1 - LIGHTNESS);
  const channel = (n) => { const k = (n + hue / 30) % 12; return Math.round(255 * (LIGHTNESS - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return `#${[0, 8, 4].map((n) => channel(n).toString(16).padStart(2, '0')).join('')}`;
}
// a colour made from a name, as a tag's is (markers have them)
export const nameColour = hashed;
export const tagColour = (tag) => globalCollection('tags')[tag]?.colour ?? hashed(tag);
export const ownColour = (tag) => !!globalCollection('tags')[tag]?.colour;

// every tag in use, the most used first (a Tag kept for its colour counts as used)
export const tagsInUse = computed(() => {
  const data = state.value, resolve = keptResolver(data), count = new Map(Object.keys(globalCollection('tags')).map((t) => [t, 0]));
  for (const key of clipKeys(data)) for (const t of resolve(key)?.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
});
// a tag as typed: trimmed, its spaces single
export const tidyTag = (tag) => tag.trim().replace(/\s+/g, ' ');

// ---- the commands
const ClipPath = z.string().optional().meta({ description: 'The Clip, by its data path (clips["<key>"]); the Clip shown in the Clip editor when left out' });
function clipPath(ctx, given) {
  const path = given ?? chosen.clip(), keys = path && parsePath(path);
  if (!keys || keys[0] !== 'clips' || keys.length !== 2) throw new CommandError('a Clip, by clips["<key>"]');
  if (!clipAt(ctx.doc.data, path)) throw new CommandError(`no Clip at ${path}`);
  return keys;
}
defineCommand({
  name: 'clip.name_set', label: 'Name Clip', effect: 'edit', describe: 'Name a Clip; its key, which strips play it by, stays',
  input: z.object({ path: ClipPath, name: z.string().min(1) }),
  run: (ctx, { path, name }) => setIn(ctx, [...clipPath(ctx, path), 'name'], name.trim()),
});
defineCommand({
  name: 'clip.tags_set', label: 'Tag Clip', effect: 'edit', describe: "Set a Clip's tags, in order (each trimmed, each once)",
  input: z.object({ path: ClipPath, tags: z.array(z.string()) }),
  run: (ctx, { path, tags }) => setIn(ctx, [...clipPath(ctx, path), 'tags'], [...new Set(tags.map(tidyTag).filter(Boolean))]),
});
defineCommand({
  name: 'tag.colour_set', label: 'Tag Colour', effect: 'edit', describe: "Set a tag's colour, for every Clip and project; none gives it back the colour made from its name",
  input: z.object({ tag: z.string().min(1), colour: z.string().regex(/^#[0-9a-f]{6}$/i).nullable() }),
  run: (ctx, { tag, colour }) => ctx.doc.setIn(GLOBAL, ['tags', tidyTag(tag)], colour ? { colour } : null),
});
