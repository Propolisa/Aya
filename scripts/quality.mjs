// Source clips judged by Aya's checks (src/checks/clips.js) in Node, for scripts/clip-checks.mjs: a clip's report
// (its problem spans, each check's worst reading and sparkline, decision and grade) from its compiled frames
// (data/cache/trainfast/frames), else read and retargeted from its file. Reports are kept per run version (the
// declared quality version and the checks' signature) by each clip's source key, so a rerun judges only what changed.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionOf } from '../src/training/versions.js';
import { sha } from '../src/training/pipeline/keys.js';
import { signature } from '../src/checks/clips.js';

export const CACHE = join(dirname(fileURLToPath(import.meta.url)), '.cache');
export const version = () => sha(versionOf('quality'), signature());
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeAtomic = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.part`, text); renameSync(`${file}.part`, file); };

// the reports kept for this version, by source key
const reportsFile = () => join(CACHE, 'dataqa', `reports-${version()}.json`);
export const keptReports = () => readJson(reportsFile(), {});
export const keepReports = (reports) => writeAtomic(reportsFile(), JSON.stringify(reports));

// the whole run's index ({ version, built, checks, clips }), one file per version, for the Data workspace
export const keepIndex = (index) => writeAtomic(join(CACHE, `quality-index-${version()}.json`), JSON.stringify(index));
