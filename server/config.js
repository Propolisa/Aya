import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMap, parse, parseDocument } from 'yaml';
import { z } from 'zod';

const FILE = fileURLToPath(new URL('../aya.config.yaml', import.meta.url));

export const Config = z.object({
  assistant: z.object({
    provider: z.enum(['claude-code', 'anthropic', 'ollama']).default('claude-code'),
    model: z.string().default('claude-opus-5-5'),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
    maxTokens: z.number().int().positive().default(64000),
    fallbacks: z.enum(['default', 'none']).default('default'),
    promptCache: z.enum(['none', 'short', 'long']).default('short'),
    ollama: z.object({ model: z.string(), contextTokens: z.number().int().positive().default(8192) }).default({ model: 'mychen76/qwen3_cline_roocode:14b', contextTokens: 8192 }),
  }).default({}),
  mocap: z.object({
    modelDirs: z.array(z.string()).default([]),
    backend: z.string().default('http://127.0.0.1:5590'),
    gemx: z.string().default(''),
  }).default({}),
});

export const readConfig = () => Config.parse(parse(readFileSync(FILE, 'utf8')) ?? {});

// the settings as Aya reads them, defaults filled in, each with the comment beside it in the file (a group's for its own)
export function describeConfig() {
  const comments = new Map(), tidy = (c) => c?.split(/\r?\n/).map((l) => l.trim()).join('\n');
  const walk = (map, path, group) => map.items.forEach(({ key, value }) => {
    const at = [...path, key.value].join('.');
    if (isMap(value)) walk(value, [...path, key.value], tidy(value.commentBefore) ?? group);
    else comments.set(at, tidy(value?.comment) ?? group);
  });
  const doc = parseDocument(readFileSync(FILE, 'utf8'));
  if (isMap(doc.contents)) walk(doc.contents, []);
  const leaves = (value, path) => Object.entries(value).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...path, k])
    : [{ path: [...path, k].join('.'), value: v, describe: comments.get([...path, k].join('.')) ?? '' }]));
  return { file: FILE, settings: leaves(readConfig(), []) };
}

// GET /api/config: describeConfig(), for Preferences > Assistant
export const configServer = () => ({
  name: 'aya-config',
  configureServer(server) {
    server.middlewares.use('/api/config', (req, res) => {
      try { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(describeConfig())); }
      catch (e) { res.writeHead(500); res.end(e.message); }
    });
  },
});
