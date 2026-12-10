# Learned Motion Matching's compressor and decompressor (Holden, Kanoun, Perepichka and Popa, SIGGRAPH 2020) on Aya's
# cycles: the compressor codes a cycle's record (its Fourier terms, mean pose and tempo) as a small latent vector, the
# decompressor turns the cycle's control (forward, sideways and turning speed) and that latent back into the record and
# its contact ranges, as the atoms store them. With --pca the decompressor alone is trained, from the default PCA latent's
# points. Losses are in metres of body motion (dataset.mjs weights); the latent is kept small (L2) and the decompressor
# smooth around it (Gaussian noise, as a denoising autoencoder). The runtime plays blends of nearby cycles' points
# (target.js), so a share of each batch (--mix) is such a blend, a cycle and one of its nearest by control (of its gait
# class with --within: standing, walking or running), whose record must come out blended alike (mixup, Zhang et al. 2018).
# Over the cycle's phases, as the runtime reads them: each contact on its own range against the truth's (--reading), and
# the feet posed by forward kinematics (--feet): their place and world velocity against the truth's, and still and at
# the truth's height while the truth has them down (the foot contact loss of Shi et al. 2020 and Tevet et al. 2023).
# --sprint samples the fastest cycles more. Deterministic: fixed seeds and deterministic kernels.
# Usage: tools/learn/.venv/Scripts/python tools/learn/train.py [--latent 8] [--hidden 256] [--steps 30000] [--holdout F]
#        [--pca] [--out data/learn/lmm.bin]   (run `node tools/learn/dataset.mjs` first)
# tools/learn/weights/lmm.bin is train.py --reading 1 --feet 0.5 --within --sprint 2
import argparse, json, os, struct, time
os.environ.setdefault('CUBLAS_WORKSPACE_CONFIG', ':4096:8')
import numpy as np
import torch
from torch import nn

HERE = os.path.dirname(os.path.abspath(__file__))
MAGIC = 0x4E415941
# the runtime's contact reading (runtime.js pointContact, ON) and a foot point's lock (ground.js 'locked' on); SPRINT m/s;
# TAU s a foot velocity error is taken over; foot errors in decimetres, so they weigh about as the record's do
ON, LOCK, SPRINT, TAU, DM = 0.6, 0.5, 4.0, 0.1, 10

parser = argparse.ArgumentParser()
parser.add_argument('--data', default=os.path.join(HERE, 'out/cycles'))
parser.add_argument('--out', default=os.path.join(HERE, 'out/lmm.bin'))
parser.add_argument('--latent', type=int, default=8)
parser.add_argument('--hidden', type=int, default=256)
parser.add_argument('--depth', type=int, default=2, help="the decompressor's hidden layers")
parser.add_argument('--encoder', type=int, default=256)
parser.add_argument('--steps', type=int, default=30000)
parser.add_argument('--batch', type=int, default=256)
parser.add_argument('--lr', type=float, default=1e-3)
parser.add_argument('--noise', type=float, default=0.05, help='sd of the Gaussian noise on the latent while training')
parser.add_argument('--l2', type=float, default=1e-3, help="weight of the latent's L2")
parser.add_argument('--mix', type=float, default=0.5, help='share of each batch that is a blend of a cycle and a near one')
parser.add_argument('--neighbours', type=int, default=12, help='how many nearest by control a blend picks from')
parser.add_argument('--within', action='store_true', help='blend only cycles of one gait class')
parser.add_argument('--contact', type=float, default=2.5, help="the contact channels' weight against the dataset's")
parser.add_argument('--ranges', type=int, default=1, help="the decompressor also answers the contact ranges (1), or the runtime takes its curves' (0)")
parser.add_argument('--reading', type=float, default=0, help='weight of the contacts as the runtime reads them, over the phases')
parser.add_argument('--feet', type=float, default=0, help="weight of the feet's place, velocity and stillness while down, over the phases")
parser.add_argument('--sprint', type=float, default=0, help=f'extra times a cycle of {SPRINT} m/s or more is sampled')
parser.add_argument('--phases', type=int, default=32)
parser.add_argument('--precision', choices=['i8', 'f32'], default='f32', help='how the weights are written (f32, or int8 with a scale per row); the model file stores the decompressor int8 either way')
parser.add_argument('--holdout', type=int, default=-1, help='fold left out and tested on (-1: train on all)')
parser.add_argument('--pca', action='store_true', help="decompressor only, from the default PCA latent's points")
parser.add_argument('--seed', type=int, default=1)
parser.add_argument('--events', help='a file the run is told to as training events (src/training/events.js), a line each')
args = parser.parse_args()

