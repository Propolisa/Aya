// Key terms in a text (the Manual's pages, the assistant's replies): each term of the glossary (pages.js) drawn as a
// link to the page that explains it most, the first time it appears in a section, with a card that shows what it means
// on hover. The links are plain links, so a click opens the page and Open in New Tab works.
import { marked } from 'marked';
import { terms, seeOf, manualHash, media } from './pages.js';
import './terms.css';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const forms = Object.values(terms).flatMap((t) => t.forms.map((f) => [f, t])).sort((a, b) => b[0].length - a[0].length), termOf = new Map(forms);
const pattern = forms.length ? new RegExp(`(?<![\\w-])(${forms.map(([f]) => escape(f)).join('|')})(?![\\w-])`, 'g') : null;
const SKIP = 'a, code, pre, strong, b, h1, h2, h3, h4, h5, h6, .doc-term, .term-card, figcaption, .doc-reference, .doc-cards';

// a term's link: the Manual (docs.html) at its page and section; base '' within the Manual itself
export const termHref = (term, base = 'docs.html') => `${base}#${manualHash(seeOf(term).path, { section: seeOf(term).section })}`;

// the terms in a container's text linked; own: a page path whose own term is left plain
export function markTerms(container, { base = 'docs.html', own = '' } = {}) {
  if (!pattern) return;
  // (in document order: each text, and a new section at each h2, whose first mention of a term is linked again)
  const order = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
      if (n.tagName === 'H2') order.push('section');
      return n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) order.push(n);
  let seen = new Set();
  for (const text of order) {
    if (text === 'section') { seen = new Set(); continue; }
    const value = text.nodeValue, parts = [];
    let last = 0;
    for (const m of value.matchAll(pattern)) {
      const term = termOf.get(m[1]);
      if (seen.has(term.id) || term.path === own) continue;
      seen.add(term.id);
      parts.push(value.slice(last, m.index), Object.assign(document.createElement('a'), { className: `doc-term ${term.kind}`, href: termHref(term, base), textContent: m[1], target: base ? 'aya-manual' : '' }));
      parts.at(-1).dataset.term = term.id;
      last = m.index + m[1].length;
    }
    if (parts.length) text.replaceWith(...parts, value.slice(last));
  }
}

let card = null, hideTimer = 0, showTimer = 0;
const mediaUrl = (src, from) => media[new URL(src, `http://x/${from}`).pathname.slice(1)] ?? src;
function cardFor(term, base) {
  card ??= Object.assign(document.createElement('aside'), { className: 'term-card', hidden: true });
  if (!card.isConnected) document.body.append(card);
  const image = term.image ? `<img src="${mediaUrl(term.image, term.path)}" alt="" loading="lazy">` : '';
  card.innerHTML = `<h4>${term.term}<small>${term.kind === 'industry' ? 'industry term' : 'in Aya'}</small></h4>${image}${marked.parse(term.body)}`;
  card.append(Object.assign(document.createElement('a'), { className: 'term-open', href: termHref(term, base), target: base ? 'aya-manual' : '', textContent: 'Read more' }));
  for (const img of card.querySelectorAll('img:not([loading])')) img.src = mediaUrl(img.getAttribute('src'), term.path);
  card.onmouseenter = () => clearTimeout(hideTimer); card.onmouseleave = hide;
  return card;
}
const hide = () => { clearTimeout(showTimer); hideTimer = setTimeout(hideTermCard, 200); };
export const hideTermCard = () => { clearTimeout(showTimer); if (card) card.hidden = true; };
function show(a, base) {
  const term = terms[a.dataset.term]; if (!term) return;
  const c = cardFor(term, base), r = a.getBoundingClientRect();
  c.hidden = false;
  const below = r.bottom + 6 + c.offsetHeight < innerHeight;
  Object.assign(c.style, { left: `${Math.max(8, Math.min(r.left, innerWidth - c.offsetWidth - 8))}px`, top: `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - c.offsetHeight)}px` });
}
// term cards on hover over a container's term links (once per container): `terms` the elements naming one by data-term,
// shown after `delay` ms, `shown` called as one shows
export function termCards(container, { base = 'docs.html', terms: selector = '.doc-term', delay = 250, shown = () => {} } = {}) {
  if (container.dataset.termCards) return;
  container.dataset.termCards = '1';
  const open = (a) => { show(a, base); shown(); };
  container.addEventListener('mouseover', (e) => { const a = e.target.closest?.(selector); if (!a) return; clearTimeout(hideTimer); clearTimeout(showTimer); showTimer = setTimeout(() => open(a), delay); });
  container.addEventListener('mouseout', (e) => { if (e.target.closest?.(selector)) hide(); });
  container.addEventListener('focusin', (e) => { const a = e.target.closest?.(selector); if (a) open(a); });
  container.addEventListener('focusout', hide);
}
