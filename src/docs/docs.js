// The Aya Manual (docs.html), as Blender's manual reads: the contents on the left, the page in a reading column, its
// headings on the right. Pages are the repo's Markdown: the README, the manual (docs/manual, ordered by `order`), the
// design notes (docs) and the example projects. A manual page's front matter (id, title, summary, ui, operators) adds
// its summary and a Reference of the menus, panels and commands it covers; #ui=<id> opens the page that covers that
// menu or panel, as Blender's F1 opens the manual at a button. #<page>?section=<slug>&mark=<words> opens a page at a
// section with those words marked (docs.show). Key terms (docs/terms) are linked with a card on hover (terms.js).
import { marked } from 'marked';
import { pages, media, slug, readHash, terms, seeOf } from './pages.js';
import { markTerms, termCards, hideTermCard } from './terms.js';
import { followTheme } from '../ui/preferences/themes.js';
import '../style.css';
import './theme.css';
import './docs.css';

followTheme();

const SECTIONS = [
  ['Overview', (p) => p === 'README.md'],
  ['Manual', (p) => p.startsWith('docs/manual/')],
  ['Glossary', (p) => p.startsWith('docs/terms/')],
  ['For Developers', (p) => /^docs\/[^/]+\.md$/.test(p) || p.startsWith('projects/')],
];
const byOrder = (a, b) => (+a.data.order || 99) - (+b.data.order || 99) || a.title.localeCompare(b.title);
// (a page nests the pages of the folder named as it is: docs/manual/clips.md holds docs/manual/clips/*.md, to any depth)
const parentOf = (path) => { const up = path.replace(/\/[^/]+\.md$/, '.md'); return up !== path && pages[up] ? up : null; };
const childrenOf = (path) => Object.values(pages).filter((p) => parentOf(p.path) === path).sort(byOrder);
const ancestorsOf = (path) => { const up = parentOf(path); return up ? [...ancestorsOf(up), pages[up]] : []; };
const tree = SECTIONS.map(([name, test]) => [name, Object.values(pages).filter((p) => test(p.path) && !parentOf(p.path)).sort(byOrder)]);
const depthFirst = (list) => list.flatMap((p) => [p, ...depthFirst(childrenOf(p.path))]);
const order = tree.flatMap(([, list]) => depthFirst(list));
const sectionOf = (page) => tree.find(([, list]) => depthFirst(list).includes(page))?.[0];
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const link = (text, href, className = '') => el('a', { href, textContent: text, className });
const resolve = (href, from) => new URL(href, 'http://x/' + from).pathname.slice(1);
// the page that covers a menu or panel id most closely (its front matter's ui; an id ending in * covers every id with
// that prefix)
const reach = (u, id) => (u.endsWith('*') ? (id.startsWith(u.slice(0, -1)) ? u.length - 1 : -1) : u === id ? Infinity : -1);
const coverOf = (id) => Object.values(pages).map((p) => [p, Math.max(-1, ...(p.data.ui ?? []).map((u) => reach(u, id)))]).filter(([, r]) => r >= 0).sort((a, b) => b[1] - a[1])[0]?.[0];

const navLink = (page) => { const a = Object.assign(link(page.title, '#' + page.path), { title: page.data.summary || page.path }); a.dataset.path = page.path; return a; };
// a page in the contents, its own pages folded under it behind a caret
function branch(page) {
  const kids = childrenOf(page.path), li = el('li', {}, navLink(page));
  if (!kids.length) return li;
  const list = el('ul', { className: 'doc-children', hidden: true }, ...kids.map(branch));
  const caret = el('button', { type: 'button', className: 'doc-caret', ariaLabel: `Show ${page.title}'s pages`, onclick: () => fold(li, list.hidden) });
  li.classList.add('doc-parent'); li.prepend(caret); li.append(list);
  return li;
}
// the contents unfolded down to a page, every other branch folded
const foldTo = (path) => { for (const li of $('doc-tree').querySelectorAll('li.doc-parent')) { const at = li.querySelector(':scope > a').dataset.path; fold(li, path === at || path.startsWith(at.slice(0, -3) + '/')); } };
const fold = (li, open) => { li.querySelector(':scope > ul').hidden = !open; li.classList.toggle('open', open); };
function navigation() {
  $('doc-tree').replaceChildren(...tree.filter(([, list]) => list.length).map(([name, list]) => el('section', {}, el('p', { className: 'doc-caption', textContent: name }),
    el('ul', {}, ...list.map(branch)))));
  $('doc-search').oninput = ({ target }) => {
    const words = target.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = (page) => words.every((w) => `${page.title} ${page.data.summary ?? ''} ${page.body}`.toLowerCase().includes(w));
    // (deepest first: a page shows when it or a page under it matches, unfolded to show the match)
    for (const li of [...$('doc-tree').querySelectorAll('li')].reverse()) {
      const under = !!li.querySelector(':scope > ul > li:not([hidden])');
      li.hidden = !!words.length && !hits(pages[li.querySelector(':scope > a').dataset.path]) && !under;
      if (words.length && li.classList.contains('doc-parent')) fold(li, under);
    }
    if (!words.length) foldTo(readHash(location.hash.slice(1)).path);
  };
  $('doc-menu').onclick = () => $('doc-menu').setAttribute('aria-expanded', document.body.classList.toggle('nav-open'));
}

const codes = (ids) => el('p', { className: 'doc-ids' }, ...ids.map((id) => el('code', { textContent: id })));
// what a manual page's front matter adds: its summary under the title, the menus, panels and commands it covers last
function manualPage(body, data) {
  if (data.summary) body.querySelector('h1')?.after(el('div', { className: 'feature-lead' }, el('p', { className: 'feature-summary', textContent: data.summary })));
  const rows = [['Interface', data.ui], ['Commands', data.operators]].filter(([, ids]) => ids?.length);
  if (rows.length) body.append(el('h2', { textContent: 'Reference' }), el('dl', { className: 'doc-reference' }, ...rows.flatMap(([name, ids]) => [el('dt', { textContent: name }), el('dd', {}, codes(ids))])));
}

