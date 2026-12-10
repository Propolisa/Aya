<script setup>
// The Training editor: a run told as it happens. The clips arrive by set and the quality pass marks each; the latest
// play as training read them; each cycle's clock is set to one phase; the basis keeps the terms carrying the energy;
// then the motion space forms (the PCA's passes settling, k-means colouring it into actions, the covariance field's
// anchors as a density), with the run's stages and its convergence under it, scrubbable back through the run. By Type
// colours the space by the action taxonomy (src/corpus/taxonomy), the moves as markers of their own, or (dev only) by
// the semantic search's labels or where the two agree; By Speed as a continuum, both with the k-means split as outlines; Coverage lists what the corpus holds of each type. A model
// build adds its settings, styles, moves and levels; a learned network its losses, size, cost and errors, and a cycle
// decoded beside its original. Hovering anything that stands for a clip previews it (PreviewPane.vue).
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { run as command } from '@/aya.js';
import { play } from '@/motions/player.js';
import { jointMotion, keyOf, LABEL } from '@/motions/clips.js';
import { player, run, advance, seek, open, retargetedItem, itemOf } from './training.js';
import { library } from '@/motions/library.js';
import { openClip } from '@/data/data.js';
import { available as searchable, index as searchIndex, tagged } from '@/semantic/search.js';
import { searchTags, searchLabels, agreement, sameType } from './search-labels.js';
import { STATUS } from './run.js';
import { createSpace } from './space.js';
import { tokens, fit, drawMosaic, drawPhase, drawBasis, drawFit, drawSpark, drawStages, drawLosses, drawJoints, drawMoves, seriesToken, SERIES, STATUS_TOKEN, LOSS_TOKEN } from './draw.js';
import PreviewPane from './PreviewPane.vue';
import { PRESETS, shown } from '../corpus/taxonomy/taxonomy.js';
import { hullOf } from './hull.js';

const root = useTemplateRef('root'), spaceEl = useTemplateRef('space'), overEl = useTemplateRef('over'), mosaicEl = useTemplateRef('mosaic'), phaseEl = useTemplateRef('phase'), basisEl = useTemplateRef('basis'), fitEl = useTemplateRef('fit'), stagesEl = useTemplateRef('stages'), lossEl = useTemplateRef('loss'), jointsEl = useTemplateRef('joints'), movesEl = useTemplateRef('moves');
const sparks = ref([]), flows = ref([]), narrow = ref(false), hover = shallowRef(null), hoverPoint = ref(-1), tick = ref(0);
let space = null, C = null, frame = 0, last = performance.now(), drawn = 0, cellAt = () => -1, timeAt = () => 0, colourKey = null, pointsShown = null, flowKey = '';
const colour = ref('auto'), preset = ref('actions'), hidden = ref(new Set()), hoverMark = ref(-1), group = ref('taxonomy'), semantic = shallowRef(null);

// ---- each point's colour: by its clip's set until k-means has labelled it, then by its action; or by the level keeping it
const rgba = (token) => space.tokenColour(token);
const TIERS = ['low', 'medium', 'high'];
const byTier = (r) => colour.value === 'tier' && !!r.order?.ranks.length;
const byType = (r) => (colour.value === 'type' || colour.value === 'auto') && !!r.labels;
const bySpeed = (r) => colour.value === 'speed' && !!r.points?.speed;
const byAction = (r) => !byTier(r) && !byType(r) && !bySpeed(r) && (colour.value === 'action' || (colour.value === 'auto' && !!r.points && r.clusters?.labels.length === r.points.ids.length));
const coloursKey = (r) => (byAction(r) ? r.clusters?.labels : `${colour.value} ${r.points?.ids.length} ${!!r.order} ${!!r.labels} ${preset.value} ${[...hidden.value]} ${group.value} ${!!semantic.value?.ix}`);
// (a cycle's level: the lowest whose prefix of atoms holds it)
const tierOf = (r, i) => TIERS.findIndex((t) => r.order.ranks[i] < r.order.tiers[t]);
function colours(r) {
  const p = r.points, actions = byAction(r), tiers = byTier(r), palette = Array.from({ length: SERIES + 1 }, (_, i) => rgba(seriesToken(i))), out = new Float32Array(4 * p.ids.length);
  if (byType(r)) return typeColours(r, palette, out);
  if (bySpeed(r)) return speedColours(r, out);
  for (let i = 0; i < p.ids.length; i++) out.set(palette[Math.min(SERIES, tiers ? tierOf(r, p.ids[i]) : actions ? r.clusters?.labels[i] ?? SERIES : r.clips.set[p.clip[i]] ?? SERIES)], 4 * i);
  return out;
}

// ---- the labels the map groups by: the taxonomy's, the semantic search's (its windows over each cycle and move, dev
// only), or where both agree
const GROUPINGS = { taxonomy: 'Taxonomy', search: 'Search Labels', agreement: 'Agreement' };
const LICENCE = 'Search labels come from Motion Patches (CC BY-NC 4.0): for this dev view only, never fed to training, the model or an export';
function groupBy(g) {
  group.value = g;
  if (g !== 'taxonomy' && !semantic.value) semantic.value = { loading: Promise.all([searchIndex(), tagged()]).then(([ix, tags]) => { semantic.value = { ix, tags }; }, (e) => { semantic.value = { error: e.message }; }) };
}
const memo = (keyOf, make) => { let last = null; return (r) => { const key = keyOf(r); if (!last || key.some((k, i) => k !== last.key[i])) last = { key, value: make(r) }; return last.value; }; };
const searchedOf = memo((r) => [r.points.clip, r.marks, semantic.value, library.value], (r) => {
  const { ix, tags } = semantic.value, keys = new Map(), keyAt = (c) => (keys.has(c) ? keys.get(c) : keys.set(c, itemOf(r, c) && keyOf(itemOf(r, c))).get(c));
  const items = (clip, spans) => Array.from(clip, (c, i) => ({ key: keyAt(c), span: [spans[2 * i], spans[2 * i + 1]] }));
  return searchLabels(searchTags(ix, tags, items(r.points.clip, r.points.spans)), searchTags(ix, tags, r.marks ? items(r.marks.clip, r.marks.spans) : []), tags.threshold);
});
const agreedOf = memo((r) => [r.labels, searchedOf(r), preset.value], (r) => agreement(r.labels, searchedOf(r), sameType((id) => shown(id, PRESETS[preset.value]) ?? id)));
const grouped = (r) => (group.value === 'taxonomy' || !semantic.value?.ix || !r.points ? r.labels : group.value === 'search' ? searchedOf(r) : agreedOf(r));

