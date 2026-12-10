# Dev-server tool only: Motion Patches (Yu et al., CVPR 2024; code and weights CC BY-NC 4.0, trained on HumanML3D),
# a joint embedding of motion and text, for searching the owner's private library. Nothing from it goes into Aya's
# exports or runtime.
# Setup: python -m venv --system-site-packages .venv-semantic (torch, transformers), then its pip install timm onnx onnxruntime
# onnxscript onnxruntime-directml; data/cache/semantic holds motionpatches/best_model.pt (Hugging Face
# line-corporation/MotionPatches, HumanML3D) and distilbert/ (distilbert-base-uncased's config and tokenizer files).
# Usage: .venv-semantic/Scripts/python server/semantic/motionpatches.py export | embed | tags | serve
#   export: both encoders as ONNX (the motion one runs on DirectML, the text one in the page on WebGPU)
#   embed: every clip the joints dump lists (node server/semantic/joints.mjs), its windows and moves, cached per
#     clip by content and model version
#   tags: vocabulary.yaml's types against every clip (tags.json), with their counts
#   serve: text in, embedding out, one JSON line each (the dev server's fallback encoder)
import hashlib, json, os, re, sys, zipfile
import numpy as np
import torch, timm, transformers
from torch import nn

CACHE = os.environ.get('SEMANTIC_CACHE') or os.path.join(os.path.dirname(__file__), '../../data/cache/semantic')
VERSION = 'motionpatches-h3d-1'
FPS, FRAMES, WHOLE, SHORTEST = 20, 224, 10.0, 2.0
# windows of several lengths, each with its hop (s): a flip is lost in 4 s, a climb is cut by 1 s
SCALES = [(1.0, 1.0), (2.0, 2.0), (4.0, 2.0)]
# embeddings kept as int8 at this step (unit vectors' components stay well inside +-0.5)
STEP = 0.5 / 127
# SMPL's 22 joints' parts as the model reads them (torso, legs, arms), each resampled to 16 points
CHAINS = [[0, 2, 5, 8, 11], [0, 1, 4, 7, 10], [0, 3, 6, 9, 12, 15], [9, 14, 17, 19, 21], [9, 13, 16, 18, 20]]


class Projection(nn.Module):
    def __init__(self, dims=768, out=256):
        super().__init__()
        self.projection, self.gelu, self.fc, self.layer_norm = nn.Linear(dims, out), nn.GELU(), nn.Linear(out, out), nn.LayerNorm(out)

    def forward(self, x):
        p = self.projection(x)
        return self.layer_norm(self.fc(self.gelu(p)) + p)