torch.manual_seed(args.seed); np.random.seed(args.seed)
torch.use_deterministic_algorithms(True)
device = 'cuda' if torch.cuda.is_available() else 'cpu'

info = json.load(open(args.data + '.json'))
raw = np.fromfile(args.data + '.bin', dtype=np.float32)
take = lambda name: raw[info['shapes'][name]['offset']:info['shapes'][name]['offset'] + info['shapes'][name]['length']]
width, RANGES = info['record'], info['ranges']
out_width = width + RANGES * args.ranges
full, control, pca = take('records').reshape(-1, width + RANGES), take('control').reshape(-1, 3), take('pca').reshape(-1, info['dims'])
records, weights, folds = full[:, :out_width], take('weights')[:out_width], take('folds').astype(int)
train_rows = folds != args.holdout
test_rows = folds == args.holdout

def stats(a):
    mean, sd = a[train_rows].mean(0), a[train_rows].std(0)
    return mean, np.maximum(sd, 1e-4 * max(sd.max(), 1e-8))

r_mean, r_sd = stats(records)
x_mean, x_sd = stats(pca if args.pca else control)
tensor = lambda a: torch.tensor(np.ascontiguousarray(a), dtype=torch.float32, device=device)
R, FULL, R_MEAN, R_SD = tensor((records - r_mean) / r_sd), tensor(full), tensor(r_mean), tensor(r_sd)
X = tensor(((pca if args.pca else control) - x_mean) / x_sd)
# each slot's error in metres of motion, normalized so the loss is a mean square over the record
C, terms = info['channels'], np.array(info['terms'])
contact_slots = [1 + c for c in range(C - 4, C)] + [1 + C + 2 * t + i for t in np.flatnonzero(terms[:, 1] >= C - 4) for i in (0, 1)] + list(range(width, out_width))
weights = weights.copy(); weights[contact_slots] *= args.contact
lam = tensor(weights * r_sd); lam = lam / lam.pow(2).mean().sqrt()

# ---- the cycle over its phases: the channels the feet and contacts need, the feet posed by forward kinematics (synth.js
# Body.fk at heading 0), and the contacts as the runtime reads them
skeleton = info['skeleton']; parents, names = skeleton['parents'], skeleton['names']
POINTS = [names.index(n) for n in ('RightAnkle', 'RightToe', 'LeftAnkle', 'LeftToe')]
def ancestry(b): return [b] + ancestry(parents[b]) if b >= 0 else []
# (the bones from the hips to the contact points, a level a depth, so each level is posed at once from the one above)
depth = {a: len(ancestry(a)) for p in POINTS for a in ancestry(p)}
chain = sorted(depth, key=lambda b: (depth[b], b))
levels = [[b for b in chain if depth[b] == d] for d in range(1, max(depth.values()) + 1)]
above = [[levels[d - 1].index(parents[b]) for b in level] if d else [] for d, level in enumerate(levels)]
picked = [0, 1, 2, 3] + [4 + 3 * b + i for b in chain for i in range(3)] + list(range(C - 4, C))
column = {c: j for j, c in enumerate(picked)}
phase = 2 * np.pi * np.arange(args.phases) / args.phases
basis = np.zeros((width, args.phases, len(picked)), np.float32)
for c, j in column.items(): basis[1 + c, :, j] = 1
for t, (k, c) in enumerate(terms):
    if c in column: basis[1 + C + 2 * t, :, column[c]] = np.cos((k + 1) * phase); basis[2 + C + 2 * t, :, column[c]] = -np.sin((k + 1) * phase)

def matrix(q):
    w, x, y, z = q
    return [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]
BASIS, MEAN_ROT = tensor(basis.reshape(width, -1)), tensor([matrix(skeleton['meanQ'][b]) for b in chain])
OFFSETS = tensor([skeleton['offsets'][b] for b in chain])[..., None]
index = lambda a: torch.tensor(a, device=device)
ABOVE, AT_POINTS = [index(up) for up in above], index([chain.index(b) for b in POINTS])

