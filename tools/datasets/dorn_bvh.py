# The Dorn sprints (Dorn, Schache and Pandy 2012, J Exp Biol; SimTK "runningspeeds", MIT licence, Copyright (c) 2012
# Stanford University): one runner overground at 3.56 and 5.20 m/s (of 3.56, 5.20, 7.00 and 9.49), full-body markers at 250 Hz, as BVH for
# the corpus (joint_bvh.py), 50 fps. Joint centres (hips by Harrington from the iliac
# spines and the sacrum, knees and ankles at the middle of their markers, the medial ones in the static trial only and
# carried by their clusters, toes between the metatarsal heads; neck between C7 and the manubrium, shoulders, elbows,
# wrists); no head markers, so the head rides the trunk; each bone's twist from a marker pair across it.
# Usage: tools/learn/.venv/Scripts/python.exe -I tools/datasets/dorn_bvh.py   (reads data/running/dorn, writes data/dorn/*.bvh)
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # (its neighbours, run isolated as -I runs it)
from running_data import read_c3d, joints_from, carried
from joint_bvh import write, basis, unsteady, unit, mid

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = os.path.join(HERE, 'data', 'running', 'dorn'), os.path.join(HERE, 'data', 'dorn')
EVERY_S = 0.02  # (written at 50 fps)
# (the 7.00 and 9.49 m/s runs' stances are a frame or two at the analysis's 30 fps, too short to read as planted)
RUNS = {'Run35ms/JA1Gait21': 3.56, 'Run5ms/JA1Gait27': 5.20}
DORN = {
    'RASIS': 'RASI', 'LASIS': 'LASI', 'RPSIS': 'SACR', 'LPSIS': 'SACR',
    'knee': {'R': ('RLEPI', 'RMEPI'), 'L': ('LLEPI', 'LMEPI')},
    'ankle': {'R': ('RLMAL', 'RMMAL'), 'L': ('LLMAL', 'LMMAL')},
    'toe': {'R': ('RP1MT', 'RP5MT'), 'L': ('LP1MT', 'LP5MT')},
    'cluster': {**{f'{s}MEPI': [f'{s}TH{m}' for m in ('LP', 'LD', 'AP', 'AD')] + [f'{s}LEPI'] for s in 'RL'},
                **{f'{s}MMAL': [f'{s}TI{m}' for m in ('AP', 'AD', 'LAT')] + [f'{s}LMAL'] for s in 'RL'}},
}
DORN_UPPER = {'C7': 'C7', 'jugular': 'MAN', 'acromion': {'R': 'RSH', 'L': 'LSH'}, 'elbow': {'R': 'RELB', 'L': 'LELB'},
              'wrist': {'R': ('RWR', 'RWR'), 'L': ('LWR', 'LWR')}}

def convert(name, run_path, speed):
    sm, _ = read_c3d(os.path.join(SRC, 'Static', 'JA1Static05.c3d')); static = {k: np.nanmedian(v, 0) for k, v in sm.items()}
    m, fps = read_c3d(run_path); J0 = joints_from(m, static, fps, DORN, DORN_UPPER)
    trunk = unit(J0['neck'] - J0['hips']); j = {}
    j['Hips'] = J0['hips']; j['Spine'] = J0['hips'] + 0.4 * (J0['neck'] - J0['hips']); j['Neck'] = J0['neck']
    j['Head'] = J0['neck'] + 0.1 * trunk; j['Head_end'] = J0['neck'] + 0.25 * trunk
    for s, S in (('Left', 'L'), ('Right', 'R')):
        j[f'{s}Shoulder'] = J0['neck'] + 0.35 * (J0['shoulder' + S] - J0['neck']); j[f'{s}Arm'] = J0['shoulder' + S]
        j[f'{s}ForeArm'] = J0['elbow' + S]; j[f'{s}Hand'] = J0['wrist' + S]; j[f'{s}HandEnd'] = J0['wrist' + S] + 0.08 * unit(J0['wrist' + S] - J0['elbow' + S])
        j[f'{s}UpLeg'] = J0['hip' + S]; j[f'{s}Leg'] = J0['knee' + S]; j[f'{s}Foot'] = J0['ankle' + S]; j[f'{s}ToeBase'] = J0['toe' + S]
        along = m[f'{S}TOE'] - J0['toe' + S]; along = along - trunk * np.sum(along * trunk, -1, keepdims=True)  # (the toes lie along the floor)
        j[f'{s}ToeBase_end'] = J0['toe' + S] + 0.05 * unit(along)
    # (toward the body's left: across the pelvis and the shoulders; each limb by its lateral marker, out on the left
    # side and in on the right)
    pelvis, thorax = m['LASI'] - m['RASI'], m['LSH'] - m['RSH']
    left = {'Hips': pelvis, 'Spine': thorax, 'Neck': thorax, 'Head': thorax}
    for s, S, sign in (('Left', 'L', 1), ('Right', 'R', -1)):
        knee = sign * (m[f'{S}LEPI'] - J0['knee' + S]); ankle = sign * (m[f'{S}LMAL'] - J0['ankle' + S]); foot = sign * (m[f'{S}P5MT'] - J0['toe' + S])
        left.update({f'{s}Shoulder': thorax, f'{s}Arm': thorax, f'{s}ForeArm': thorax, f'{s}Hand': thorax, f'{s}UpLeg': knee, f'{s}Leg': knee, f'{s}Foot': ankle, f'{s}ToeBase': foot})
    ok = np.all([np.isfinite(v).all(1) for v in [*j.values(), *left.values()]], 0); idx = np.flatnonzero(ok)
    if len(idx) < fps: return None
    keep = max(np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1), key=len)
    j = {k: v[keep] for k, v in j.items()}; left = {k: unit(v[keep]) for k, v in left.items()}
    bad = unsteady(j)
    if bad: print(name, 'dropped: unsteady', ', '.join(bad)); return None
    B = basis(j); j = {k: v @ B.T for k, v in j.items()}; left = {k: v @ B.T for k, v in left.items()}
    write(os.path.join(OUT, name + '.bvh'), j, left, fps, 0.0, max(1, round(EVERY_S * fps)))
    travel = float(np.linalg.norm((j['Hips'][-1] - j['Hips'][0])[[0, 2]]) / (len(keep) / fps))
    return {'file': name + '.bvh', 'speed': 'overground', 'belt': speed, 'travel': round(travel, 2), 'seconds': round(float(len(keep) / fps), 2)}

if __name__ == '__main__':
    index = []
    for trial, speed in RUNS.items():
        got = convert(f'JA1_run_{str(speed).replace(".", "_")}', os.path.join(SRC, trial + '.c3d'), speed)
        if got: index.append({**got, 'subject': 'JA1'}); print(got)
    with open(os.path.join(OUT, 'index.json'), 'w') as fh:
        json.dump({'source': 'Dorn, Schache and Pandy 2012; SimTK runningspeeds (MIT licence, Copyright (c) 2012 Stanford University)', 'runs': index}, fh, indent=1)
    print(len(index), 'runs')