class Text(nn.Module):
    def __init__(self, bert, head):
        super().__init__()
        self.bert, self.head = bert, head

    def forward(self, input_ids, attention_mask):
        e = self.head(self.bert(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state[:, 0])
        return e / e.norm(dim=-1, keepdim=True)


class Motion(nn.Module):
    def __init__(self, vit, head):
        super().__init__()
        self.vit, self.head = vit, head

    def forward(self, x):
        e = self.head(self.vit(x))
        return e / e.norm(dim=-1, keepdim=True)


def model():
    state = torch.load(os.path.join(CACHE, 'motionpatches/best_model.pt'), map_location='cpu', weights_only=True)
    part = lambda prefix: {k[len(prefix):]: v for k, v in state.items() if k.startswith(prefix)}
    bert = transformers.DistilBertModel(transformers.DistilBertConfig.from_pretrained(os.path.join(CACHE, 'distilbert'), attn_implementation='eager'))
    vit = timm.create_model('vit_base_patch16_224', pretrained=False, num_classes=0, global_pool='avg', img_size=(FRAMES, 16 * 5))
    heads = Projection(), Projection()
    for module, prefix in [(bert, 'text_encoder.text_model.'), (vit, 'motion_encoder.model.'), (heads[0], 'text_projection.'), (heads[1], 'motion_projection.')]:
        module.load_state_dict(part(prefix))
    return Text(bert, heads[0]).eval(), Motion(vit, heads[1]).eval()


def tokenizer():
    return transformers.DistilBertTokenizerFast.from_pretrained(os.path.join(CACHE, 'distilbert'))


def canonical(p):
    # HumanML3D's frame: floor at y 0, the first frame's root over the origin, facing +z (left +x)
    p = p - [0, p[..., 1].min(), 0]
    p = p - p[0, 0] * [1, 0, 1]
    across = (p[0, 2] - p[0, 1]) + (p[0, 17] - p[0, 16])
    a = -np.arctan2(across[2], -across[0])
    turn = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    return p @ turn.T


def resample(part, n=16):
    # cv2.resize's linear sampling along a part's joints (pixel centres), every frame at once
    L = part.shape[1]
    x = np.clip((np.arange(n) + 0.5) * L / n - 0.5, 0, L - 1)
    i = np.minimum(np.floor(x).astype(int), L - 2)
    w = (x - i)[None, :, None]
    return part[:, i] * (1 - w) + part[:, i + 1] * w


def image(p, mean, std):
    z = (canonical(p) - mean) / std
    patches = np.concatenate([resample(z[:, c]) for c in CHAINS], 1)
    out = np.zeros((FRAMES, 80, 3), np.float32)
    out[:len(patches)] = patches[:FRAMES]
    return out.transpose(2, 0, 1)


def windows(n, scales=SCALES):
    # the whole clip up to WHOLE s, and windows of each scale shorter than it
    whole = [(0, n)] if n <= WHOLE * FPS else []
    return whole + [(a, a + int(w * FPS)) for w, h in scales if w * FPS < n for a in range(0, n - int(w * FPS) + 1, int(h * FPS))]


def widened(n, a, b):
    # a move's span in frames, at least SHORTEST s about its middle
    a, b = int(a * FPS), int(np.ceil(b * FPS))
    pad = max(0, int(SHORTEST * FPS) - (b - a)) // 2
    a = max(0, a - pad)
    return a, min(n, max(b + pad, a + int(SHORTEST * FPS)))


def export():
    text, motion = model()
    tok = tokenizer()(['a person climbs over a wall'], return_tensors='pt')
    dynamic = {'input_ids': {0: 'batch', 1: 'tokens'}, 'attention_mask': {0: 'batch', 1: 'tokens'}}
    torch.onnx.export(text, (tok['input_ids'], tok['attention_mask']), os.path.join(CACHE, 'text.onnx'), input_names=['input_ids', 'attention_mask'],
                      output_names=['vector'], dynamic_axes=dynamic, opset_version=17, dynamo=True, external_data=False)
    torch.onnx.export(motion, (torch.zeros(1, 3, FRAMES, 80),), os.path.join(CACHE, 'motion.onnx'), input_names=['image'], output_names=['vector'],
                      dynamic_axes={'image': {0: 'batch'}}, opset_version=17, dynamo=False)
    import onnx
    from onnxruntime.transformers.float16 import convert_float_to_float16
    onnx.save(convert_float_to_float16(onnx.load(os.path.join(CACHE, 'text.onnx')), keep_io_types=True), os.path.join(CACHE, 'text16.onnx'))


def session(name, gpu=False):
    import onnxruntime as ort
    return ort.InferenceSession(os.path.join(CACHE, name), providers=['DmlExecutionProvider', 'CPUExecutionProvider'] if gpu else ['CPUExecutionProvider'])


def load(clip):
    return np.fromfile(os.path.join(CACHE, 'joints', clip['file']), np.float32).reshape(-1, 22, 3)


def statistics(clips, every=7):
    # the joints' mean and spread over the library's windows, as HumanML3D's Mean_raw and Std_raw are over its clips
    frames = np.concatenate([canonical(p[a:b]) for p in map(load, clips[::every]) for a, b in windows(len(p), [(4.0, 2.0)])[::3]])
    return frames.mean(0), frames.std(0) + 1e-6


def kept(file):
    # a clip's cached embeddings by span; none where the file is missing or unreadable
    try: return dict(np.load(file))
    except (OSError, ValueError, zipfile.BadZipFile): return {}


def embed(batch=32):
    clips = json.load(open(os.path.join(CACHE, 'joints.json')))
    stats = os.path.join(CACHE, f'stats-{VERSION}.npz')
    if not os.path.exists(stats): np.savez(stats, *statistics(clips))
    mean, std = np.load(stats).values()
    version = hashlib.sha1(VERSION.encode() + mean.tobytes() + std.tobytes()).hexdigest()[:12]
    store = os.path.join(CACHE, 'embeddings', version); os.makedirs(store, exist_ok=True)
    net, rows, vectors = session('motion.onnx', gpu=True), [], []
    for k, clip in enumerate(clips):
        p = load(clip)
        if len(p) < 4: continue
        cached = os.path.join(store, hashlib.sha1(p.tobytes()).hexdigest()[:20] + '.npz')
        have = kept(cached)
        wanted = [(a, b, None) for a, b in windows(len(p))] + [(*widened(len(p), *m['span']), m) for m in clip['moves']]
        missing = sorted({f'{a}-{b}' for a, b, _ in wanted} - set(have))
        for i in range(0, len(missing), batch):
            part = missing[i:i + batch]
            images = np.stack([image(p[int(s.split('-')[0]):int(s.split('-')[1])], mean, std) for s in part])
            for s, e in zip(part, net.run(None, {'image': images})[0]): have[s] = e.astype(np.float16)
        if missing: np.savez(cached + '.part.npz', **have); os.replace(cached + '.part.npz', cached)
        for a, b, m in wanted:
            rows.append({'key': clip['key'], 'from': a / FPS, 'to': b / FPS, **({'move': m['id'], 'action': m['action']} if m else {})})
            vectors.append(have[f'{a}-{b}'])
        if k % 500 == 0: print(f'{k} of {len(clips)} clips, {len(rows)} spans', flush=True)
    np.clip(np.round(np.stack(vectors).astype(np.float32) / STEP), -127, 127).astype(np.int8).tofile(os.path.join(CACHE, 'index.i8'))
    json.dump({'model': VERSION, 'version': version, 'dims': 256, 'step': STEP, 'rows': rows}, open(os.path.join(CACHE, 'index.json'), 'w'))
    print(f'{len(rows)} spans of {len(clips)} clips', flush=True)


def serve():
    net, tok = session('text.onnx'), tokenizer()
    for line in sys.stdin:
        t = tok([json.loads(line)], return_tensors='np')
        e = net.run(None, {'input_ids': t['input_ids'], 'attention_mask': t['attention_mask']})[0][0]
        print(json.dumps([round(float(v), 5) for v in e]), flush=True)


def vocabulary():
    import yaml
    data = yaml.safe_load(open(os.path.join(os.path.dirname(__file__), 'vocabulary.yaml'), encoding='utf8'))
    return data['version'], [{**t, 'group': g['id']} for g in data['groups'] for t in g['types']]


def texts(sentences):
    net, tok = session('text.onnx'), tokenizer()
    out = []
    for q in sentences:
        t = tok([q], return_tensors='np')
        out.append(net.run(None, {'input_ids': t['input_ids'], 'attention_mask': t['attention_mask']})[0][0])
    return np.stack(out)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def taxonomy_labels(clips):
    # the action taxonomy's labels (src/corpus/taxonomy/run.mjs writes data/exports/taxonomy.json) by clip key:
    # [type, from, to], from and to None for a label of the whole clip
    path = os.path.join(os.path.dirname(__file__), '../../data/exports/taxonomy.json')
    if not os.path.exists(path): return {}
    key = {(c['set'], c['name']): c['key'] for c in clips}
    return {key[c['set'], c['name']]: [[l['type'], l.get('from'), l.get('to')] for l in c['labels']]
            for c in json.load(open(path, encoding='utf8'))['clips'] if (c['set'], c['name']) in key}


def tags(threshold=0.45, top=3):
    # each vocabulary type's phrases averaged into one embedding (TMR++'s paraphrases); each clip tagged with the types
    # its best window matches most, and per type the clips matching above `threshold`, so gaps in the library show
    version, types = vocabulary()
    taxonomy = set(re.findall(r"type\('\w+', '([\w-]+)'", open(os.path.join(os.path.dirname(__file__), '../../src/corpus/taxonomy/taxonomy.js'), encoding='utf8').read()))
    T = np.stack([unit(texts(t['phrases']).mean(0)) for t in types])
    meta = json.load(open(os.path.join(CACHE, 'index.json')))
    V = np.fromfile(os.path.join(CACHE, 'index.i8'), np.int8).astype(np.float32).reshape(-1, meta['dims']) * meta['step']
    S, best = V @ T.T, {}
    # (a clip is tagged by its windows of 2 s or more: a 1 s window of standing still in nearly every clip reads as idle)
    for r, row in enumerate(meta['rows']):
        if 'move' not in row and row['to'] - row['from'] >= 2: best[row['key']] = np.maximum(best.get(row['key'], -1), S[r])
    keys = list(best); B = np.stack([best[k] for k in keys])
    first = B.argmax(1)
    summary = [{'id': t['id'], 'group': t['group'], 'taxonomy': t.get('parent') or (t['id'] if t['id'] in taxonomy else None), 'clips': int((B[:, i] >= threshold).sum()),
                'top': int((first == i).sum()), 'vector': [round(float(x), 4) for x in T[i]]} for i, t in enumerate(types)]
    clips = {k: [[types[i]['id'], round(float(b[i]), 3)] for i in np.argsort(-b)[:top]] for k, b in zip(keys, B)}
    labels = taxonomy_labels(json.load(open(os.path.join(CACHE, 'joints.json'))))
    json.dump({'vocabulary': version, 'model': meta['version'], 'threshold': threshold, 'types': summary, 'clips': clips, 'labels': labels}, open(os.path.join(CACHE, 'tags.json'), 'w'))
    print('similarity quantiles', np.quantile(B, [0.5, 0.9, 0.99, 0.999]).round(3), f'{len(labels)} clips with taxonomy labels')
    for s_ in summary: print(f"{s_['group']:>12} {s_['id']:<16} {s_['clips']:>6} above, {s_['top']:>5} top")


if __name__ == '__main__':
    {'embed': embed, 'serve': serve, 'export': export, 'tags': tags}[sys.argv[1]]()


