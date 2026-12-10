// Floor marker sheets to print: one marker a page at its true size, the sheet's number, a 10 cm ruler to check the
// print's scale, on A4 or Letter (the locale's, switchable on the page), as many sheets as wanted
import { SIDE, CELLS, SHEETS, cellsOf } from './markers.js';

const PAPERS = { a4: { name: 'A4', width: 210, height: 297 }, letter: { name: 'Letter', width: 215.9, height: 279.4 } };
// (regions that print on Letter)
const LETTER = ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'GT', 'CR', 'PA', 'DO', 'PR', 'SV', 'NI', 'HN'];
export const paperOf = (locale = navigator.language) => (LETTER.includes(new Intl.Locale(locale).maximize().region) ? 'letter' : 'a4');

const side = SIDE * 1000, cell = side / CELLS;
const markerOf = (id) => `<svg class="marker" viewBox="0 0 ${CELLS} ${CELLS}" shape-rendering="crispEdges"><rect width="${CELLS}" height="${CELLS}" fill="#000"/>${cellsOf(id).map((white, i) => (white ? `<rect x="${i % CELLS}" y="${Math.floor(i / CELLS)}" width="1" height="1" fill="#fff"/>` : '')).join('')}</svg>`;
const rulerOf = () => `<svg class="ruler" viewBox="0 -1 100 12"><text x="0" y="10.5">0</text><text x="100" y="10.5" text-anchor="end">10 cm</text>${Array.from({ length: 21 }, (_, i) => `<line x1="${i * 5}" x2="${i * 5}" y1="0" y2="${i % 2 ? 3 : 6}"/>`).join('')}<line x1="0" x2="100" y1="0" y2="0"/></svg>`;
const sheetOf = (id) => `<section class="sheet" data-n="${id}">${markerOf(id)}<div class="number">${id + 1}</div><div class="label">Sheet ${id + 1} · Aya floor marker</div>${rulerOf()}<div class="label">This ruler measures 10 cm. Print at 100% (actual size). Lay it on the floor for higher cameras, or tape it upright facing chest-height ones.</div></section>`;

// the page, for `paper` and `count` sheets to start with
export function pageOf(paper = paperOf(), count = 2) {
  const css = Object.entries(PAPERS).map(([key, p]) => `body.${key} .sheet { width: ${p.width}mm; height: ${p.height}mm; padding-top: ${(p.width - side) / 2}mm; }`).join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Aya floor markers</title><style id="page">@page { size: ${PAPERS[paper].name}; margin: 0; }</style><style>
* { box-sizing: border-box; margin: 0; }
body { font: 14px system-ui, sans-serif; color: #111; background: #555; }
.bar { position: sticky; top: 0; display: flex; gap: 12px; align-items: center; padding: 10px 16px; background: #222; color: #eee; }
.bar select, .bar button { font: inherit; padding: 4px 10px; }
.sheet { margin: 16px auto; background: #fff; display: flex; flex-direction: column; align-items: center; gap: 4mm; }
.marker { width: ${side}mm; height: ${side}mm; display: block; }
.number { font-size: 22mm; font-weight: 700; line-height: 1; margin-top: 4mm; }
.label { font-size: 3.6mm; max-width: ${side}mm; text-align: center; color: #333; }
.ruler { width: 100mm; height: 12mm; stroke: #000; stroke-width: 0.3; overflow: visible; }
.ruler text { stroke: none; font-size: 3.2px; }
${css}
.sheet[hidden] { display: none; }
@media print { body { background: none; } .bar { display: none; } .sheet { margin: 0; break-after: page; } }
</style></head><body class="${paper}">
<div class="bar"><label>Paper <select id="paper">${Object.entries(PAPERS).map(([key, p]) => `<option value="${key}"${key === paper ? ' selected' : ''}>${p.name}</option>`).join('')}</select></label>
<label>Sheets <select id="count">${Array.from({ length: SHEETS }, (_, i) => `<option${i + 1 === count ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
<button id="print">Print</button><span>Each sheet has its own marker. Lay them on the floor for higher cameras, or tape them upright facing chest-height ones, each where two or more cameras see it.</span></div>
${Array.from({ length: SHEETS }, (_, id) => sheetOf(id)).join('\n')}
<script>
const names = ${JSON.stringify(Object.fromEntries(Object.entries(PAPERS).map(([k, p]) => [k, p.name])))};
const show = () => { const paper = document.getElementById('paper').value, count = +document.getElementById('count').value; document.body.className = paper; document.getElementById('page').textContent = '@page { size: ' + names[paper] + '; margin: 0; }'; document.querySelectorAll('.sheet').forEach((s) => { s.hidden = +s.dataset.n >= count; }); };
document.getElementById('paper').onchange = show; document.getElementById('count').onchange = show; document.getElementById('print').onclick = () => print(); show();
</script></body></html>`;
}
// the page opened in a new tab, ready to print
export function printSheets(count = 2) {
  const url = URL.createObjectURL(new Blob([pageOf(paperOf(), count)], { type: 'text/html' }));
  // (its own page, so the print dialog never stalls Aya and the cameras it holds)
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
