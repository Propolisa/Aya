// Skeletons in the Outliner and the Properties editor: a Skeleton's tab holds what it leaves unmapped, its
// proportions, its chains, its retarget pose and neutral hand, and its bones with the canonical bone each takes its turn from.
import { h } from 'vue';
import { Bone } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { getAt, parsePath } from '@/core/paths.js';
import { state } from '@/aya.js';
import Prop from '@/ui/props/Prop.vue';
import SkeletonReport from './SkeletonReport.vue';
import SkeletonBones from './SkeletonBones.vue';
import { reportOf, reportLine } from './skeleton.js';

defineTypeUI('skeletons', { context: 'data', icon: Bone, detail: (s) => reportLine(reportOf(s)) });

const path = () => activePath('skeletons'), active = () => getAt(state.value, parsePath(path()));
const panel = (id, label, render, closed) => definePanel({ id, label, closed, editor: 'properties', region: 'main', category: 'skeletons', poll: () => !!path(), component: { render } });
const props = (fields) => () => h('div', { class: 'flex flex-col gap-1' }, fields.map((f) => h(Prop, { path: `${path()}.${f}` })));

panel('SKELETON_PT_report', 'Skeleton', () => h(SkeletonReport, { skeleton: active() }));
panel('SKELETON_PT_proportions', 'Proportions', props(['shoulders', 'shouldersAhead', 'shouldersUp']));
panel('SKELETON_PT_chains', 'Chains', props(['chains']));
panel('SKELETON_PT_retarget', 'Retarget Pose', props(['retarget', 'hand']));
panel('SKELETON_PT_bones', 'Bones', () => h(SkeletonBones, { skeleton: active() }));