// ---- the types: each as the preset shows it, most cycles and moves first, the first SERIES coloured; a type keeps its
// colour in every grouping (the taxonomy's order, then the types only search finds)
const typeAt = (L, k) => (k < 0 ? null : shown(L.types[k].id, PRESETS[preset.value]));
function counted(L) {
  const count = new Map(), add = (k, field) => { const id = typeAt(L, k); if (!id) return; const c = count.get(id) ?? count.set(id, { id, cycles: 0, moves: 0 }).get(id); c[field]++; };
  L.points.forEach((k) => add(k, 'cycles')); L.marks.forEach((k) => add(k, 'moves'));
  return [...count.values()].sort((a, b) => b.cycles + b.moves - a.cycles - a.moves);
}
const types = computed(() => {
  const r = run.value; if (!r.labels) return [];
  const L = grouped(r), listed = counted(L), order = counted(r.labels).map((t) => t.id);
  listed.forEach((t) => order.includes(t.id) || order.push(t.id));
  const name = (id) => L.types.find((t) => t.id === id)?.name ?? r.labels.coverage.types[id]?.name ?? id;
  return listed.map((t) => { const slot = Math.min(order.indexOf(t.id), SERIES); return { ...t, name: name(t.id), slot, token: seriesToken(slot) }; });
});
const slotOf = computed(() => new Map(types.value.map((t) => [t.id, t.slot])));
const typeShown = (id) => !!id && !hidden.value.has(id);
function typeColours(r, palette, out) {
  // (a disagreement in its taxonomy colour, marked by a diamond over it)
  const L = grouped(r);
  L.points.forEach((k, i) => {
    const id = L.disagree?.[i] ? typeAt(r.labels, r.labels.points[i]) : typeAt(L, k); out.set(palette[id ? slotOf.value.get(id) ?? SERIES : SERIES], 4 * i);
    if (!typeShown(id)) out[4 * i + 3] = 0.1;
  });
  return out;
}
const toggleType = (id) => { const h = new Set(hidden.value); if (h.has(id)) h.delete(id); else h.add(id); hidden.value = h; };
const nextPreset = () => { const ids = Object.keys(PRESETS); preset.value = ids[(ids.indexOf(preset.value) + 1) % ids.length]; hidden.value = new Set(); };

// ---- speed as a continuum: slow to fast along three of the series, over the middle 96% of the cycles
const RAMP = ['series-1', 'series-4', 'series-8'];
const speedRange = computed(() => { const v = run.value.points?.speed; if (!v?.length) return [0, 1]; const s = Float32Array.from(v).sort(); return [s[Math.floor(s.length * 0.02)], s[Math.floor(s.length * 0.98)]]; });
function speedColours(r, out) {
  const stops = RAMP.map(rgba), [lo, hi] = speedRange.value;
  r.points.speed.forEach((v, i) => {
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1))) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t)), w = t - k;
    for (let c = 0; c < 4; c++) out[4 * i + c] = stops[k][c] + (stops[k + 1][c] - stops[k][c]) * w;
  });
  return out;
}
const COLOURS = { auto: 'Auto', set: 'By Set', action: 'By Action', type: 'By Type', speed: 'By Speed', tier: 'By Level' };
const AVAILABLE = { tier: (r) => r.order, type: (r) => r.labels, speed: (r) => r.points?.speed };
const colourModes = computed(() => Object.keys(COLOURS).filter((m) => AVAILABLE[m]?.(run.value) ?? true));
const legend = computed(() => {
  const r = run.value;
  if (byType(r)) {
    const list = types.value.map((t) => ({ id: t.id, label: `${t.name} (${t.cycles}${t.moves ? ` + ${t.moves} moves` : ''})`, token: t.token, off: hidden.value.has(t.id) })), L = grouped(r);
    return L.disagree ? [...list, { label: `Disagree (${L.both - L.agree})`, token: 'foreground', diamond: true }] : list;
  }
  if (bySpeed(r)) return [];
  if (byTier(r)) return TIERS.map((t, i) => ({ label: i ? `${t} adds` : `${t} (every level)`, token: seriesToken(i) }));
  return byAction(r) ? (r.actions.length ? r.actions.map((a, i) => ({ label: `${a.name} (${a.members})`, token: seriesToken(i) })) : Array.from({ length: r.clusters?.k ?? 0 }, (_, i) => ({ label: `cluster ${i + 1}`, token: seriesToken(i) })))
    : r.sets.map((s, i) => ({ label: LABEL[s] ?? s, token: seriesToken(i) }));
});

