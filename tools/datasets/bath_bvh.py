# The Bath runners (Carter et al. 2024, CC BY 4.0) as BVH for the corpus (joint_bvh.py),
# 50 fps: full-body markers at 250 Hz on a treadmill at 90% and 110% of each runner's easy pace. Joint centres as
# running_data.py makes them (hips by Harrington, knees, ankles and toes at the middle of their markers, static-only
# markers carried by their clusters; neck, shoulders, elbows, wrists); no head markers (FL, FR, BL and BR are the
# treadmill's corners), so the head rides the trunk; each bone's twist from a marker pair across it (the pelvis's
# spines, the acromions, each knee's, ankle's and forefoot's lateral marker against its centre). The longest stretch with every joint present is kept.
# Usage: tools/learn/.venv/Scripts/python.exe -I tools/datasets/bath_bvh.py   (reads data/running/bath, writes data/bath/*.bvh)
import json, os, re, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # (its neighbours, run isolated as -I runs it)
from running_data import read_c3d, joints_from, carried, BATH, BATH_UPPER
from joint_bvh import write, basis, belt_speed, unsteady, unit, mid

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = os.path.join(HERE, 'data', 'running', 'bath'), os.path.join(HERE, 'data', 'bath')
EVERY_S = 0.02  # (written at 50 fps)

def marker(m, static, name):
    """A marker where tracked, else carried by its cluster from the static trial."""
    if name in BATH['cluster'] and np.isfinite(static.get(name, np.nan)).all():
        c = carried(static, m, [k for k in BATH['cluster'][name] if k != name], name)
        return c if name not in m else np.where(np.isfinite(m[name]).all(1, keepdims=True), m[name], c)
    return m[name]

def convert(name, static_path, run_path, speed):
    sm, _ = read_c3d(static_path); static = {k: np.nanmedian(v, 0) for k, v in sm.items()}
    m, fps = read_c3d(run_path); J0 = joints_from(m, static, fps, BATH, BATH_UPPER)
    trunk = unit(J0['neck'] - J0['hips']); j = {}
    j['Hips'] = J0['hips']; j['Spine'] = J0['hips'] + 0.4 * (J0['neck'] - J0['hips']); j['Neck'] = J0['neck']
    j['Head'] = J0['neck'] + 0.1 * trunk; j['Head_end'] = J0['neck'] + 0.25 * trunk
    for s, S in (('Left', 'L'), ('Right', 'R')):
        j[f'{s}Shoulder'] = J0['neck'] + 0.35 * (J0['shoulder' + S] - J0['neck']); j[f'{s}Arm'] = J0['shoulder' + S]
        j[f'{s}ForeArm'] = J0['elbow' + S]; j[f'{s}Hand'] = J0['wrist' + S]; j[f'{s}HandEnd'] = J0['wrist' + S] + 0.08 * unit(J0['wrist' + S] - J0['elbow' + S])
        j[f'{s}UpLeg'] = J0['hip' + S]; j[f'{s}Leg'] = J0['knee' + S]; j[f'{s}Foot'] = J0['ankle' + S]; j[f'{s}ToeBase'] = J0['toe' + S]
        along = J0['toe' + S] - J0['ankle' + S]; along = along - trunk * np.sum(along * trunk, -1, keepdims=True)  # (the toes lie along the floor)
        j[f'{s}ToeBase_end'] = J0['toe' + S] + 0.05 * unit(along)
    # (toward the body's left: across the pelvis, the shoulders and the head; each limb by its lateral marker, out on the
    # left side and in on the right)
    pelvis, thorax = m['LASIS'] - m['RASIS'], m['LSAJ'] - m['RSAJ']
    left = {'Hips': pelvis, 'Spine': thorax, 'Neck': thorax, 'Head': thorax}
    for s, S, sign in (('Left', 'L', 1), ('Right', 'R', -1)):
        knee = sign * (marker(m, static, f'{S}FLE') - J0['knee' + S]); ankle = sign * (marker(m, static, f'{S}FAL') - J0['ankle' + S])
        foot = sign * (marker(m, static, f'{S}5MTP') - J0['toe' + S])
        left.update({f'{s}Shoulder': thorax, f'{s}Arm': thorax, f'{s}ForeArm': thorax, f'{s}Hand': thorax, f'{s}UpLeg': knee, f'{s}Leg': knee, f'{s}Foot': ankle, f'{s}ToeBase': foot})
    ok = np.all([np.isfinite(v).all(1) for v in [*j.values(), *left.values()]], 0)
    idx = np.flatnonzero(ok)
    if len(idx) < fps * 10: return None
    runs = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1); keep = max(runs, key=len)
    j = {k: v[keep] for k, v in j.items()}; left = {k: unit(v[keep]) for k, v in left.items()}
    bad = unsteady(j)
    if bad: print(name, 'dropped: unsteady', ', '.join(bad)); return None
    B = basis(j); j = {k: v @ B.T for k, v in j.items()}; left = {k: v @ B.T for k, v in left.items()}
    write(os.path.join(OUT, name + '.bvh'), j, left, fps, speed, max(1, round(EVERY_S * fps)))
    return {'file': name + '.bvh', 'belt': round(speed, 2), 'drift': round(belt_speed(j, fps), 2), 'seconds': round(float(len(keep) / fps), 1)}

if __name__ == '__main__':
    with open(os.path.join(SRC, 'Participant_Info.csv'), encoding='utf-8-sig') as f:
        norm = {c[0]: float(c[2]) / 3.6 for c in (line.split(',') for line in f.read().splitlines()[1:])}
    index = []
    for f in sorted(os.listdir(SRC)):
        mt = re.match(r'(P\d+)_flatrun_(slow|fast)_1\.c3d$', f)
        if not mt or mt[1] not in norm: continue
        try: got = convert(f'{mt[1]}_run_{mt[2]}', os.path.join(SRC, mt[1] + '_Static_1.c3d'), os.path.join(SRC, f), norm[mt[1]] * (0.9 if mt[2] == 'slow' else 1.1))
        except Exception as e: print(f, 'dropped:', repr(e)); continue
        if got: index.append({**got, 'subject': mt[1], 'speed': mt[2]}); print(got, flush=True)
    with open(os.path.join(OUT, 'index.json'), 'w') as fh:
        json.dump({'source': 'Carter et al. 2024, University of Bath, https://doi.org/10.15125/BATH-01341 (CC BY 4.0)', 'runs': index}, fh, indent=1)
    print(len(index), 'runs')
