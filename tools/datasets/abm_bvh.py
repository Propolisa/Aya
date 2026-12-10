# AddBiomechanics (Werling et al., ECCV 2024, CC BY 4.0: https://addbiomechanics.org/download_data.html) to BVH, one
# file per trial, with HOLD's joint names so the corpus retarget reads it as it reads HOLD (retarget.js source 'abm').
# Each subject's .b3d holds OpenSim's Rajagopal model scaled to the subject and its trials' joint angles from the last
# processing pass (dynamics: physically consistent with the measured ground forces). Each body's world transform comes
# from the model; a BVH joint's rotation is its body's turn from the model's rest (all angles zero: standing, y up, x
# forward), local to its parent's, its offset the rest's joint centres apart. Joints the model lacks are fixed: the
# neck and head above the torso, the collars at the shoulders, the toe ends ahead of the toes, and whole arms where
# the model has none (the No_Arm sets: written to their own set, abmlegs, whose arms the retarget leaves unmeasured).
# Treadmill trials are left out (the body does not travel). Written at RATE Hz.
# Runs where nimblephysics installs (Linux; on Windows in WSL):
#   python -I tools/datasets/abm_bvh.py <out folder> <subject .b3d files...>
import math, sys
from pathlib import Path
import numpy as np

RATE = 50
# BVH joint: (name, the model's body driving it or None for a fixed joint, its point: a body's origin or a fixed offset
# from its parent in the rest frame, children)
def side(s, k, arms, shoulder):
    leg = (f'{s}UpLeg', f'femur_{k}', f'femur_{k}', [(f'{s}Leg', f'tibia_{k}', f'tibia_{k}', [(f'{s}Foot', f'calcn_{k}', f'talus_{k}', [
        (f'{s}ToeBase', f'toes_{k}', f'toes_{k}', [(f'{s}ToeBase_end', None, [0.05, 0, 0], [])])])])])
    hand = [(f'{s}HandEnd', None, [0, -0.08, 0], [])]; z = 1 if k == 'r' else -1
    # (the collar runs from the sternum's top, COLLAR m off the midline, to the shoulder: a joint of its own, never of length 0)
    collar = [0.003, shoulder - 0.0115, COLLAR * z]
    if arms: arm = (f'{s}Shoulder', None, collar, [(f'{s}Arm', f'humerus_{k}', f'humerus_{k}', [(f'{s}ForeArm', f'ulna_{k}', f'ulna_{k}', [(f'{s}Hand', f'hand_{k}', f'hand_{k}', hand)])])])
    else:  # (no arms in the model: fixed ones hanging at Rajagopal's shoulders, right +z, that the retarget leaves unmeasured)
        arm = (f'{s}Shoulder', None, collar, [(f'{s}Arm', None, [0, 0.012, (0.17 - COLLAR) * z], [(f'{s}ForeArm', None, [0, -0.29, 0], [(f'{s}Hand', None, [0, -0.26, 0], hand)])])])
    return leg, arm
# (the torso's origin is the lumbar joint, the spine's point; in Rajagopal's model the shoulders sit SHOULDER above it
# and the neck 0.0485 above them; other models give their own shoulder height and spine point; COLLAR: m, see side)
SHOULDER = 0.3715; COLLAR = 0.03
def tree(arms, shoulder=SHOULDER, spine='torso'):
    (rl, ra), (ll, la) = side('Right', 'r', arms, shoulder), side('Left', 'l', arms, shoulder)
    torso = ('Spine', 'torso', spine, [ra, la, ('Neck', None, [0, shoulder + 0.0485, 0], [('Head', None, [0, 0.1, 0], [('Head_end', None, [0, 0.12, 0], [])])])])
    return ('Hips', 'pelvis', 'pelvis', [torso, rl, ll])

def rot_zyx(m):  # a rotation matrix to BVH Z, Y, X degrees (R = Rz Ry Rx)
    return [math.degrees(math.atan2(m[1, 0], m[0, 0])), math.degrees(math.asin(max(-1, min(1, -m[2, 0])))), math.degrees(math.atan2(m[2, 1], m[2, 2]))]

def flatten(node, parent, out):
    out.append((node, parent)); me = len(out) - 1
    for k in node[3]: flatten(k, me, out)
    return out

def pose(joints, world):  # each BVH joint's world rotation and point, from world(body): that body's 4x4 world transform
    R, P = [], []
    for (name, body, point, _), parent in joints:
        R.append(world(body)[:3, :3] if body else R[parent])
        P.append(world(point)[:3, 3] if isinstance(point, str) else P[parent] + R[parent] @ np.array(point))
    return R, P

def bvh(joints, rest, poses, frame_time):  # the BVH text: offsets from the rest pose, a frame per pose
    rest_R, rest_P = rest
    def header(i, depth):
        (name, _, _, kids), parent = joints[i]; pad = '\t' * depth
        off = rest_P[i] - (rest_P[parent] if parent >= 0 else rest_P[i])
        out = f"{pad}{'ROOT' if depth == 0 else 'JOINT'} {name}\n{pad}{{\n{pad}\tOFFSET {off[0]:.6f} {off[1]:.6f} {off[2]:.6f}\n"
        out += f"{pad}\tCHANNELS {'6 Xposition Yposition Zposition' if depth == 0 else '3'} Zrotation Yrotation Xrotation\n"
        for k, (_, p) in enumerate(joints):
            if p == i: out += header(k, depth + 1)
        if not kids: out += f"{pad}\tEnd Site\n{pad}\t{{\n{pad}\t\tOFFSET 0 0 0\n{pad}\t}}\n"
        return out + f"{pad}}}\n"
    rows = []
    for R, P in poses:
        G = [r @ rr.T for r, rr in zip(R, rest_R)]  # (each joint's turn from the rest, in the world)
        row = list(P[0])
        for i, (_, parent) in enumerate(joints): row += rot_zyx(G[i] if parent < 0 else G[parent].T @ G[i])
        rows.append(' '.join(f'{v:.5f}' for v in row))
    return 'HIERARCHY\n' + header(0, 0) + f'MOTION\nFrames: {len(rows)}\nFrame Time: {frame_time:.7f}\n' + '\n'.join(rows) + '\n'

def convert(path, out):
    import nimblephysics as nimble
    s = nimble.biomechanics.SubjectOnDisk(str(path)); last = s.getNumProcessingPasses() - 1
    skel = s.readSkel(last); bodies = {skel.getBodyNode(i).getName(): skel.getBodyNode(i) for i in range(skel.getNumBodyNodes())}
    joints = flatten(tree('humerus_r' in bodies), -1, [])
    def at(q):
        skel.setPositions(q)
        return pose(joints, lambda b: bodies[b].getWorldTransform().matrix())
    rest = at(np.zeros(skel.getNumDofs())); n = 0
    for t in range(s.getNumTrials()):
        name = s.getTrialName(t)
        if 'treadmill' in name.lower(): continue
        dt = s.getTrialTimestep(t); every = max(1, round(1 / dt / RATE))
        poses = [at(np.asarray(f.processingPasses[-1].pos)) for f in s.readFrames(t, 0, s.getTrialLength(t), includeSensorData=False, stride=every)]
        if len(poses) < RATE: continue
        file = out / f'{path.parent.parent.name.split("_")[0]}_{path.stem}_{name}.bvh'
        file.write_text(bvh(joints, rest, poses, every * dt), encoding='utf-8'); n += 1
    return n

if __name__ == '__main__':
    OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
    for p in map(Path, sys.argv[2:]):
        print(p.name, convert(p, OUT), 'trials', flush=True)
