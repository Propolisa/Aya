# Joint positions and each bone's twist as BVH for the corpus (Y up, metres, facing +Z, Mixamo-style names, the
# hierarchy below): the shared writer of the treadmill runners (dijon_bvh.py, bath_bvh.py).
# Each bone's frame is aimed along the bone (joint to child) and twisted by its `left` (a direction per frame toward the
# body's left, from the source's own segment axes or markers). The rest pose lays each bone's mean anatomical offset (in
# its parent's frame) out standing; each frame's local rotation is the parent's frame against the child's, so the BVH's
# joints land where the source's are. A treadmill's belt is put back: `belt` m/s carries the hips forward.
import os
import numpy as np

unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
mid = lambda *ps: sum(ps) / len(ps)

# the hierarchy: joint, parent, the child its bone aims at, its rest aim (1 up, -1 down, 0 across: along its mean way)
BONES = [('Hips', None, 'Spine', 1), ('Spine', 'Hips', 'Neck', 1), ('Neck', 'Spine', 'Head', 1), ('Head', 'Neck', 'Head_end', 1)]
for s in ('Left', 'Right'):
    BONES += [(f'{s}Shoulder', 'Neck', f'{s}Arm', 0), (f'{s}Arm', f'{s}Shoulder', f'{s}ForeArm', -1), (f'{s}ForeArm', f'{s}Arm', f'{s}Hand', -1),
              (f'{s}Hand', f'{s}ForeArm', f'{s}HandEnd', -1), (f'{s}UpLeg', 'Hips', f'{s}Leg', -1), (f'{s}Leg', f'{s}UpLeg', f'{s}Foot', -1),
              (f'{s}Foot', f'{s}Leg', f'{s}ToeBase', 0), (f'{s}ToeBase', f'{s}Foot', f'{s}ToeBase_end', 0)]
ENDS = {'Head': 'Head_end', 'LeftHand': 'LeftHandEnd', 'RightHand': 'RightHandEnd', 'LeftToeBase': 'LeftToeBase_end', 'RightToeBase': 'RightToeBase_end'}
NAMES = [b[0] for b in BONES] + list(ENDS.values())
STRETCH = 1.15  # (the most a leg or arm bone's length may vary over a run, 95th percentile over 5th)

def unsteady(J):
    """The limb bones whose length varies more than STRETCH over the run: a joint centre from misplaced or lost markers,
    which no rigid skeleton can follow."""
    limbs = [(n, c) for n, p, c, up in BONES if up == -1]
    return [n for n, c in limbs if (lambda l: np.percentile(l, 95) / np.percentile(l, 5))(np.linalg.norm(J[c] - J[n], axis=-1)) > STRETCH]

def basis(J):
    """The turn taking a lab's joints (any axes) into BVH's: up the lab's axis nearest the ankles to the hips (a lab's
    vertical is one of its axes; a runner's lean is not), forward the way the hips travel over ground (level with the planted feet), or on a treadmill
    against the planted feet's drift on the belt, left from the hip joints (so a mirrored lab comes out the right way
    round). J: name -> (frames, 3)."""
    lean = np.nanmean(J['Hips'] - mid(J['LeftFoot'], J['RightFoot']), 0); k = int(np.argmax(np.abs(lean)))
    up = np.eye(3)[k] * np.sign(lean[k])
    feet = np.stack([J['LeftFoot'], J['RightFoot']]); h = feet @ up; low = np.argmin(h, 0); planted = feet[low, np.arange(len(low))]
    drift = np.diff(planted, axis=0); keep = (planted @ up)[1:] < np.nanpercentile(planted @ up, 20) + 0.02
    travel = J['Hips'][-1] - J['Hips'][0]; travel = travel - up * (travel @ up)
    overground = np.linalg.norm(travel) > 1
    fwd = travel if overground else -np.nanmedian(drift[keep], 0); fwd = unit(fwd - up * (fwd @ up))
    if overground:  # (a runway can tilt from the lab's axis: up turns until the planted feet keep one height along it)
        steps = planted[1:][keep]; slope = np.polyfit(steps @ fwd, steps @ up, 1)[0]
        up = unit(up - slope * fwd); fwd = unit(fwd - up * (fwd @ up))
    left = unit(np.nanmean(J['LeftUpLeg'] - J['RightUpLeg'], 0)); left = unit(left - up * (left @ up) - fwd * (left @ fwd))
    return np.stack([left, up, fwd])  # (rows: BVH's axes in the lab's; a lab vector v is v @ B.T in BVH's)

def belt_speed(J, fps):
    """The belt's speed (m/s): how fast the lower, planted foot drifts back, in BVH axes."""
    a = np.stack([J['LeftFoot'], J['RightFoot']]); low = np.argmin(a[:, :, 1], 0); p = a[low, np.arange(len(low))]
    drift = -np.diff(p[:, 2]) * fps; floor = np.percentile(p[:, 1], 20)
    return float(np.median(drift[p[1:, 1] < floor + 0.02]))

