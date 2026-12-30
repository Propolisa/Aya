# The two towers that rank what to play next (src/motion/rank.js): a situation and a moment of a track placed in one space, their
# dot product and the moment's own bias trained to give what its medium says comes of that moment from there (src/training/rank
# label.mjs: score), and to rank the moments tried from one situation as it does (a softmax over them, ListNet). Situations held
# out are whole label files, so none is a neighbour of one trained on.
# Usage: python tools/learn/rank.py <items.bin> <out.bin> <labels.bin>... [--dims 32] [--hidden 192] [--steps 6000]
import argparse, json, struct, time
import numpy as np, torch
from torch import nn

p = argparse.ArgumentParser(); p.add_argument('items'); p.add_argument('out'); p.add_argument('labels', nargs='+'); p.add_argument('--dims', type=int, default=32); p.add_argument('--hidden', type=int, default=192); p.add_argument('--steps', type=int, default=6000); a = p.parse_args()
torch.manual_seed(1); rng = np.random.default_rng(1)
raw = np.fromfile(a.items, np.float32); a.item, a.moments = map(int, raw[:2]); items = torch.from_numpy(raw[2:].reshape(-1, a.item)); a.query, a.tried, _ = map(int, np.fromfile(a.labels[0], np.float32, 3)); plays = items.abs().sum(1) > 0
def load(f): r = np.fromfile(f, np.float32)[3:].reshape(-1, a.query + 3 * a.tried); t = r[:, a.query:].reshape(len(r), a.tried, 3); return r[:, :a.query], (t[:, :, 0] * a.moments + t[:, :, 1]).astype(np.int64), t[:, :, 2]
def joined(fs): return [torch.from_numpy(np.concatenate(z)) for z in zip(*map(load, fs))]
held = max(1, len(a.labels) // 8); Q, I, S = joined(a.labels[held:]); q, i, s = joined(a.labels[:held])
stats = lambda x: (x.mean(0), x.std(0).clamp_min(1e-3)); qm, qs = stats(Q); im, is_ = stats(items[plays]); sm, ss = S.mean(), S.std()
def tower(n): return nn.Sequential(nn.Linear(n, a.hidden), nn.ELU(), nn.Linear(a.hidden, a.hidden), nn.ELU(), nn.Linear(a.hidden, a.dims + 1))
situation, moment = tower(a.query), tower(a.item); both = nn.ModuleList([situation, moment]); opt = torch.optim.AdamW(both.parameters(), 2e-3, weight_decay=1e-3); plan = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps)
def score(q, i): u, v = situation((q - qm) / qs), moment((items[i] - im) / is_); return (u[:, None, :-1] * v[..., :-1]).sum(-1) + v[..., -1] + u[:, None, -1]
def report(q, i, s):
    with torch.no_grad(): g = torch.cat([score(q[k:k + 512], i[k:k + 512]) for k in range(0, len(q), 512)]) * ss + sm
    best = s.max(1).values; pick = lambda n: s.gather(1, g.topk(n, 1).indices).max(1).values; r = np.corrcoef((g - g.mean(1, True)).flatten(), (s - s.mean(1, True)).flatten())[0, 1]
    return f"within a situation r {r:.3f} | short of the best tried: its first {(best - pick(1)).mean():.3f}, best of 4 {(best - pick(4)).mean():.3f}; any one {(best - s.mean(1)).mean():.3f}"
print(len(Q), "situations,", len(q), "held out;", int(plays.sum()), "moments", flush=True); t0 = time.time()
for step in range(a.steps):
    k = torch.from_numpy(rng.integers(0, len(Q), 256)); g = score(Q[k] + 0.03 * qs * torch.randn(256, a.query), I[k]); t = (S[k] - sm) / ss
    loss = nn.functional.smooth_l1_loss(g, t) + 0.5 * -(torch.softmax(4 * t, 1) * torch.log_softmax(4 * g, 1)).sum(1).mean(); opt.zero_grad(); loss.backward(); opt.step(); plan.step()
    if step % (a.steps // 6) == 0 or step == a.steps - 1: print(f"{step:6d} {time.time() - t0:4.0f} s loss {loss:.3f} | held out {report(q, i, s)}", flush=True)
# (written as train.py writes a network: the inputs' means and spreads folded into the first layer, the score's into the last,
# so a situation's place times a moment's, and the moment's bias, is the score itself)
def layers_of(t, m, d, gain, shift):
    ls = [l for l in t if isinstance(l, nn.Linear)]; out = []
    for n, l in enumerate(ls):
        w, b = l.weight.detach().double(), l.bias.detach().double()
        if n == 0: b = b - w @ (m / d).double(); w = w / d.double()
        if n == len(ls) - 1: w, b = w * gain[:, None], b * gain + shift
        out.append({'inputs': l.in_features, 'outputs': l.out_features, 'activation': 'linear' if n == len(ls) - 1 else 'elu', 'w': w.numpy().astype(np.float32), 'b': b.numpy().astype(np.float32)})
    return out
one, last = torch.ones(a.dims + 1).double(), torch.zeros(a.dims + 1).double(); last[-1] = 1
networks = {'situation': layers_of(situation, qm, qs, one, 0 * one), 'moment': layers_of(moment, im, is_, one * float(ss), last * float(sm))}
buffers, blobs, offset, named = {}, [], 0, {}
for name, ls in networks.items():
    named[name] = {'layers': []}
    for k, l in enumerate(ls):
        entry = {x: l[x] for x in ('inputs', 'outputs', 'activation')}
        for part, key in (('w', 'weights'), ('b', 'bias')): d = l[part].ravel(); entry[key] = f'{name}.{k}.{part}'; buffers[entry[key]] = {'offset': offset, 'length': int(d.size), 'type': 'f32', 'scale': 1}; blobs.append(d.tobytes()); offset += d.nbytes
        named[name]['layers'].append(entry)
text = json.dumps({'version': 1, 'technique': 'two-tower ranking of tracks on simulated outcomes', 'dims': a.dims, 'networks': named, 'buffers': buffers, 'training': {'situations': len(Q), 'held out': report(q, i, s)}}).encode()
with open(a.out, 'wb') as f: f.write(struct.pack('<II', 0x4e415941, len(text))); f.write(text); f.write(b'\0' * ((4 - (8 + len(text)) % 4) % 4)); [f.write(b) for b in blobs]
print('written', a.out)