// ---- what the space shows now, in a line
const caption = computed(() => {
  const r = run.value, p = r.points, k = r.clusters, split = typeof k?.silhouette === 'number' ? `; dashed: the k-means split into ${k.k}, silhouette ${k.silhouette.toFixed(2)}` : '';
  const L = p && byType(r) && grouped(r);
  if (semantic.value?.error && group.value !== 'taxonomy') return `no search labels: ${semantic.value.error}`;
  if (L?.disagree) return `taxonomy and search agree on ${L.agree} of the ${L.both} cycles and moves both label (${Math.round((100 * L.agree) / (L.both || 1))}%); diamonds where they disagree, click one to open its clip in Data`;
  if (L && L !== r.labels) return `${types.value.length} action types over ${p.ids.length} cycles by semantic search: the best vocabulary type of the windows over each, unlabelled under ${semantic.value.tags.threshold} or outside the taxonomy`;
  if (L && group.value !== 'taxonomy') return 'loading the search index';
  if (p && byType(r)) return `${types.value.length} action types over ${p.ids.length} cycles${r.marks ? ` and ${r.marks.kinds.length} moves (diamonds)` : ''}, each by its moment's label from metadata or the detectors${split}`;
  if (p && bySpeed(r)) return `each cycle by its speed, ${speedRange.value[0].toFixed(1)} to ${speedRange.value[1].toFixed(1)} m/s${split}`;
  if (!p) return r.stages.length ? `the space forms once the clips are read (${r.stages.at(-1).stage})` : player.status || 'no run';
  const anchors = r.field ? `; ${r.field.centres.length / r.field.dims} covariance anchors` : '';
  if (r.trains === 'learned') return `the compressor's code for each cycle, its two widest directions (${Math.round((p.explained?.[0] + p.explained?.[1]) * 100)}% of their spread)`;
  if (r.trains === 'build') return k ? `${k.k - 1} gaits by speed (the build's actions), styled cycles apart${anchors}` : `the ${r.settings.pipeline?.latent?.method ?? ''} latent, its first two axes${anchors}`;
  if (k?.iteration !== null && k?.iteration !== undefined) return `k-means, ${k.k} actions: pass ${k.iteration + 1}, each cycle joins its nearest centre`;
  if (k) return `${k.k} actions, silhouette ${k.silhouette?.toFixed(2) ?? '?'}${r.field ? `; ${r.field.centres.length / r.field.dims} field anchors` : ''}`;
  const share = p.explained ? `, ${Math.round((p.explained[0] + p.explained[1]) * 100)}% of the spread shown` : '';
  return p.iteration >= 0 ? `PCA pass ${p.iteration + 1}: the components turning toward the cycles' widest spread` : `PCA settled${share}`;
});