ORDERS = ['ZXY', 'XYZ', 'YZX', 'XZY', 'ZYX', 'YXZ']
def euler(R, order):
    """Angles (degrees, in `order`) of rotation matrices (frames, 3, 3): R = R_i R_j R_k for order ijk."""
    i, j, k = ('XYZ'.index(a) for a in order); s = 1 if (j - i) % 3 == 1 else -1  # (an even order or an odd one)
    b = np.arcsin(np.clip(s * R[:, i, k], -1, 1)); a = np.arctan2(-s * R[:, j, k], R[:, k, k]); c = np.arctan2(-s * R[:, i, j], R[:, i, i])
    return np.degrees(np.stack([a, b, c], -1))

def euler_best(R):
    """The order (and its angles) whose middle angle stays farthest from 90 degrees over the run: no gimbal lock where a
    knee bends past a right angle about its hinge."""
    order = min(ORDERS, key=lambda o: np.max(np.abs(euler(R, o)[:, 1])))
    return order, euler(R, order)

def write(path, J, left, fps, belt=0.0, every=1):
    """J: name -> (frames, 3) in BVH axes (every name of NAMES); left: bone -> (frames, 3) toward the body's left."""
    world, rest, parent_of = {}, {}, {n: p for n, p, *_ in BONES}
    for name, _, child, up in BONES:
        aim = unit(J[child] - J[name]); l = left[name]
        if up == 0 and name.endswith('Shoulder'):  # (a collar aims sideways: its twist is the trunk's forward)
            fwd = np.cross(unit(J['Neck'] - J['Spine']), l); x = unit(np.cross(aim, fwd))
        else: x = unit(l - aim * np.sum(l * aim, -1, keepdims=True))
        world[name] = np.stack([x, aim, np.cross(x, aim)], -1)
        mean_aim = unit(np.mean(aim, 0))  # (rest: the bone straight up or down, or along its mean way where it runs across)
        a0 = np.array([0, up, 0.0]) if up else np.array([np.sign(mean_aim[0]), 0, 0.0]) if name.endswith('Shoulder') else unit(mean_aim * [1, 0, 1])
        x0 = np.array([1.0, 0, 0]) if abs(a0[0]) < 0.9 else np.array([0, 0, -np.sign(a0[0])])
        x0 = unit(x0 - a0 * np.dot(x0, a0)); rest[name] = np.stack([x0, a0, np.cross(x0, a0)], -1)
    offs = {nm: rest[p] @ np.mean(np.einsum('fji,fj->fi', world[p], J[nm] - J[p]), 0) for nm, p, *_ in BONES if p}
    for nm, end in ENDS.items(): offs[end] = rest[nm] @ np.mean(np.einsum('fji,fj->fi', world[nm], J[end] - J[nm]), 0)
    R = {nm: np.einsum('fij,kj->fik', world[nm], rest[nm]) for nm, *_ in BONES}  # (rest to now, world)
    local = {nm: R[nm] if parent_of[nm] is None else np.einsum('fji,fjk->fik', R[parent_of[nm]], R[nm]) for nm, *_ in BONES}
    eul = {nm: euler_best(local[nm]) for nm in local}
    lines, chans = ['HIERARCHY'], []
    def emit(nm, depth):
        pad = '\t' * depth; o = np.zeros(3) if parent_of[nm] is None else offs[nm]; rot = ' '.join(f'{a}rotation' for a in eul[nm][0])
        lines.extend([f'{pad}{"ROOT" if parent_of[nm] is None else "JOINT"} {nm}', pad + '{', f'{pad}\tOFFSET {o[0]:.5f} {o[1]:.5f} {o[2]:.5f}',
                      f'{pad}\tCHANNELS {"6 Xposition Yposition Zposition" if parent_of[nm] is None else "3"} {rot}'])
        chans.append(nm)
        for c, p, *_ in BONES:
            if p == nm: emit(c, depth + 1)
        if nm in ENDS:
            e = offs[ENDS[nm]]; lines.extend([f'{pad}\tEnd Site', f'{pad}\t{{', f'{pad}\t\tOFFSET {e[0]:.5f} {e[1]:.5f} {e[2]:.5f}', f'{pad}\t}}'])
        lines.append(pad + '}')
    emit('Hips', 0)
    n = len(J['Hips']); frames = range(0, n, every)
    lines += ['MOTION', f'Frames: {len(frames)}', f'Frame Time: {every / fps:.6f}']
    root = J['Hips'] + np.outer(np.arange(n) / fps * belt, [0, 0, 1])
    lines += [' '.join(f'{v:.5f}' for v in [*root[f]] + [v for nm in chans for v in eul[nm][1][f]]) for f in frames]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', newline='\n') as fh: fh.write('\n'.join(lines) + '\n')