def rodrigues(v):
    a2 = v.pow(2).sum(-1)[..., None, None] + 1e-12; a = a2.sqrt(); x, y, z = v.unbind(-1); zero = torch.zeros_like(x)
    K = torch.stack([zero, -z, y, z, zero, -x, -y, x, zero], -1).view(*v.shape, 3)
    return torch.eye(3, device=v.device) + torch.sin(a) / a * K + (1 - torch.cos(a)) / a2 * K @ K

def over_phases(record):
    """record (B, width) in its units: the contact points' places and world velocities (B, P, 4, 3) and contacts (B, P, 4)"""
    x = (record @ BASIS).view(len(record), args.phases, len(picked))
    local = MEAN_ROT @ rodrigues(x[..., 4:4 + 3 * len(chain)].unflatten(-1, (len(chain), 3)))
    zero = torch.zeros_like(x[..., 3])
    rot, at, start = [local[..., :1, :, :]], [torch.stack([zero, x[..., 3], zero], -1)[..., None, :]], 1
    for level, up in zip(levels[1:], ABOVE[1:]):
        parent = rot[-1][..., up, :, :]
        at.append(at[-1][..., up, :] + (parent @ OFFSETS[start:start + len(level)])[..., 0])
        rot.append(parent @ local[..., start:start + len(level), :, :]); start += len(level)
    place = torch.cat(at, -2)[..., AT_POINTS, :]
    # (the root carries the points at its forward, sideways and turning speed; the phase moves P/2 / period a step)
    cadence, turn = (args.phases / 2) / torch.exp(record[:, 0]).view(-1, 1, 1, 1), x[..., 2:3]
    root = torch.stack([x[..., 1:2] + turn * place[..., 2], torch.zeros_like(place[..., 1]), x[..., 0:1] - turn * place[..., 0]], -1)
    return place, (place.roll(-1, 1) - place.roll(1, 1)) * cadence + root, x[..., -4:]

def reading(contact, ranges=None):
    """the contacts as the runtime reads them: each on its range (B, 8), or its curve's, when that is wide enough"""
    lo, hi = (contact.amin(1), contact.amax(1)) if ranges is None else (ranges[:, 0::2], ranges[:, 1::2])
    lo, hi = lo[:, None], hi[:, None]
    return torch.where((hi >= ON) & (hi - lo >= 0.2), (contact - lo) / (hi - lo).clamp_min(0.2), contact)

def phase_losses(guess, truth):
    """a decoded batch (normalized) against its true records and ranges: the readings' mean square and the feet's (dm)"""
    g = guess * R_SD + R_MEAN
    (p, tp), (v, tv), (c, tc) = [t.chunk(2) for t in over_phases(torch.cat([g[:, :width], truth[:, :width]]))]
    r, tr = reading(c, g[:, width:] if args.ranges else None), reading(tc, truth[:, width:])
    down = (tr > LOCK).float()
    feet = (DM * (p - tp)).pow(2).mean() + (DM * TAU * (v - tv)).pow(2).mean()
    held = down[..., None] * torch.cat([DM * TAU * v[..., 0::2], DM * (p[..., 1:2] - tp[..., 1:2])], -1)
    return (r - tr).pow(2).mean(), feet + held.pow(2).mean()

def mlp(sizes):
    layers = []
    for k, (a, b) in enumerate(zip(sizes, sizes[1:])):
        layers.append(nn.Linear(a, b))
        if k < len(sizes) - 2: layers.append(nn.ELU())
    return nn.Sequential(*layers).to(device)

latent = 0 if args.pca else args.latent
compressor = None if args.pca else mlp([width, args.encoder, args.encoder, latent])
decompressor = mlp([X.shape[1] + latent] + [args.hidden] * args.depth + [out_width])
params = list(decompressor.parameters()) + (list(compressor.parameters()) if compressor else [])
# (on CUDA every step is one captured graph: the losses over the phases are many small kernels)
graphed = device == 'cuda'
lr = torch.tensor(args.lr, device=device)
optimizer = torch.optim.AdamW(params, lr=lr, weight_decay=1e-4, capturable=graphed)
cosine = lambda step: args.lr * (0.01 + 0.99 * (1 + np.cos(np.pi * step / args.steps)) / 2)
phased = args.reading > 0 or args.feet > 0

def point(rows):
    z = compressor(R[rows, :width]) if compressor else None
    return (X[rows] if z is None else torch.cat([X[rows], z], 1)), z

