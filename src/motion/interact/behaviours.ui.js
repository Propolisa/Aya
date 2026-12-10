// A Character's everyday behaviours in the Properties editor: each rule preset (sit, touch, carry, sneak, wade) checked
// while the Character follows all its rules. Checked, its rules are linked and followed; unchecked, no longer followed.
import { h, withDirectives } from 'vue';
import { z } from 'zod';
import { definePanel } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { getAt, parsePath } from '@/core/paths.js';
import { run, state } from '@/aya.js';
import CheckField from '@/ui/props/CheckField.vue';
import { RULE_PRESETS } from './presets.js';

const CHECK = z.boolean();
const follows = (c, preset) => Object.keys(RULE_PRESETS[preset].rules).every((r) => c.rules.includes(r));
const turn = (c, preset, on) => (on ? run('rule.preset', { preset, character: c.id })
  : run('data.set', { path: `${activePath('characters')}.rules`, value: c.rules.filter((r) => !RULE_PRESETS[preset].rules[r]) })).catch(() => {});

function render() {
  const c = getAt(state.value, parsePath(activePath('characters')));
  return h('div', { class: 'flex flex-col' }, Object.entries(RULE_PRESETS).map(([id, p]) => withDirectives(h('div', [
    h(CheckField, { schema: CHECK, label: p.label, modelValue: follows(c, id), onCommit: (on) => turn(c, id, on) }),
  ]), [[vTip, { label: p.label, description: p.describe }]])));
}
definePanel({ id: 'CHARACTER_PT_behaviours', label: 'Everyday Behaviours', editor: 'properties', region: 'main', category: 'characters', poll: () => !!activePath('characters'), component: { render } });
