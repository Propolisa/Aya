// node src/motion/commands.test.mjs: a user (or the assistant) makes a Pipeline, picks methods, lists them and builds
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDoc } from '../core/doc.js';
import { call, tools, CommandError } from '../core/commands.js';
import '../core/builtins.js';
import { systemPrompt } from '../core/help.js';
import './motion.commands.js';
import './preset-library.js';
import { buildModel } from './build.mjs';
import { source } from './fixtures/model.mjs';
import { readModel, writeModel } from './model.js';

const doc = createDoc(), built = [], ctx = { doc, selection: [], buildModel: async (pipeline) => { const m = await buildModel(pipeline, source); built.push(m); return { atoms: m.header.atoms.tiers }; } };
call(ctx, 'pipeline.new', { id: 'first-cut' });
assert.equal(doc.get(['pipelines', 'first-cut', 'stages', 'synthesis', 'method']), 'smooth', 'every stage explicit, its first method');
call(ctx, 'pipeline.set_method', { pipeline: 'first-cut', stage: 'latent', method: 'pca', settings: { dims: 6 } });
assert.deepEqual(doc.get(['pipelines', 'first-cut', 'stages', 'latent']), { method: 'pca', settings: { dims: 6 } }, 'only what was set is stored');
assert.throws(() => call(ctx, 'pipeline.set_method', { pipeline: 'first-cut', stage: 'latent', method: 'magic' }), /has no method magic/);
assert.throws(() => call(ctx, 'pipeline.set_method', { pipeline: 'first-cut', stage: 'latent', method: 'pca', settings: { dims: 99 } }), CommandError);
call(ctx, 'data.set', { path: 'pipelines["first-cut"].stages.latent.settings.dims', value: 5 });
call(ctx, 'pipeline.new', { id: 'compare', from: 'first-cut' });
assert.equal(doc.get(['pipelines', 'compare', 'stages', 'latent', 'settings', 'dims']), 5, 'a copy keeps the settings');
assert.ok(call(ctx, 'pipeline.methods', { stage: 'moves' })[0].methods.some((m) => m.method === 'keyframes'), 'alternatives listed beside the decided method');

await call(ctx, 'model.build', { pipeline: 'first-cut' });
assert.equal(readModel(writeModel(built[0].header, built[0].arrays)).header.latent.dims, 5, 'the model is built as the pipeline says');
assert.equal(built[0].header.pipeline.latent.method, 'pca');

const named = tools(ctx).map((t) => t.name);
for (const name of ['pipeline.new', 'pipeline.set_method', 'pipeline.methods', 'model.build']) assert.ok(named.includes(name), `${name} is a tool`);
assert.match(systemPrompt(), /pipeline: The motion framework as stages/);
// a linked pipeline's method picks store only what was set, so its preset's later tuning still reaches it
const linked = createDoc(), lctx = { doc: linked, selection: [] }, frozen = JSON.parse(readFileSync(new URL('./fixtures/frozen-pipeline.json', import.meta.url), 'utf8'));
const overrideOf = (block) => { linked.load({ pipelines: { default: block } }); return linked.stored.pipelines.default.override; };
overrideOf({ link: frozen.link });
call(lctx, 'pipeline.set_method', { pipeline: 'default', stage: 'warp', method: 'warped' });
call(lctx, 'pipeline.set_method', { pipeline: 'default', stage: 'balance', method: 'none' });
call(lctx, 'pipeline.set_method', { pipeline: 'default', stage: 'balance', method: 'centre' });
assert.deepEqual(linked.stored.pipelines.default.override, {}, "picking the method it has, or its preset's again, keeps no settings");
call(lctx, 'pipeline.set_method', { pipeline: 'default', stage: 'latent', method: 'learned' });
assert.deepEqual(linked.stored.pipelines.default.override, { 'stages.latent': { method: 'learned', settings: {} } }, 'a new method without its defaults');
// the owner's Default as a method pick froze it: what equals its preset is dropped, what differs is kept for the owner
const kept = ['stages.balance.settings.corrects', ...['pace', 'over', 'keep', 'risen', 'face', 'late', 'obstacle', 'drift', 'lean', 'clearance', 'runup', 'shortest', 'leap', 'strain', 'rise', 'landing', 'hands', 'airtime'].map((k) => `stages.warp.settings.${k}`), 'stages.latent'];
assert.deepEqual(Object.keys(overrideOf(frozen)), kept);
console.log('commands: all passed');
