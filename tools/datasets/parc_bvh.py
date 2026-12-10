# Motion in PARC's format to BVH, one file per clip, with HOLD's joint names so the corpus retarget reads it as it reads
# HOLD, and each clip's terrain as box props (props.json: per clip, boxes of centre, size [x, up, depth], yaw 0):
#   parkour: hhtools Parkour Mocap (Hugging Face YaojieShen/hhtools_parkour_mocap, Apache-2.0: optical mocap of box
#     vaults, trapezoid and sloped obstacles, inclined planes, a balance beam, parkour runs and flips), terrain as a mesh
#   parc: PARC (Hugging Face mxucg/PARC, MIT; Xu, Shi, Yin and Peng, SIGGRAPH 2025: parkour over blocky terrain,
#     augmented and physically tracked), terrain as a heightfield, cut into boxes over its lowest level (its floor)
# The pickles are PARC MSFileData (motion_data: root_pos, root_rot, joint_rot (T, 14, 4) xyzw, local to the parent):
# read with a restricted unpickler that builds only numpy arrays and plain containers (a pickle can run code).
# The rig is PARC's humanoid.xml (hhtools/io/parc_ms_skeleton.py, Apache-2.0): z up, a T-pose at rest, the foot body
# at the ankle; it has no toes, collars, neck or hand ends, so those are added as fixed joints (no rotation of their
# own): a toe 0.15 m ahead of the ankle and 0.04 m down, a collar at the spine's centre line, the neck at the head.
# Usage: tools/learn/.venv/Scripts/python.exe -I tools/datasets/parc_bvh.py parkour|parc [source folders] (writes data/mocap/<set>)
import io, json, math, pickle, sys
from pathlib import Path
import numpy as np

SET = sys.argv[1]; SRC = [Path(p) for p in sys.argv[2:]] or [Path('data/mocap/hhtools')]; OUT = Path(f'data/mocap/{SET}')
NAMES = ['pelvis', 'torso', 'head', 'right_upper_arm', 'right_lower_arm', 'right_hand', 'left_upper_arm', 'left_lower_arm', 'left_hand',
         'right_thigh', 'right_shin', 'right_foot', 'left_thigh', 'left_shin', 'left_foot']
PARENTS = [-1, 0, 1, 1, 3, 4, 1, 6, 7, 0, 9, 10, 0, 12, 13]
OFFSETS = [[0, 0, 0], [0, 0, 0.236151], [0, 0, 0.223894], [-0.02405, -0.18311, 0.2435], [0, -0.274788, 0], [0, -0.258947, 0],
           [-0.02405, 0.18311, 0.2435], [0, 0.274788, 0], [0, 0.258947, 0], [0, -0.084887, 0], [0, 0, -0.421546], [0, 0, -0.40987],
           [0, 0.084887, 0], [0, 0, -0.421546], [0, 0, -0.40987]]
# BVH joints: (name, PARC body driving its rotation or None for a fixed joint, offset from its BVH parent, children)
def side(s, y):  # s 'Right'/'Left', y the sign of that side's y
    up, lo, hand, thigh, shin, foot = [NAMES.index(f'{s.lower()}_{b}') for b in ['upper_arm', 'lower_arm', 'hand', 'thigh', 'shin', 'foot']]
    arm = (f'{s}Shoulder', None, [-0.02405, 0, 0.2435], [(f'{s}Arm', up, [0, OFFSETS[up][1], 0], [(f'{s}ForeArm', lo, OFFSETS[lo], [(f'{s}Hand', hand, OFFSETS[hand], [(f'{s}HandEnd', None, [0, 0.1 * y, 0], [])])])])])
    leg = (f'{s}UpLeg', thigh, OFFSETS[thigh], [(f'{s}Leg', shin, OFFSETS[shin], [(f'{s}Foot', foot, OFFSETS[foot], [(f'{s}ToeBase', None, [0.15, 0, -0.04], [(f'{s}ToeBase_end', None, [0.06, 0, 0], [])])])])])
    return arm, leg
