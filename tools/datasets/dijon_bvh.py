# The Dijon running set (Riglet et al. 2024, Sci Data 11:556; figshare collection 7056797, CC0): 30 young adults running
# on a treadmill at a comfortable and a fast speed, Conventional Gait Model 2.5 full-body outputs at 100 Hz, as BVH for the
# corpus (joint_bvh.py), 50 fps. Joints from the model's joint centres; each bone's twist from its model segment's
# axis nearest the pelvis's left (chosen once per segment: the model's axis letters differ between segments). Only the
# processed stretch (every point present) is kept.
# Usage: tools/learn/.venv/Scripts/python.exe -I tools/datasets/dijon_bvh.py   (reads data/running/dijon, writes data/dijon/*.bvh)
import glob, json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # (its neighbours, run isolated as -I runs it)
import c3d
from joint_bvh import write, belt_speed, unsteady, unit, mid, BONES

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = os.path.join(HERE, 'data', 'running', 'dijon'), os.path.join(HERE, 'data', 'dijon')
FPS_IN, EVERY = 100, 2  # (written at 50 fps)
TO_BVH = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # (lab: Z up, the runner facing -Y; BVH: Y up, facing +Z)
# (each bone's model segment, whose axes give its twist)
SEGMENT = {'Hips': 'PELVIS', 'Spine': 'THORAX', 'Neck': 'THORAX', 'Head': 'HEAD'}
for s, S in (('Left', 'L'), ('Right', 'R')):
    SEGMENT.update({f'{s}Shoulder': 'THORAX', f'{s}Arm': f'{S}UPPERARM', f'{s}ForeArm': f'{S}FOREARM', f'{s}Hand': f'{S}HAND',
                    f'{s}UpLeg': f'{S}FEMUR', f'{s}Leg': f'{S}TIBIA', f'{s}Foot': f'{S}FOOT', f'{s}ToeBase': f'{S}FOOT'})

def read(path):
    r = c3d.Reader(open(path, 'rb')); labels = [l.strip() for l in r.point_labels]
    pts = np.array([p[:, :3] for _, p, _ in r.read_frames()]) / 1000.0
    return {n: pts[:, i] @ TO_BVH.T for i, n in enumerate(labels)}

def joints(m):
    j = {}
    j['Hips'] = mid(m['LHJC'], m['RHJC']); neck = mid(m['C7'], m['CLAV'])
    j['Spine'] = j['Hips'] + 0.4 * (neck - j['Hips']); j['Neck'] = neck
    j['Head'] = mid(m['LMAS'], m['RMAS']); j['Head_end'] = mid(m['LFHD'], m['RFHD'], m['LBHD'], m['RBHD'])
    for s, S in (('Left', 'L'), ('Right', 'R')):
        j[f'{s}Shoulder'] = neck + 0.35 * (m[f'{S}SJC'] - neck); j[f'{s}Arm'] = m[f'{S}SJC']; j[f'{s}ForeArm'] = m[f'{S}EJC']
        j[f'{s}Hand'] = mid(m[f'{S}WRA'], m[f'{S}WRB']); j[f'{s}HandEnd'] = m[f'{S}FIN']
        j[f'{s}UpLeg'] = m[f'{S}HJC']; j[f'{s}Leg'] = m[f'{S}KJC']; j[f'{s}Foot'] = m[f'{S}AJC']
        j[f'{s}ToeBase'] = mid(m[f'{S}FMH'], m[f'{S}VMH']); j[f'{s}ToeBase_end'] = m[f'{S}TOE']
    return j

def left_axis(m, seg, ref):
    """The segment's axis (of A, L, P from its origin, either sign) nearest the pelvis's left over the trial, per frame."""
    axes = {k: unit(m[seg + k] - m[seg + 'O']) for k in 'ALP'}
    best = max(((k, sgn) for k in 'ALP' for sgn in (1, -1)), key=lambda ks: np.mean(np.sum(axes[ks[0]] * ks[1] * ref, -1)))
    return axes[best[0]] * best[1]

def convert(c3d_path, name):
    m = read(c3d_path); j = joints(m)
    need = np.all([np.all(np.abs(v) > 0, -1) for v in j.values()], 0) & np.all([np.all(np.abs(m[s + k]) > 0, -1) for s in set(SEGMENT.values()) for k in 'OALP'], 0)
    idx = np.flatnonzero(need)
    if len(idx) < FPS_IN * 10: return None
    keep = np.arange(idx[0], idx[0] + np.argmax(np.r_[np.diff(idx) > 1, True]) + 1)  # (the first unbroken stretch)
    m = {k: v[keep] for k, v in m.items()}; j = {k: v[keep] for k, v in j.items()}
    bad = unsteady(j)
    if bad: print(name, 'dropped: unsteady', ', '.join(bad)); return None
    ref = unit(m['LHJC'] - m['RHJC']); belt = belt_speed(j, FPS_IN)
    write(os.path.join(OUT, name + '.bvh'), j, {b: left_axis(m, SEGMENT[b], ref) for b, *_ in BONES}, FPS_IN, belt, EVERY)
    return {'file': name + '.bvh', 'belt': round(belt, 2), 'seconds': round(len(keep) / FPS_IN, 1)}

if __name__ == '__main__':
    index = []
    for path in sorted(glob.glob(os.path.join(SRC, 'Data_Run_Walk', '*', 'Session1', 'Treadmill_Run', '*', 'Post_Process', '*.c3d'))):
        subject = path.split(os.sep)[-6]; speed = 'comfortable' if 'Comfortable' in path else 'fast'
        got = convert(path, f'{subject}_run_{speed}')
        if got: index.append({**got, 'subject': subject, 'speed': speed}); print(got)
    with open(os.path.join(OUT, 'index.json'), 'w') as fh:
        json.dump({'source': 'Riglet et al. 2024, Sci Data 11:556; figshare 10.6084/m9.figshare.c.7056797 (CC0)', 'runs': index}, fh, indent=1)
    print(len(index), 'runs')