def loss_of(rows, noise=0.0, near=None, phases=phased):
    p, z = point(rows)
    target, truth = R[rows], FULL[rows]
    if near is not None:
        blended = torch.rand(len(rows), 1, device=device) < args.mix
        w = torch.where(blended, torch.rand(len(rows), 1, device=device), torch.ones(len(rows), 1, device=device))
        q, _ = point(near)
        p, target, truth = w * p + (1 - w) * q, w * target + (1 - w) * R[near], w * truth + (1 - w) * FULL[near]
    if z is not None: p = torch.cat([p[:, :X.shape[1]], p[:, X.shape[1]:] + noise * torch.randn_like(z)], 1)
    guess = decompressor(p)
    out = {'recon': ((guess - target) * lam).pow(2).mean(), 'latent': z.pow(2).mean() if z is not None else torch.zeros((), device=device)}
    if phases: out['reading'], out['feet'] = phase_losses(guess, truth)
    return out

total = lambda t: t['recon'] + args.l2 * t['latent'] + sum(getattr(args, k) * t[k] for k in ('reading', 'feet') if k in t)
train_index, test_index = np.flatnonzero(train_rows), np.flatnonzero(test_rows)
train_t = torch.tensor(train_index, device=device)
# gait classes, as the truth moves and reads its contacts: 0 standing, 1 walking, 2 running (both feet off a sixteenth of
# the cycle or more)
with torch.no_grad(): reads = reading(over_phases(FULL[:, :width])[2], FULL[:, width:])
moving = np.hypot(control[:, 0], control[:, 1])
gait = np.where(moving < 0.3, 0, np.where((reads.amax(2) < LOCK).float().mean(1).cpu().numpy() >= 1 / 16, 2, 1))
print('gait classes (standing, walking, running):', np.bincount(gait, minlength=3).tolist(), flush=True)
# each cycle's nearest training cycles by control, on the scales the runtime's target matches over (target.js WIDTH)
scaled = tensor(control / np.array([0.35, 0.35, 0.6], dtype=np.float32))
distance = torch.cdist(scaled, scaled[train_t])
distance[train_t, torch.arange(len(train_index), device=device)] = float('inf')
if args.within: distance[torch.tensor(gait[:, None] != gait[train_index][None, :], device=device)] = float('inf')
neighbours = train_index[distance.topk(args.neighbours, largest=False).indices.cpu().numpy()]
odds = 1 + args.sprint * (moving[train_index] >= SPRINT); odds = odds / odds.sum()
curve, started = [], time.time()
events = open(args.events, 'w') if args.events else None
def say(kind, **fields):
    if events: events.write(json.dumps({'kind': kind, 't': round((time.time() - started) * 1000), **fields}) + '\n'); events.flush()
say('run', id=os.path.basename(args.out), trains='learned', clips=len(set(info['clips'])), settings={k: v for k, v in vars(args).items() if k not in ('data', 'out', 'events')})
say('stage', stage='train', state='start')
generator = np.random.default_rng(args.seed)
rows, near = torch.zeros(args.batch, dtype=torch.long, device=device), torch.zeros(args.batch, dtype=torch.long, device=device)
def draw():
    chosen = generator.choice(train_index, args.batch, p=odds)
    rows.copy_(torch.from_numpy(chosen)); near.copy_(torch.from_numpy(neighbours[chosen, generator.integers(0, args.neighbours, args.batch)]))
def train_step():
    total(loss_of(rows, args.noise, near if args.mix else None)).backward(); optimizer.step()
# (a few steps run eagerly on a side stream first, as CUDA graph capture wants)
WARM, graph, side = 3, None, torch.cuda.Stream() if graphed else None
for step in range(args.steps + 1):
    draw(); lr.fill_(cosine(step))
    if graph: graph.replay()
    elif not graphed: optimizer.zero_grad(); train_step()
    elif step < WARM:
        side.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(side): optimizer.zero_grad(); train_step()
        torch.cuda.current_stream().wait_stream(side)
    else:
        graph = torch.cuda.CUDAGraph(); optimizer.zero_grad(set_to_none=True)
        with torch.cuda.graph(graph): train_step()
        graph.replay()
    if step % 250 == 0:
        with torch.no_grad():
            entry = {'step': step, **{k: float(v) for k, v in loss_of(train_t, phases=True).items()}}
            entry['train'] = entry.pop('recon')
            if len(test_index):
                held = loss_of(torch.tensor(test_index, device=device), phases=True)
                entry.update({'test' if k == 'recon' else f'test {k}': float(v) for k, v in held.items() if k != 'latent'})
        curve.append(entry); say('learn', of=args.steps, **entry)
        if step % 2500 == 0: print(json.dumps({k: round(v, 5) for k, v in entry.items()}), f'{time.time() - started:.0f} s', flush=True)