ra, rl = side('Right', -1); la, ll = side('Left', 1)
TREE = ('Hips', 0, [0, 0, 0], [('Spine', 1, OFFSETS[1], [ra, la, ('Neck', 2, OFFSETS[2], [('Head', None, [0, 0, 0.1], [('Head_end', None, [0, 0, 0.1], [])])])]), rl, ll])

class Safe(pickle.Unpickler):  # numpy arrays and plain containers only; any other class becomes a dict of its state
    def find_class(self, module, name):
        if module in ('numpy', 'numpy.core.multiarray', 'numpy._core.multiarray', 'numpy.core.numeric', 'numpy._core.numeric') and name in ('ndarray', 'dtype', '_reconstruct', 'scalar', '_frombuffer'):
            return getattr(sys.modules['numpy'] if name in ('ndarray', 'dtype') else __import__(module, fromlist=[name]), name)
        if module == 'collections' and name == 'OrderedDict': import collections; return collections.OrderedDict
        if module == 'builtins' and name in ('dict', 'list', 'tuple', 'set', 'frozenset', 'object'): return getattr(__builtins__, name) if hasattr(__builtins__, name) else __builtins__[name]
        class Plain(dict):
            def __setstate__(self, state): self.update(state if isinstance(state, dict) else {'state': state})
            def __reduce__(self): return (dict, ())
        Plain.__name__ = f'{module}.{name}'; return Plain

def euler_zyx(q):  # xyzw quaternion to BVH Z, Y, X degrees (R = Rz Ry Rx, as readBvh composes them)
    x, y, z, w = q
    r00, r10, r20 = 1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)
    r21, r22 = 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)
    return [math.degrees(math.atan2(r10, r00)), math.degrees(math.asin(max(-1, min(1, -r20)))), math.degrees(math.atan2(r21, r22))]

def header(node, depth, order):
    name, body, off, kids = node; pad = '\t' * depth; order.append(body)
    out = f"{pad}{'ROOT' if depth == 0 else 'JOINT'} {name}\n{pad}{{\n{pad}\tOFFSET {off[0]:.6f} {off[1]:.6f} {off[2]:.6f}\n"
    out += f"{pad}\tCHANNELS {'6 Xposition Yposition Zposition' if depth == 0 else '3'} Zrotation Yrotation Xrotation\n"
    for k in kids: out += header(k, depth + 1, order)
    if not kids: out += f"{pad}\tEnd Site\n{pad}\t{{\n{pad}\t\tOFFSET 0 0 0\n{pad}\t}}\n"
    return out + f"{pad}}}\n"

def obstacle(obj):  # the terrain mesh's vertices above the floor as one box (centre, size [x, up, depth], yaw 0), or None
    v = np.array([[float(t) for t in l.split()[1:4]] for l in obj.read_text().splitlines() if l.startswith('v ')])
    if not len(v): return None
    floor = np.percentile(v[:, 2], 5); up = v[v[:, 2] > floor + 0.05]
    if not len(up): return None
    lo, hi = up.min(0), up.max(0); lo[2] = floor
    return {'centre': [float((lo[0] + hi[0]) / 2), float((lo[1] + hi[1]) / 2), float((lo[2] + hi[2]) / 2)], 'size': [float(hi[0] - lo[0]), float(hi[2] - lo[2]), float(hi[1] - lo[1])], 'floor': float(floor)}

# PARC's first release keeps a clip as DeepMimic frames: root position, root rotation and each joint's degrees of
# freedom in body order, an exponential map per ball joint, an angle about its axis per hinge (elbows z, knees y), none
# for the hands
DOFS = [3, 3, 3, 1, 0, 3, 1, 0, 3, 1, 3, 3, 1, 3]; HINGE = {3: [0, 0, 1], 6: [0, 0, 1], 9: [0, 1, 0], 12: [0, 1, 0]}
def quat_exp(v):  # an exponential map (axis times angle) to an xyzw quaternion
    a = np.linalg.norm(v, axis=-1, keepdims=True); k = np.where(a > 1e-9, np.sin(a / 2) / np.maximum(a, 1e-9), 0.5)
    return np.concatenate([v * k, np.cos(a / 2)], -1)
