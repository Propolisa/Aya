// The parity scoreboard as a page of its own (gym.js scoreboard rows in, HTML out), for pictures and reports: per action
// the scenarios each runtime passed, their problems a tape, their mean deepest clipping, the verdict, and what the
// second still misses.
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const STYLE = `body{margin:0;background:#1d1d1d;color:#ddd;font:13px/1.4 system-ui,sans-serif}#board{padding:12px;width:max-content;max-width:1400px}
h1{font-size:15px;margin:0 0 8px}table{border-collapse:collapse}th,td{padding:4px 10px;text-align:left;vertical-align:top;border-top:1px solid #333}
th{color:#999;font-weight:400}td.n{text-align:right;font-variant-numeric:tabular-nums}.yes{color:#7bd88f;font-weight:600}.no{color:#f0876a;font-weight:600}
.miss{color:#bbb;max-width:620px}.miss b{color:#ddd;font-weight:500}`;

export function boardHtml(name, [reference, runtime], rows) {
  const at = rows.filter((r) => r.parity).length;
  const row = (r) => `<tr><td>${escape(r.action)}</td><td class="n">${r.scenarios}</td><td class="n">${r.done[0]}</td><td class="n">${r.done[1]}</td>
<td class="n">${r.problems[0] ?? '-'}</td><td class="n">${r.problems[1] ?? '-'}</td><td class="n">${r.clipping?.[0] ?? '-'}</td><td class="n">${r.clipping?.[1] ?? '-'}</td><td class="${r.parity ? 'yes' : 'no'}">${r.parity ? 'parity' : 'not yet'}</td>
<td class="miss">${r.missed.map((m) => `<b>${escape(m.name)}</b>: ${escape(m.problems.join('; '))}`).join('<br>')}</td></tr>`;
  return `<!doctype html><meta charset="utf-8"><style>${STYLE}</style><div id="board"><h1>${escape(name)}: ${escape(runtime)} against ${escape(reference)}, ${at} of ${rows.length} actions at parity</h1>
<table><tr><th>Action</th><th>Tapes</th><th>${escape(reference)} does</th><th>${escape(runtime)} does</th><th>Problems a tape</th><th></th><th>Clipping, cm</th><th></th><th>Verdict</th><th>What it misses that ${escape(reference)} does</th></tr>
${rows.map(row).join('')}</table></div>`;
}