# the networks for inference: normalization folded into their first and last layers, row-major (outputs x inputs)
def layers_of(net, in_mean=None, in_sd=None, out_mean=None, out_sd=None):
    linear = [m for m in net if isinstance(m, nn.Linear)]
    out = []
    for k, m in enumerate(linear):
        w, b = m.weight.detach().double().cpu().numpy(), m.bias.detach().double().cpu().numpy()
        if k == 0 and in_sd is not None: b = b - w @ (in_mean / in_sd); w = w / in_sd[None, :]
        if k == len(linear) - 1 and out_sd is not None: w = w * out_sd[:, None]; b = b * out_sd + out_mean
        out.append({'inputs': w.shape[1], 'outputs': w.shape[0], 'activation': 'elu' if k < len(linear) - 1 else 'linear', 'w': w.astype(np.float32), 'b': b.astype(np.float32)})
    return out

r_mean64, r_sd64 = r_mean.astype(np.float64), r_sd.astype(np.float64)
networks = {'decompressor': layers_of(decompressor, out_mean=r_mean64, out_sd=r_sd64)}
if args.pca: networks['decompressor'] = layers_of(decompressor, x_mean.astype(np.float64), x_sd.astype(np.float64), r_mean64, r_sd64)
if compressor: networks['compressor'] = layers_of(compressor, r_mean64[:width], r_sd64[:width])

buffers, blobs, offset = {}, [], 0
header_networks = {}
for name, layers in networks.items():
    header_networks[name] = {'layers': []}
    for k, l in enumerate(layers):
        entry = {'inputs': l['inputs'], 'outputs': l['outputs'], 'activation': l['activation']}
        # (int8 rows, each on its own scale, as learned/mlp.js quantized stores them)
        scales = np.maximum(np.abs(l['w']).max(1), 1e-12) / 127
        parts = {'w': np.round(l['w'] / scales[:, None]).astype(np.int8), 's': scales.astype(np.float32)} if args.precision == 'i8' else {'w': l['w']}
        for part, data in {**parts, 'b': l['b']}.items():
            key = f'{name}.{k}.{part}'; data = data.ravel(); fill = (4 - data.nbytes % 4) % 4
            buffers[key] = {'offset': offset, 'length': int(data.size), 'type': 'i8' if data.dtype == np.int8 else 'f32', 'scale': 1}
            blobs.append(data.tobytes() + bytes(fill)); offset += data.nbytes + fill
            entry[{'w': 'weights', 'b': 'bias', 's': 'scales'}[part]] = key
        header_networks[name]['layers'].append(entry)

final = curve[-1]
say('stage', stage='train', state='end', ms=round((time.time() - started) * 1000))
header = {
    'version': 1, 'technique': 'Learned Motion Matching compressor and decompressor (Holden et al. 2020)',
    'input': 'pca' if args.pca else 'control', 'terms': info['terms'], 'record': info['record'], 'ranges': info['ranges'],
    'control': {'mean': x_mean.tolist(), 'scale': x_sd.tolist()}, 'latent': latent,
    'networks': header_networks, 'buffers': buffers,
    'training': {**{k: v for k, v in vars(args).items() if k not in ('data', 'out')}, 'device': device, 'torch': torch.__version__, 'final': final, 'curve': curve},
}
text = json.dumps(header).encode()
pad = lambda n: (4 - n % 4) % 4
os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
with open(args.out, 'wb') as f:
    f.write(struct.pack('<II', MAGIC, len(text))); f.write(text); f.write(b'\0' * pad(8 + len(text)))
    for blob in blobs: f.write(blob)
say('done', ok=True, ms=round((time.time() - started) * 1000))
print(f"wrote {args.out}: {sum(l['w'].size + l['b'].size for l in networks['decompressor'])} decompressor parameters, final {json.dumps(final)}")
