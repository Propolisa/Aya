# How long a leg's muscles are in any pose, for public/models/muscle-motion.json: OpenSim's Rajagopal 2016 full body model
# (MIT, https://simtk.org/projects/full_body) stood in random poses, each muscle's length then fitted as a sum over the
# joints it crosses. Told on poses kept out: a quarter at random, and the corner of the range where hip and knee are both deep.
#   python -P tools/datasets/muscle_paths.py <Rajagopal2016.osim> <muscle-motion.json to put them in>   (needs `pip install opensim`)
import json, sys
from itertools import product
import numpy as np
import opensim

JOINTS = dict(hip_flexion=(-30, 120), hip_adduction=(-35, 20), hip_rotation=(-35, 35), knee_angle=(0, 120), ankle_angle=(-40, 30), subtalar_angle=(-15, 15))
FEMUR, TIBIA = 0.4080, 0.4001  # (m, the model's own)
GROUPS = {'Quadriceps': (['recfem', 'vasmed', 'vaslat', 'vasint'], ['hip', 'knee'], FEMUR), 'Hamstrings': (['semimem', 'semiten', 'bflh', 'bfsh'], ['hip', 'knee'], FEMUR), 'Calf': (['gasmed', 'gaslat'], ['knee', 'foot'], TIBIA), 'Calf Lower': (['soleus'], ['foot'], TIBIA)}
MUSCLES = [m for ms, _, _ in GROUPS.values() for m in ms]

def lengths(path, count=6000):
    opensim.Logger.setLevelString('Off'); model = opensim.Model(path); state = model.initSystem()
    coordinates = [model.getCoordinateSet().get(f'{n}_r') for n in JOINTS]; muscles = [model.getMuscles().get(f'{m}_r') for m in MUSCLES]
    def at(q):
        for c, v in zip(coordinates, q): c.setValue(state, float(np.radians(v)), False)
        model.assemble(state); model.realizePosition(state); return [m.getLength(state) for m in muscles]
    low, high = np.array(list(JOINTS.values())).T; Q = np.random.default_rng(3).uniform(low, high, (count, len(low)))
    volume = np.array([m.getMaxIsometricForce() * m.getOptimalFiberLength() for m in muscles])
    return np.radians(Q), np.array([at(q) for q in Q]) - at(np.zeros(len(low))), volume

def turn(axis, t):
    c, s, o, z = np.cos(t), np.sin(t), np.ones_like(t), np.zeros_like(t)
    return np.moveaxis(np.array({'z': [[c, -s, z], [s, c, z], [z, z, o]], 'x': [[o, z, z], [z, c, -s], [z, s, c]], 'y': [[c, z, s], [z, o, z], [-s, z, c]]}[axis]), -1, 0)

# (which way the thigh goes: ahead, out, and how far up from straight down; and its turn about itself)
def thigh(flexion, adduction, rotation):
    H = turn('z', flexion) @ turn('x', adduction) @ turn('y', rotation); d = -H[:, :, 1]; v = np.cross([0, -1, 0], d); K = np.zeros((len(d), 3, 3))
    K[:, 0, 1], K[:, 0, 2], K[:, 1, 0], K[:, 1, 2], K[:, 2, 0], K[:, 2, 1] = -v[:, 2], v[:, 1], v[:, 2], -v[:, 0], -v[:, 1], v[:, 0]
    swing = np.eye(3) + K + K @ K / (1 - d[:, 1])[:, None, None]; T = np.swapaxes(swing, 1, 2) @ H
    return d[:, 0], d[:, 2], d[:, 1] + 1, np.arctan2(T[:, 0, 2], T[:, 0, 0])

TERMS = [t for t in product(range(4), repeat=4) if 0 < sum(t) <= 3 and t[2] <= 1]

def main(osim, out):
    Q, L, volume = lengths(osim); f, a, r, knee, foot, _ = Q.T; ahead, side, up, twist = thigh(f, a, r)
    X = {'hip': np.stack([ahead**i * side**j * up**k * twist**l for i, j, k, l in TERMS], 1), 'knee': np.stack([knee**i for i in range(1, 5)], 1), 'foot': np.stack([foot**i for i in range(1, 4)], 1)}
    rand = np.random.default_rng(0).random(len(Q)) < 0.25; corner = ((f > np.radians(80)) & (knee > np.radians(80))) | (foot < np.radians(-28)); told = json.load(open(out)); told['hip'] = TERMS
    for name, (muscles, joints, bone) in GROUPS.items():
        at = [MUSCLES.index(m) for m in muscles]; y = L[:, at] @ (volume[at] / volume[at].sum()) / bone; Z = np.hstack([X[j] for j in joints]); size = np.abs(Z).max(0); B = Z / size
        fit = lambda on: np.linalg.solve(B[on].T @ B[on] + 1e-4 * np.eye(B.shape[1]), B[on].T @ y[on]) / size
        off = 1000 * bone * (Z @ fit(~rand & ~corner) - y); print(f'{name}: kept out {np.sqrt((off[rand]**2).mean()):.2f} mm RMS, in the corner {np.sqrt((off[corner]**2).mean()):.2f}, at worst {abs(off).max():.1f}')
        w = np.split(fit(np.ones(len(Q), bool)).round(4), np.cumsum([X[j].shape[1] for j in joints])[:-1]); told['groups'][name]['path'] = {j: v.tolist() for j, v in zip(joints, w)}
    json.dump(told, open(out, 'w', newline='\n'), separators=(',', ':')); open(out, 'a', newline='\n').write('\n')

main(*sys.argv[1:])