def from_frames(frames):
    root_pos, root_rot, at, joints = frames[:, :3], quat_exp(frames[:, 3:6]), 6, []
    for j, n in enumerate(DOFS):
        d = frames[:, at:at + n]; at += n
        joints.append(quat_exp(d * HINGE[j] if j in HINGE else d) if n else np.tile([0, 0, 0, 1.0], (len(frames), 1)))
    return root_pos, root_rot, np.stack(joints, 1)

# a heightfield (cell centres at min_point + index * dx, x first) as boxes over its floor, within MARGIN m of where the
# clip's root goes (PARC's terrains are whole maps): the floor is the lowest ground there
MARGIN = 1.5
def blocks(td, path, lift=0.05):
    hf = np.round(np.asarray(td['hf'], dtype=np.float64), 2); dx = float(td['dx']); lo = np.asarray(td['min_point'], dtype=np.float64)
    a = np.clip(np.floor((path[:, :2].min(0) - MARGIN - lo) / dx).astype(int), 0, None); b = np.ceil((path[:, :2].max(0) + MARGIN - lo) / dx).astype(int) + 1
    hf = hf[a[0]:b[0], a[1]:b[1]]; lo = lo + a * dx
    floor = float(hf.min()); free = hf > floor + lift; boxes = []
    while free.any():  # (greedy: the first free cell grown along x then y over cells of its height)
        i, j = map(int, np.argwhere(free)[0]); h = hf[i, j]; same = free & (hf == h)
        i1 = i
        while i1 + 1 < hf.shape[0] and same[i1 + 1, j]: i1 += 1
        j1 = j
        while j1 + 1 < hf.shape[1] and same[i:i1 + 1, j1 + 1].all(): j1 += 1
        free[i:i1 + 1, j:j1 + 1] = False
        x0, y0, x1, y1 = lo[0] + (i - 0.5) * dx, lo[1] + (j - 0.5) * dx, lo[0] + (i1 + 0.5) * dx, lo[1] + (j1 + 0.5) * dx
        boxes.append({'centre': [(x0 + x1) / 2, (y0 + y1) / 2, (h - floor) / 2], 'size': [x1 - x0, float(h - floor), y1 - y0]})
    return boxes, floor

OUT.mkdir(exist_ok=True); props = {}; n = 0
for pkl in sorted(p for src in SRC for p in src.glob('**/*.pkl')):
    data = Safe(io.BytesIO(pkl.read_bytes())).load(); boxes = td = None
    if 'frames' in data: md = data; root_pos, root_rot, joint_rot = from_frames(np.asarray(data['frames'], dtype=np.float64))
    else:  # (each part is a pickle of its own)
        md = Safe(io.BytesIO(data['motion_data'])).load(); td = data.get('terrain_data') and Safe(io.BytesIO(data['terrain_data'])).load()
        root_pos, root_rot, joint_rot = (np.asarray(md[k], dtype=np.float64) for k in ('root_pos', 'root_rot', 'joint_rot'))
    if td is not None and 'hf' in td: boxes, floor = blocks(td, root_pos); root_pos = root_pos - [0, 0, floor]
    fps = float(md.get('fps') or 30); order = []; head = 'HIERARCHY\n' + header(TREE, 0, order)
    rows = []
    for t in range(len(root_pos)):
        row = list(root_pos[t])
        for body in order:
            q = root_rot[t] if body == 0 else joint_rot[t, body - 1] if body is not None else np.array([0, 0, 0, 1.0])
            row += euler_zyx(q)
        rows.append(' '.join(f'{v:.5f}' for v in row))
    name = '_'.join(p for p in pkl.stem.split('_') if p.isascii()) or f'clip{n}'
    (OUT / f'{name}.bvh').write_text(encoding='utf-8', data=head + f'MOTION\nFrames: {len(rows)}\nFrame Time: {1 / fps:.7f}\n' + '\n'.join(rows) + '\n')
    obj = pkl.with_name(pkl.stem + '_terrain.obj')
    if boxes is None: box = obstacle(obj) if obj.exists() else None; boxes = [box] if box else []
    props[name] = {'boxes': boxes, 'source': pkl.parent.name}; n += 1
(OUT / 'props.json').write_text(json.dumps(props, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'wrote {n} BVH files and props.json to {OUT}; with obstacles: {sum(1 for p in props.values() if p["boxes"])}')