// ---- the space's overlay: the field as density, the actions' names, the hovered point
function drawOver(r) {
  const { ctx } = fit(overEl.value);
  if (r.field && space) {
    const { dims, centres, width } = r.field, px = space.pxPerUnit(0) * width;
    for (let a = 0; a < centres.length / dims; a++) {
      const at = space.toScreen([centres[dims * a], centres[dims * a + 1]]); if (!at || !px) continue;
      const g = ctx.createRadialGradient(at[0], at[1], 0, at[0], at[1], px);
      g.addColorStop(0, `color-mix(in srgb, ${C.foreground} 9%, transparent)`); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(at[0] - px, at[1] - px, 2 * px, 2 * px);
      ctx.fillStyle = C['muted-foreground']; ctx.fillRect(at[0] - 2, at[1] - 0.5, 4, 1); ctx.fillRect(at[0] - 0.5, at[1] - 2, 1, 4);
    }
  }
  const continuum = byType(r) || bySpeed(r);
  if (continuum && space) drawSplit(ctx, r);
  if (r.marks && space) drawMarks(ctx, r);
  if (byType(r) && grouped(r).disagree && space) drawDisagreements(ctx, r, grouped(r).disagree);
  const names = continuum ? (byType(r) ? typeCentres(r) : []) : r.actions.map((a, i) => ({ at: a.map, text: a.name, token: seriesToken(i) }));
  const placed = [];
  for (const { at: map, text, token } of names) {
    const at = space?.toScreen(map); if (!at) continue;
    const w = ctx.measureText(text).width + 10;
    // (a label that would cover one already placed moves down a row)
    while (placed.some(([x, y, pw]) => Math.abs(x - at[0]) < (w + pw) / 2 && Math.abs(y - at[1]) < 17)) at[1] += 17;
    placed.push([at[0], at[1], w]);
    ctx.fillStyle = C['view-back']; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.roundRect(at[0] - w / 2, at[1] - 9, w, 16, 3); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = C[token]; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = C.foreground; ctx.fillText(text, at[0] - w / 2 + 5, at[1] + 3);
  }
  if (r.styles?.origin && space) drawStyles(ctx, r.styles);
  const at = hoverMark.value >= 0 && r.marks ? space?.toScreen(markAt(r, hoverMark.value)) : hoverPoint.value >= 0 && space?.worldToScreen(hoverPoint.value);
  if (at) { ctx.strokeStyle = C.foreground; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(at[0], at[1], 6, 0, 7); ctx.stroke(); }
}
// the k-means split as thin dashed outlines: each cluster's hull, in map units so it moves with the view
let hulls = null;
function drawSplit(ctx, r) {
  const k = r.clusters; if (!k || k.iteration !== null || k.labels.length !== r.points.ids.length) return;
  if (hulls?.labels !== k.labels || hulls.coords !== r.points.coords) hulls = { labels: k.labels, coords: r.points.coords, list: Array.from({ length: k.k }, (_, j) => hullOf(r.points.coords, (i) => k.labels[i] === j)) };
  ctx.lineWidth = 1; ctx.globalAlpha = 0.7; ctx.setLineDash([3, 3]);
  hulls.list.forEach((hull, j) => {
    const at = hull.map((p) => space.toScreen(p)); if (at.length < 3 || at.some((p) => !p)) return;
    ctx.strokeStyle = C[seriesToken(j)]; ctx.beginPath(); at.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath(); ctx.stroke();
    const top = at.reduce((a, p) => (p[1] < a[1] ? p : a)); ctx.fillStyle = C[seriesToken(j)]; ctx.fillText(`k-means ${j + 1}`, top[0] + 4, top[1] - 3);
  });
  ctx.setLineDash([]); ctx.globalAlpha = 1;
}
// the moves as hollow diamonds, coloured by type in By Type
const markAt = (r, m) => [r.marks.coords[r.marks.dims * m], r.marks.coords[r.marks.dims * m + 1]];
function drawMarks(ctx, r) {
  const L = byType(r) && grouped(r), size = 4; ctx.lineWidth = 1.3;
  for (let m = 0; m < r.marks.kinds.length; m++) {
    const id = L ? typeAt(L, L.marks[m]) : null, off = L?.markDisagree?.[m]; if (L && !typeShown(id) && !off) continue;
    const at = space.toScreen(markAt(r, m)); if (!at) continue;
    ctx.strokeStyle = off ? C.foreground : L ? C[seriesToken(slotOf.value.get(id))] : C.foreground; ctx.globalAlpha = L ? 0.95 : 0.5;
    diamond(ctx, at, size);
  }
  ctx.globalAlpha = 1;
}
function diamond(ctx, [x, y], size = 4) { ctx.beginPath(); ctx.moveTo(x, y - size); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.lineTo(x - size, y); ctx.closePath(); ctx.stroke(); }
function drawDisagreements(ctx, r, disagree) {
  ctx.strokeStyle = C.foreground; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.95;
  disagree.forEach((d, i) => { const at = d && space.worldToScreen(i); if (at) diamond(ctx, at); });
  ctx.globalAlpha = 1;
}
// each type's name at the centre of its cycles and moves (the median, so a few far ones cannot pull it), the larger
// types only
const NAMED_TYPES = 12;
let centres = null;
function typeCentres(r) {
  const key = [grouped(r), r.points.coords, preset.value, hidden.value];
  if (!centres || centres.key.some((k, i) => k !== key[i])) centres = { key, list: centresOf(r) };
  return centres.list;
}
function centresOf(r) {
  const L = grouped(r), at = new Map(), add = (k, x, y) => { const id = typeAt(L, k); if (typeShown(id)) (at.get(id) ?? at.set(id, []).get(id)).push([x, y]); };
  L.points.forEach((k, i) => add(k, r.points.coords[r.points.dims * i], r.points.coords[r.points.dims * i + 1]));
  r.marks?.kinds.forEach((_, m) => add(L.marks[m], ...markAt(r, m)));
  const least = Math.max(5, 0.01 * r.points.ids.length), median = (v) => v.sort((a, b) => a - b)[v.length >> 1];
  return types.value.filter((t) => (at.get(t.id)?.length ?? 0) >= least).slice(0, NAMED_TYPES).map((t) => ({ at: [0, 1].map((e) => median(at.get(t.id).map((p) => p[e]))), text: t.name, token: t.token }));
}
// each style's direction from Neutral's centre, the longest named
const NAMED = 4;
function drawStyles(ctx, { origin, styles }) {
  const from = space.toScreen(origin); if (!from) return;
  const tips = styles.map((s) => ({ id: s.id, at: space.toScreen([origin[0] + s.direction[0], origin[1] + s.direction[1]]) })).filter((s) => s.at);
  const named = new Set(tips.map((s) => [s.id, Math.hypot(s.at[0] - from[0], s.at[1] - from[1])]).sort((a, b) => b[1] - a[1]).slice(0, NAMED).map(([id]) => id));
  ctx.strokeStyle = C.foreground; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
  for (const s of tips) { ctx.beginPath(); ctx.moveTo(...from); ctx.lineTo(...s.at); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.fillStyle = C.foreground;
  for (const s of tips) if (named.has(s.id)) ctx.fillText(s.id, s.at[0] + 3, s.at[1] - 3);
  ctx.beginPath(); ctx.arc(from[0], from[1], 3, 0, 7); ctx.fill(); ctx.fillText('Neutral', from[0] + 5, from[1] + 11);
}

// ---- the small views, redrawn as the run moves on
function drawPanels() {
  const r = run.value;
  cellAt = drawMosaic(mosaicEl.value, r, C, hover.value?.from === 'mosaic' ? hover.value.clip : -1);
  if (phaseEl.value) drawPhase(phaseEl.value, r.phase, C);
  if (basisEl.value) drawBasis(basisEl.value, r.basis, C);
  if (fitEl.value) drawFit(fitEl.value, r.fit?.curve, C);
  if (lossEl.value) drawLosses(lossEl.value, r.losses, C);
  if (jointsEl.value) drawJoints(jointsEl.value, r.joints, C);
  if (movesEl.value) drawMoves(movesEl.value, r.moves, C);
  timeAt = drawStages(stagesEl.value, r, player.clock, player.end, C);
  const chosen = r.sweep.findIndex((s) => s.k === r.clusters?.k);
  shownSparks.value.forEach((s, i) => sparks.value[i] && s.draw(sparks.value[i], r, chosen));
  showFlow(r); showHeld(r);
}
const OUTCOMES = [STATUS.read, STATUS.kept, STATUS.mended, STATUS.flagged, STATUS.left];
const metric = (r, name) => r.metrics.get(name)?.values ?? [];
const loss = (r, name) => r.losses?.series.get(name) ?? [];
const exported = (r) => r.trains === 'export';
const SPARKS = [
  { label: 'Clips', about: 'read, kept, trimmed or repaired, flagged, left out', has: (r) => r.clips.name.length, draw: (cv, r) => drawSpark(cv, OUTCOMES.map((o) => r.clips.status.filter((s) => s === o).length), C, { bars: true, colours: OUTCOMES.map((o) => STATUS_TOKEN[o]) }) },
  { label: 'Phase step', about: 'per pass, log', has: exported, draw: (cv, r) => drawSpark(cv, metric(r, 'phase change'), C, { log: true }) },
  { label: 'Silhouette by k', about: 'chosen in blue; faint: a cluster under 2%', has: exported, draw: (cv, r, chosen) => drawSpark(cv, r.sweep.map((s) => s.silhouette), C, { bars: true, chosen, dim: (i) => r.sweep[i].accepted === false, colour: 'series-other' }) },
  { label: 'Labels changed', about: 'per k-means pass', has: exported, draw: (cv, r) => drawSpark(cv, metric(r, 'labels changed'), C, { colour: 'series-2' }) },
  { label: 'Stage time', about: 'each build stage, in order', has: (r) => r.trains === 'build', draw: (cv, r) => drawSpark(cv, r.stages.map((s) => s.ms ?? 0), C, { bars: true, colours: r.stages.map((_, i) => seriesToken(i % SERIES)) }) },
  { label: 'Train loss', about: 'every 250 steps, log', has: (r) => r.trains === 'learned', draw: (cv, r) => drawSpark(cv, loss(r, 'train'), C, { log: true }) },
  { label: 'Validation loss', about: 'the held-out fold, log', has: (r) => loss(r, 'test').length, draw: (cv, r) => drawSpark(cv, loss(r, 'test'), C, { log: true, colour: 'series-4' }) },
];
const shownSparks = computed(() => SPARKS.filter((s) => s.has(run.value)));

// ---- the corpus's coverage by type, grouped, the most clips first; the types no clip has
const coverageRows = computed(() => {
  const c = run.value.labels?.coverage; if (!c) return [];
  const rows = Object.entries(c.types).map(([id, t]) => ({ id, ...t, agree: c.agreement?.[id] })), most = Math.max(...rows.map((t) => t.windows), 1);
  return [...new Set(rows.map((t) => t.group))].flatMap((group) => [{ key: group, group }, ...rows.filter((t) => t.group === group).sort((a, b) => b.clips - a.clips).map((t) => ({ ...t, key: t.id, share: t.windows / most }))]);
});
const gapNames = computed(() => (run.value.labels?.coverage.gaps ?? []).join(', '));

// ---- what the run was made with: a build's method and settings per stage, else the run's own settings
const short = (v) => (typeof v === 'number' ? +v.toPrecision(4) : v);
const settingsRows = computed(() => {
  const s = run.value.settings ?? {};
  if (s.pipeline) return Object.entries(s.pipeline).map(([stage, c]) => ({ name: stage, value: [c.method, ...Object.entries(c.settings ?? {}).map(([k, v]) => `${k} ${short(v)}`)].join(', ') }));
  return Object.entries(s).filter(([, v]) => v !== null && typeof v !== 'object').map(([name, v]) => ({ name, value: String(short(v)) }));
});
// ---- the levels written: a build's tiers, or an export training's files by quality
const mb = (b) => `${(b / 1e6).toFixed(2)} MB`;
const levels = computed(() => {
  const r = run.value;
  if (r.tiers) { const most = Math.max(...r.tiers.tiers.map((t) => t.gzip)); return r.tiers.tiers.map((t) => ({ tier: t.tier, share: t.gzip / most, size: mb(t.gzip), about: `${t.atoms} atoms: ${t.cycles} cycles, ${t.moves} moves` })); }
  const files = TIERS.flatMap((t) => { const size = metric(r, `export ${t} MB`).at(-1); return size === undefined ? [] : [{ tier: t, size, joint: metric(r, `export ${t} worst joint`).at(-1) }]; });
  const most = Math.max(...files.map((f) => f.size));
  return files.map((f) => ({ tier: f.tier, share: f.size / most, size: `${f.size.toFixed(2)} MB`, about: f.joint === undefined ? '' : `quantized: worst joint moved ${f.joint} mm` }));
});
const networkRows = computed(() => run.value.networks.map((n) => ({
  name: n.name, shape: [...n.layers.map((l) => l.inputs), n.layers.at(-1).outputs].join(' > '), parameters: n.parameters.toLocaleString(),
  size: `${(n.bytes.f32 / 1024).toFixed(0)} KB f32, ${(n.bytes.i8 / 1024).toFixed(0)} KB int8`, runtime: n.runtime.map((x) => `${x.us} us ${x.backend}`).join(', '), where: n.runtime[0]?.where,
})));
const lossToken = (name) => LOSS_TOKEN[name.replace(/^test ?/, '') || 'train'];
const lossKeys = computed(() => [...(run.value.losses?.series.keys() ?? [])].filter(lossToken));

// ---- cycles decoded beside their originals, each a pair of stick figures
const held = shallowRef([]), heldPlayers = new Map();
let heldKey = '';
function showHeld(r) { const key = r.held.map((h) => h.id).join(); if (key === heldKey) return; heldKey = key; held.value = r.held; }
function heldCanvas(el, h, which) {
  if (!el || heldPlayers.get(el)?.h === h) return;
  heldPlayers.get(el)?.stop();
  const p = play(el, null, false, { motion: Promise.resolve(jointMotion(run.value.skeleton, Float32Array.from(h[which].flat()), h.fps)), stick: true });
  heldPlayers.set(el, Object.assign(p, { h }));
}
const heldSource = (h) => ({ from: 'held', clip: run.value.clips.byName.get(h.id) ?? -1, span: h.span, note: `${h.held ? 'held out of training' : 'trained on'}, decoded ${h.error} mm off` });

// ---- the latest clips, playing as training read them
function showFlow(r) {
  const key = r.latest.join(); if (key === flowKey) return; flowKey = key;
  flows.value = r.latest.map((i) => ({ i, name: r.clips.name[i], token: STATUS_TOKEN[r.clips.status[i]], pose: r.poses.get(i) }));
}
const flowPlayers = new Map();
function flowCanvas(el, f) {
  if (!el || flowPlayers.get(el)?.i === f.i) return;
  flowPlayers.get(el)?.stop();
  if (!f.pose || !run.value.skeleton) { flowPlayers.delete(el); return; }
  const p = play(el, null, false, { motion: Promise.resolve(jointMotion(run.value.skeleton, Float32Array.from(f.pose.frames.flat()), f.pose.fps)), stick: true });
  flowPlayers.set(el, Object.assign(p, { i: f.i }));
}

// ---- hovering: anything standing for a clip previews it
const OPENS = '; click to open it in Data';
const spanNote = (s) => `cycle at ${s[0].toFixed(1)} s, ${(s[1] - s[0]).toFixed(2)} s long`;
function pointSource(i, note) {
  const r = run.value, p = r.points, span = p.spans.length ? [p.spans[2 * i], p.spans[2 * i + 1]] : null, L = byType(r) && grouped(r), k = L ? L.points[i] : -1;
  const label = L ? `${k >= 0 ? `${L.types[k].name}, ` : ''}${L.why[i]}; ` : bySpeed(r) ? `${p.speed[i].toFixed(1)} m/s; ` : '';
  const disagree = !!L?.disagree?.[i];
  return { from: 'space', clip: p.clip[i], span, disagree, note: label + (note ?? (span ? spanNote(span) : 'a cycle')) + (disagree ? OPENS : '') };
}
function markSource(m) {
  const r = run.value, span = [r.marks.spans[2 * m], r.marks.spans[2 * m + 1]], L = r.labels && grouped(r), k = L?.marks[m] ?? -1;
  const disagree = !!L?.markDisagree?.[m];
  return { from: 'space', clip: r.marks.clip[m], span, disagree, note: `a ${r.marks.kinds[m]} move${L ? `, ${k >= 0 ? `${L.types[k].name}: ` : ''}${L.markWhy[m]}` : ''}; ${span[0].toFixed(1)} to ${span[1].toFixed(1)} s${disagree ? OPENS : ''}` };
}
// the move marker nearest canvas px (x, y) within 8 px, or -1
function pickMark(r, x, y) {
  if (!r.marks) return -1;
  let best = -1, d = 64;
  for (let m = 0; m < r.marks.kinds.length; m++) {
    const L = byType(r) && grouped(r);
    if (L && !typeShown(typeAt(L, L.marks[m])) && !L.markDisagree?.[m]) continue;
    const at = space.toScreen(markAt(r, m)); if (!at) continue;
    const e = (at[0] - x) ** 2 + (at[1] - y) ** 2; if (e < d) { d = e; best = m; }
  }
  return best;
}
function moveSpace(e) {
  if (e.buttons || !space) return;
  const rect = spaceEl.value.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
  const r = run.value, mark = pickMark(r, x, y);
  hoverMark.value = mark;
  if (mark >= 0) { hoverPoint.value = -1; hover.value = markSource(mark); return; }
  const label = !byType(r) && !bySpeed(r) && r.actions.find((a) => { const at = space.toScreen(a.map); return at && Math.abs(at[0] - x) < 40 && Math.abs(at[1] - y) < 9; });
  const i = label ? space.pick(...space.toScreen(label.map), Infinity) : space.pick(x, y);
  hoverPoint.value = i;
  hover.value = i >= 0 ? pointSource(i, label && `the real cycle nearest ${label.name}'s centre`) : null;
}
// a click opens a read clip in the Library's viewer, retargeted as training reads it; a disagreement opens in the
// Data workspace at its span
const FPS = 30;
function openPoint() {
  const s = hover.value;
  if (s?.disagree) return openInData(s);
  const item = s && retargetedItem(run.value, s.clip);
  if (item) command('motions.open', { clip: keyOf(item), at: s.span?.[0] }).catch(() => {});
}
function openInData(s) {
  const item = itemOf(run.value, s.clip); if (!item) return;
  openClip(keyOf(item), s.span && { from: Math.round(s.span[0] * FPS), to: Math.round(s.span[1] * FPS), check: 'Taxonomy and search disagree' });
  command('screen.workspace_set', { workspace: 'data' }).catch(() => {});
}
function moveMosaic(e) {
  const rect = mosaicEl.value.getBoundingClientRect(), i = cellAt(e.clientX - rect.left, e.clientY - rect.top), keep = run.value.clips.keep[i], frames = run.value.clips.frames[i];
  hover.value = i >= 0 ? { from: 'mosaic', clip: i, span: keep && frames ? [keep[0] / 30, keep[1] / 30] : null, note: keep && frames && (keep[0] > 0 || keep[1] < frames) ? `kept frames ${keep[0]} to ${keep[1]} of ${frames}` : null } : null;
  drawn = 0;
}
const leave = () => { hover.value = null; hoverPoint.value = -1; hoverMark.value = -1; };
const scrub = (e) => { if (e.buttons !== 1) return; const r = stagesEl.value.getBoundingClientRect(); player.playing = false; seek(timeAt(e.clientX - r.left)); };

// ---- one loop: the playhead on, the space eased, the small views redrawn at most every PANELS ms when the run moved
const PANELS = 100;
function loop(now) {
  frame = requestAnimationFrame(loop);
  const dt = now - last; last = now;
  if (advance(dt)) tick.value++;
  const r = run.value;
  const key = coloursKey(r);
  if (r.points !== pointsShown) space.setPoints(r.points, r.points && colours(r));
  else if (r.points && key !== colourKey) space.setColours(colours(r));
  pointsShown = r.points; colourKey = key;
  space.render({ ring: rgba('foreground') });
  drawOver(r);
  if (now - drawn > PANELS) { drawn = now; drawPanels(); }
}
function paint() { C = tokens(); space?.paint(rgba('view-back'), { grid: rgba('view-grid'), x: rgba('axis-x'), y: rgba('axis-y'), z: rgba('axis-z') }); colourKey = null; drawn = 0; }
const theme = new MutationObserver(paint);
useResizeObserver(root, () => { narrow.value = root.value.clientWidth < 720; space?.resize(); drawn = 0; });

onMounted(async () => {
  const B = await import('babylonjs');
  space = createSpace(spaceEl.value, B.default ?? B); paint();
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-scheme'] });
  if (!player.source) open(new URLSearchParams(location.search).get('training') ?? 'model:default');
  frame = requestAnimationFrame(loop);
});
onBeforeUnmount(() => { cancelAnimationFrame(frame); theme.disconnect(); flowPlayers.forEach((p) => p.stop()); heldPlayers.forEach((p) => p.stop()); space?.dispose(); space = null; });

const SECTION = 'flex flex-col gap-0.5 rounded-area bg-region p-1.5', TITLE = 'font-semibold text-foreground', ABOUT = 'text-muted-foreground';
</script>

<template>
  <div ref="root" :class="['bl-ui size-full overflow-auto bg-window text-ui-sm', narrow ? 'flex flex-col gap-0.5' : 'grid grid-cols-[18rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-0.5']" @pointerleave="leave">
    <aside :class="['flex flex-col gap-0.5', narrow ? 'order-2' : 'min-h-0 overflow-y-auto']">
      <section :class="SECTION">
        <div :class="TITLE">Clips</div>
        <div :class="ABOUT">Each clip a cell by set: <span class="text-good">kept</span>, <span class="text-weak">trimmed or repaired</span>, <span class="text-fail">flagged</span>, grey read or waiting</div>
        <canvas ref="mosaic" class="h-40 w-full" @pointermove="moveMosaic" @pointerleave="leave"></canvas>
        <div v-if="flows.length" class="flex gap-0.5">
          <div v-for="f in flows" :key="f.i" class="flex min-w-0 flex-1 flex-col" @pointerenter="hover = { from: 'flow', clip: f.i, note: 'as training read it' }">
            <canvas v-if="f.pose" :ref="(el) => flowCanvas(el, f)" class="aspect-square w-full rounded-widget bg-card"></canvas>
            <div class="h-0.5 rounded-full" :style="{ background: `var(--${f.token})` }"></div>
          </div>
        </div>
      </section>
      <section v-if="coverageRows.length" :class="SECTION">
        <div :class="TITLE">Coverage</div>
        <div :class="ABOUT">{{ run.labels.coverage.clips }} clips labelled by type from their metadata and the detectors: clips, 1 s windows detected (bar), and where a clip has both, how they agree (both / metadata only / motion only). No clip yet: {{ gapNames || 'none' }}</div>
        <div class="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)_5rem] items-center gap-x-1 tabular-nums">
          <template v-for="t in coverageRows" :key="t.key">
            <div v-if="!t.id" class="col-span-4 pt-0.5 text-muted-foreground capitalize">{{ t.group }}</div>
            <template v-else>
              <span class="truncate">{{ t.name }}</span><span class="text-right">{{ t.clips }}</span>
              <span class="h-1.5 rounded-full" :style="{ width: `${Math.max(1, t.share * 100)}%`, background: 'var(--series-5)' }" :title="`${t.windows} windows`"></span>
              <span class="text-right text-muted-foreground">{{ t.agree ? `${t.agree.both}/${t.agree.metadata}/${t.agree.detector}` : '' }}</span>
            </template>
          </template>
        </div>
      </section>
      <section v-if="run.fit?.curve" :class="SECTION" @pointerenter="hover = { from: 'fit', clip: run.clips.byName.get(run.fit.id) ?? -1, note: 'its heaviest track' }">
        <div :class="TITLE">Cycle Fit</div>
        <div :class="ABOUT">Raw track (grey) and its harmonic fit, {{ run.fit.id }}</div>
        <canvas ref="fit" class="h-14 w-full"></canvas>
      </section>
      <section v-if="run.phase" :class="SECTION">
        <div :class="TITLE">Phase</div>
        <div :class="ABOUT">Every cycle's clock set to one phase (angular synchronisation, power iteration)</div>
        <canvas ref="phase" class="h-28 w-full"></canvas>
      </section>
      <section v-if="run.basis" :class="SECTION">
        <div :class="TITLE">Basis</div>
        <div :class="ABOUT">{{ run.basis.kept }} of {{ run.basis.of }} harmonic terms kept, the fewest carrying {{ Math.round(run.basis.tau * 100) }}% of the energy; bars: each kept term's share, line: their sum</div>
        <canvas ref="basis" class="h-16 w-full"></canvas>
      </section>
      <section v-if="run.moves" :class="SECTION">
        <div :class="TITLE">Moves</div>
        <div :class="ABOUT">{{ run.moves.method }}: the numbers a move is coded in (colour) against its {{ run.moves.samples }} samples a channel as analysed (grey), by kind</div>
        <canvas ref="moves" class="w-full" :style="{ height: `${run.moves.kinds.length * 12}px` }"></canvas>
      </section>
      <section v-if="levels.length" :class="SECTION">
        <div :class="TITLE">Levels</div>
        <div :class="ABOUT">{{ run.tiers ? `Each quality a prefix of the atoms in the ${run.order?.method ?? ''} order, gzipped; built from a ${mb(run.tiers.source)} export` : 'Each quality as written, gzipped' }}</div>
        <div v-for="l in levels" :key="l.tier" class="flex flex-col">
          <div class="flex justify-between"><span>{{ l.tier }}</span><span class="text-muted-foreground tabular-nums">{{ l.size }}</span></div>
          <div class="h-1.5 rounded-full" :style="{ width: `${l.share * 100}%`, background: 'var(--series-5)' }"></div>
          <div v-if="l.about" class="text-muted-foreground">{{ l.about }}</div>
        </div>
      </section>
      <section v-if="run.losses" :class="SECTION">
        <div :class="TITLE">Losses</div>
        <div :class="ABOUT">As training recorded them every 250 steps; dashed: the held-out fold<template v-if="!run.losses.series.has('test')"> (none: this network trained on every fold)</template></div>
        <canvas ref="loss" class="h-28 w-full"></canvas>
        <div class="flex flex-wrap gap-x-2"><span v-for="k in lossKeys" :key="k" class="flex items-center gap-1"><i class="h-0.5 w-3" :style="{ background: `var(--${lossToken(k)})` }"></i>{{ k }}</span></div>
      </section>
      <section v-if="networkRows.length" :class="SECTION">
        <div :class="TITLE">Network</div>
        <div v-for="n in networkRows" :key="n.name" class="flex flex-col">
          <span><span class="font-semibold">{{ n.name }}</span> {{ n.shape }}</span>
          <span class="text-muted-foreground">{{ n.parameters }} parameters, {{ n.size }}</span>
          <span class="text-muted-foreground">{{ n.runtime }} a decode ({{ n.where }})</span>
        </div>
      </section>
      <section v-if="run.joints" :class="SECTION">
        <div :class="TITLE">Joint Error</div>
        <div :class="ABOUT">Mean distance (mm) of each joint decoded (int8, as the model plays) from the truth over 8 phases: <span style="color: var(--series-1)">cycles trained on</span><template v-if="run.joints.held">, <span style="color: var(--series-4)">the held-out fold</span></template></div>
        <canvas ref="joints" class="w-full" :style="{ height: `${run.joints.names.length * 10}px` }"></canvas>
      </section>
      <section v-for="h in held" :key="h.id + h.error" :class="SECTION" @pointerenter="hover = heldSource(h)">
        <div :class="TITLE">Decoded Cycle<span v-if="h.pick" class="font-normal text-muted-foreground">, {{ h.pick }} error</span></div>
        <div :class="ABOUT">{{ h.id }}, {{ h.held ? 'held out of training' : 'trained on' }}: original (left) and decoded (right), {{ h.error }} mm apart on average</div>
        <div class="flex gap-0.5">
          <canvas :ref="(el) => heldCanvas(el, h, 'original')" class="aspect-square w-1/2 rounded-widget bg-card"></canvas>
          <canvas :ref="(el) => heldCanvas(el, h, 'decoded')" class="aspect-square w-1/2 rounded-widget bg-card"></canvas>
        </div>
      </section>
      <section v-if="settingsRows.length" :class="SECTION">
        <div :class="TITLE">Settings</div>
        <div v-for="row in settingsRows" :key="row.name" class="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-1"><span class="text-muted-foreground">{{ row.name }}</span><span class="break-words">{{ row.value }}</span></div>
      </section>
    </aside>

    <main :class="['relative overflow-hidden rounded-area bg-view-back', narrow ? 'order-1 aspect-square w-full shrink-0' : 'col-start-2 row-start-1 min-h-0']">
      <canvas ref="space" data-atlas class="block size-full touch-none outline-none" @pointermove="moveSpace" @pointerleave="leave" @click="openPoint"></canvas>
      <canvas ref="over" class="pointer-events-none absolute inset-0 size-full"></canvas>
      <div :class="['pointer-events-none absolute top-1.5 left-2 flex flex-col [text-shadow:0_1px_2px_var(--window)]', narrow ? 'max-w-[40%]' : 'max-w-[80%]']">
        <span class="font-semibold">Motion Space</span><span class="text-muted-foreground">{{ caption }}</span>
      </div>
      <div :class="['absolute top-1.5 right-2 flex flex-wrap justify-end gap-1', narrow ? 'max-w-[58%]' : 'max-w-[70%]']">
        <div class="flex flex-wrap justify-end gap-px">
          <button v-for="m in colourModes" :key="m" type="button" :class="['h-row px-2 first:rounded-l-widget last:rounded-r-widget', colour === m ? 'bg-select text-text-hi' : 'bg-widget']" @click="colour = m">{{ COLOURS[m] }}</button>
        </div>
        <div v-if="byType(run) && searchable" class="flex items-center gap-px" :title="LICENCE">
          <span class="px-1 text-muted-foreground">Group by</span>
          <button v-for="(name, g) in GROUPINGS" :key="g" type="button" :class="['h-row px-2 [&:nth-child(2)]:rounded-l-widget last:rounded-r-widget', group === g ? 'bg-select text-text-hi' : 'bg-widget']" @click="groupBy(g)">{{ name }}</button>
        </div>
        <button v-if="byType(run)" type="button" class="h-row rounded-widget bg-widget px-2" title="Which types show and which merge (src/corpus/taxonomy/taxonomy.js presets)" @click="nextPreset">{{ PRESETS[preset].name }}</button>
      </div>
      <PreviewPane class="absolute bottom-1.5 left-2" :source="hover" :run="run" :tick="tick" />
    </main>
    <div :title="byType(run) && group !== 'taxonomy' ? LICENCE : undefined" :class="['flex flex-wrap justify-end gap-x-2 [text-shadow:0_1px_2px_var(--window)]', narrow ? 'order-1 rounded-area bg-region p-1.5' : 'z-10 col-start-2 row-start-1 m-1.5 max-w-[60%] self-end justify-self-end', !byType(run) && !narrow && 'pointer-events-none']">
      <component :is="l.id ? 'button' : 'span'" v-for="l in legend" :key="l.label" :type="l.id && 'button'" :class="['flex items-center gap-1', l.off && 'line-through opacity-40']" :title="l.id && 'Show or hide this type'" @click="l.id && toggleType(l.id)"><i v-if="l.diamond" class="size-1.5 rotate-45 border" :style="{ borderColor: `var(--${l.token})` }"></i><i v-else class="size-2 rounded-full" :style="{ background: `var(--${l.token})` }"></i>{{ l.label }}</component>
      <span v-if="bySpeed(run)" class="flex items-center gap-1">{{ speedRange[0].toFixed(1) }} m/s<i class="h-2 w-24 rounded-full" :style="{ background: `linear-gradient(to right, ${RAMP.map((t) => `var(--${t})`).join(', ')})` }"></i>{{ speedRange[1].toFixed(1) }} m/s</span>
    </div>

    <footer :class="['flex flex-col gap-0.5', narrow ? 'order-3' : 'col-span-2']">
      <div class="grid gap-0.5" :style="{ gridTemplateColumns: `repeat(${narrow ? 2 : Math.max(1, shownSparks.length)}, minmax(0, 1fr))` }">
        <section v-for="(s, i) in shownSparks" :key="s.label" :class="SECTION">
          <div><span :class="TITLE">{{ s.label }}</span> <span :class="ABOUT">{{ s.about }}</span></div>
          <canvas :ref="(el) => (sparks[i] = el)" class="h-10 w-full"></canvas>
        </section>
      </div>
      <section :class="SECTION">
        <div><span :class="TITLE">Run</span> <span :class="ABOUT">{{ player.label }}: its stages as long as each took; drag to go back through it</span></div>
        <canvas ref="stages" class="h-20 w-full cursor-ew-resize touch-none" @pointerdown="scrub" @pointermove="scrub"></canvas>
      </section>
    </footer>
  </div>
</template>
