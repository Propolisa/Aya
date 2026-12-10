// Aya's documentation as data, for the Manual (docs.js), the app's term cards (terms.js) and the docs commands the
// assistant uses (docs.commands.js): the repo's Markdown pages (the README, the manual, design notes, the examples) cut
// into sections at their headings, and the glossary's terms (docs/terms/<id>.md: term, aliases, see, image).
import { frontMatter } from './front-matter.js';

const raw = Object.fromEntries(Object.entries(import.meta.glob(['../../README.md', '../../docs/**/*.md', '../../projects/README.md'], { query: '?raw', import: 'default', eager: true }))
  .map(([path, text]) => [path.slice(6), text]));
export const media = Object.fromEntries(Object.entries(import.meta.glob('../../docs/media/**/*', { query: '?url', import: 'default', eager: true })).map(([path, url]) => [path.slice(6), url]));

export const slug = (text) => text.toLowerCase().replace(/[`*_]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
const sectionsOf = (body) => {
  const out = [{ heading: '', slug: '', level: 1, text: '' }];
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^(#{2,3})\s+(.+)/);
    if (h) out.push({ heading: h[2].trim(), slug: slug(h[2]), level: h[1].length, text: '' });
    else out.at(-1).text += `${line}\n`;
  }
  return out;
};

export const pages = Object.fromEntries(Object.entries(raw).map(([path, text]) => {
  const { data, body } = frontMatter(text);
  return [path, { path, data, body, title: data.title || body.match(/^#\s+(.+)/m)?.[1] || path, sections: sectionsOf(body) }];
}));

// the glossary: { id: { id, term, forms (the term and its aliases, as they appear in text), see, image, body } }
export const terms = Object.fromEntries(Object.values(pages).filter((p) => p.path.startsWith('docs/terms/')).map((p) => {
  const id = p.path.slice('docs/terms/'.length, -3);
  return [id, { id, term: p.data.term ?? p.title, forms: [p.data.term ?? p.title, ...(p.data.aliases ?? [])], see: p.data.see ?? p.path, image: p.data.image ?? null, kind: p.data.kind ?? 'aya', body: p.body.replace(/^#\s+.+\n?/m, '').trim(), path: p.path }];
}));

// a location in the Manual: a page, a section of it and words to mark there, as docs.html's address reads it
export const manualHash = (path, { section = '', mark = '' } = {}) => {
  const query = new URLSearchParams({ ...(section && { section }), ...(mark && { mark }) }).toString();
  return `${path}${query ? `?${query}` : ''}`;
};
export const readHash = (hash) => { const [path, query = ''] = hash.split('?'); const q = new URLSearchParams(query); return { path, section: q.get('section') ?? '', mark: q.get('mark') ?? '' }; };
// a term's page and section ("docs/manual/timeline.md?section=clips")
export const seeOf = (term) => readHash(term.see);

const plain = (text) => text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_>#|]/g, '').replace(/\s+/g, ' ').trim();
// the sections that answer a query best: every word must appear; a title or heading counts more than the text, and the
// manual and glossary, written for users, more than notes for developers
const WEIGHT = [['docs/manual/', 4], ['docs/terms/', 3]];
export function searchDocs(query, limit = 8) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const page of Object.values(pages)) for (const s of page.sections) {
    const title = page.title.toLowerCase(), heading = s.heading.toLowerCase(), text = plain(s.text).toLowerCase();
    if (!words.every((w) => title.includes(w) || heading.includes(w) || text.includes(w))) continue;
    const score = words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (heading.includes(w) ? 4 : 0) + Math.min(text.split(w).length - 1, 5), 0) + (WEIGHT.find(([p]) => page.path.startsWith(p))?.[1] ?? 0);
    const flat = plain(s.text), at = Math.max(0, flat.toLowerCase().indexOf(words[0]) - 60);
    hits.push({ path: page.path, title: page.title, section: s.slug, heading: s.heading, score, snippet: `${at ? '...' : ''}${flat.slice(at, at + 200)}${flat.length > at + 200 ? '...' : ''}` });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

// a page's Markdown, whole or one section of it (its slug, as docs.search gives it)
export function readDoc(path, section = '') {
  const page = pages[path];
  if (!page) return null;
  if (!section) return { path, title: page.title, text: page.body };
  const s = page.sections.find((x) => x.slug === section);
  return s && { path, title: page.title, section, text: `${'#'.repeat(s.level)} ${s.heading}\n${s.text}` };
}
