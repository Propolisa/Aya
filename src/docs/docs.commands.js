// The Manual as commands, for the assistant and the command palette: search it, read a page or a section, and open it
// at a section with the words that answer a question marked.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { searchDocs, readDoc, manualHash, terms } from './pages.js';

const path = z.string().meta({ description: 'A page, as docs.search gives it, e.g. docs/manual/timeline.md' });
const section = z.string().optional().meta({ description: "A section's slug, as docs.search gives it" });

defineCommand({ name: 'docs.search', label: 'Search the Manual', describe: "Search Aya's manual, glossary and design notes; the best sections first, each with a snippet", effect: 'read',
  input: z.object({ query: z.string().meta({ description: 'Words to find, e.g. "onion skins colours"' }), limit: z.number().int().min(1).max(20).default(8) }),
  run: (_, { query, limit }) => searchDocs(query, limit) });

defineCommand({ name: 'docs.read', label: 'Read a Manual Page', describe: 'Read a page of the manual as Markdown, whole or one section of it', effect: 'read',
  input: z.object({ path, section }),
  run(_, { path, section }) {
    const doc = readDoc(path, section);
    if (!doc) throw new CommandError(`no page ${path}${section ? ` with a section ${section}` : ''}; docs.search finds them`);
    return doc;
  } });

defineCommand({ name: 'docs.term', label: 'Define a Term', describe: 'What a key Aya or industry term means, briefly, and where the manual explains it', effect: 'read',
  input: z.object({ term: z.string() }),
  run(_, { term }) {
    const t = Object.values(terms).find((x) => x.forms.some((f) => f.toLowerCase() === term.toLowerCase()));
    if (!t) throw new CommandError(`no term ${term}; docs.search looks through every page`);
    return { term: t.term, kind: t.kind, meaning: t.body, see: t.see };
  } });

defineCommand({ name: 'docs.show', label: 'Show in the Manual', describe: "Open the manual for the user at a page's section, with the words that answer their question highlighted", effect: 'view',
  input: z.object({ path, section, mark: z.string().optional().meta({ description: 'Words in the section to highlight, as they appear there' }) }),
  run(_, { path, section, mark }) {
    if (!readDoc(path, section)) throw new CommandError(`no page ${path}${section ? ` with a section ${section}` : ''}`);
    window.open(`docs.html#${manualHash(path, { section, mark })}`, 'aya-manual');
    return `opened ${path}${section ? ` at ${section}` : ''}`;
  } });