// Blender manual's look for Markdown's plain blocks: an image alone in a paragraph is a figure captioned by its alt
// text, and a quote opening with **Note**, **Tip** or **Warning** is an admonition.
function manualBlocks(body, path) {
  for (const a of body.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^[a-z]+:/.test(href)) { a.target = '_blank'; continue; }
    if (href.startsWith('#')) continue;
    const target = resolve(href, path);
    if (target in pages) a.href = '#' + target;
  }
  for (const img of body.querySelectorAll('img[src]')) {
    const target = resolve(img.getAttribute('src'), path);
    if (target in media) img.src = media[target];
    img.loading = 'lazy';
    const p = img.parentElement;
    if (p.tagName === 'P' && p.childNodes.length === 1) p.replaceWith(el('figure', {}, img, ...(img.alt ? [el('figcaption', { textContent: img.alt })] : [])));
  }
  for (const quote of body.querySelectorAll('blockquote')) {
    const kind = quote.querySelector('p:first-child > strong:first-child')?.textContent.replace(/:$/, '');
    if (!['Note', 'Tip', 'Warning'].includes(kind)) continue;
    quote.querySelector('strong').remove();
    quote.replaceWith(el('div', { className: 'admonition ' + kind.toLowerCase() }, el('p', { className: 'admonition-title', textContent: kind }), ...quote.childNodes));
  }
  for (const h of body.querySelectorAll(':scope > h2, :scope > h3')) h.id = slug(h.textContent);
}

// a glossary page: the term's picture, then where Aya explains it
function termPage(body, path) {
  const term = Object.values(terms).find((t) => t.path === path), { path: see, section } = seeOf(term);
  if (see !== path) body.append(el('p', { className: 'doc-see' }, 'Explained in ', link(pages[see]?.title ?? see, `#${see}${section ? `?section=${section}` : ''}`)));
}
// the words asked for marked in the page, the first scrolled to
function markWords(body, words) {
  const pattern = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi'), found = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (pattern.test(n.nodeValue)) found.push(n);
  for (const n of found) {
    const parts = []; let last = 0;
    for (const m of n.nodeValue.matchAll(pattern)) { parts.push(n.nodeValue.slice(last, m.index), el('mark', { className: 'doc-mark', textContent: m[0] })); last = m.index + m[0].length; }
    n.replaceWith(...parts, n.nodeValue.slice(last));
  }
  return body.querySelector('mark.doc-mark');
}

function show() {
  const hash = decodeURIComponent(location.hash.slice(1)), ui = hash.startsWith('ui=') && coverOf(hash.slice(3));
  if (ui) { history.replaceState(null, '', '#' + ui.path); }
  const at = readHash(ui ? ui.path : hash), path = at.path || 'README.md';
  const page = pages[path] ?? { path, title: 'Not found', data: {}, body: '# Not found' };
  const body = $('doc-body');
  body.innerHTML = marked.parse(page.body);
  if (path.startsWith('docs/manual/')) manualPage(body, page.data);
  if (path.startsWith('docs/terms/')) termPage(body, path);
  manualBlocks(body, path);
  const asked = at.mark && markWords(body, at.mark);
  markTerms(body, { base: '', own: path });
  const kids = childrenOf(path);
  if (kids.length) body.append(el('h2', { textContent: 'In this section', id: 'in-this-section' }), el('div', { className: 'doc-cards' },
    ...kids.map((k) => el('a', { href: '#' + k.path, className: 'doc-card' }, el('b', { textContent: k.title }), el('span', { textContent: k.data.summary ?? '' })))));
  const section = sectionOf(page);
  $('doc-crumbs').replaceChildren(link('Manual', '#'), el('span', { textContent: ` / ${section && section !== 'Manual' ? `${section} / ` : ''}` }),
    ...ancestorsOf(path).flatMap((a) => [link(a.title, '#' + a.path), el('span', { textContent: ' / ' })]), el('span', { textContent: page.title }));
  foldTo(path);
  const index = order.indexOf(page), [prev, next] = [order[index - 1], order[index + 1]];
  $('doc-pager').replaceChildren(prev && index > 0 ? el('a', { href: '#' + prev.path, className: 'prev' }, el('small', { textContent: 'Previous' }), el('span', { textContent: prev.title })) : el('span'),
    next ? el('a', { href: '#' + next.path, className: 'next' }, el('small', { textContent: 'Next' }), el('span', { textContent: next.title })) : el('span'));
  const headings = [...body.querySelectorAll(':scope > h2, :scope > h3')];
  $('doc-toc').replaceChildren(...(headings.length ? [el('p', { className: 'doc-caption', textContent: 'On this page' }), el('ul', {}, ...headings.map((h) =>
    el('li', { className: h.tagName.toLowerCase() }, Object.assign(link(h.textContent, '#' + path), { onclick: (e) => { e.preventDefault(); h.scrollIntoView(); } }))))] : []));
  for (const a of $('doc-tree').querySelectorAll('a')) a.classList.toggle('active', a.dataset.path === path);
  document.title = `${page.title} - Aya Manual`;
  document.body.classList.remove('nav-open');
  document.getElementById('doc-content').scrollTo(0, 0);
  const target = asked || (at.section ? document.getElementById(at.section) : null);
  target?.scrollIntoView({ block: at.mark ? 'center' : 'start' });
}

navigation();
termCards(document.body, { base: '' });
addEventListener('hashchange', () => { hideTermCard(); show(); });
show();
