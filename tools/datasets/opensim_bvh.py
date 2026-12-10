# OpenSim motion to BVH in abm_bvh.py's form (HOLD's joint names, its tree and writer; retarget.js source 'abm'), for
# two running sets (credits in src/corpus/licences.js):
#   tennis: markerless tennis drills and sprints (OpenCap-style HRNet keypoints fitted by OpenSim). Each trial's
#     BodyKinematics_pos_global.sto holds every body's centre of mass and body-fixed X-Y-Z orientation in the ground;
#     a body's origin (its joint) is com - R @ mass_center, with mass_center from the scaled model.
#   nitschke: marker capture of straight, curved and v-cut running, one stride each (right to right foot strike); the
#     marker tracking simulation's coordinates are posed through the scaled model's joints (parsed here, exact: the
#     posed markers match the set's own *_markers.trc).
# Rest: all coordinates zero, y up, x forward, as abm_bvh.py. The tennis model's arms hang from a scapulothoracic
# joint this parser does not pose, so its arm bodies rest turned as the torso, at their median place in the trial.
# Written at RATE Hz. Reads untrusted downloads: run with -I (numpy only):
#   python -I tools/datasets/opensim_bvh.py tennis <out folder> <extracted tennis data folder>
#   python -I tools/datasets/opensim_bvh.py nitschke <out folder> <extracted nitschke folder>
import math, sys, xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).parent))
from abm_bvh import RATE, SHOULDER, tree, flatten, pose, bvh

def vec(text): return np.array([float(v) for v in text.split()])

def turn(axis, angle):  # rotation matrix about a unit axis
    x, y, z = axis; c, s = math.cos(angle), math.sin(angle); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])

def xyz(e):  # OpenSim's body-fixed X-Y-Z Euler angles to a matrix
    return turn((1, 0, 0), e[0]) @ turn((0, 1, 0), e[1]) @ turn((0, 0, 1), e[2])

def transform(R, p):
    X = np.eye(4); X[:3, :3] = R; X[:3, 3] = p; return X

def simm_spline(x, y):  # OpenSim's SimmSpline (Forsythe, Malcolm and Moler's cubic, ends fitted to 4 points)
    n = len(x); b, c, d = np.zeros(n), np.zeros(n), np.zeros(n)
    if n < 3: return lambda v: y[0] + (y[-1] - y[0]) / (x[-1] - x[0]) * (v - x[0])
    d[0] = x[1] - x[0]; c[1] = (y[1] - y[0]) / d[0]
    for i in range(1, n - 1):
        d[i] = x[i + 1] - x[i]; b[i] = 2 * (d[i - 1] + d[i]); c[i + 1] = (y[i + 1] - y[i]) / d[i]; c[i] = c[i + 1] - c[i]
    b[0], b[-1], c[0], c[-1] = -d[0], -d[n - 2], 0, 0
    if n > 3:
        c[0] = (c[2] / (x[3] - x[1]) - c[1] / (x[2] - x[0])) * d[0] * d[0] / (x[3] - x[0])
        c[-1] = -(c[n - 2] / (x[-1] - x[n - 3]) - c[n - 3] / (x[n - 2] - x[n - 4])) * d[n - 2] * d[n - 2] / (x[-1] - x[n - 4])
    for i in range(1, n):
        t = d[i - 1] / b[i - 1]; b[i] -= t * d[i - 1]; c[i] -= t * c[i - 1]
    c[-1] /= b[-1]
    for i in range(n - 2, -1, -1): c[i] = (c[i] - d[i] * c[i + 1]) / b[i]
    b[-1] = (y[-1] - y[n - 2]) / d[n - 2] + d[n - 2] * (c[n - 2] + 2 * c[-1])
    for i in range(n - 1):
        b[i] = (y[i + 1] - y[i]) / d[i] - d[i] * (c[i + 1] + 2 * c[i]); d[i] = (c[i + 1] - c[i]) / d[i]; c[i] *= 3
    c[-1] *= 3; d[-1] = d[n - 2]
    def f(v):
        i = int(np.clip(np.searchsorted(x, v) - 1, 0, n - 1)); h = v - x[i]
        return y[i] + h * (b[i] + h * (c[i] + h * d[i]))
    return f

def function(e):  # an OpenSim Function element to a callable of one coordinate
    kind = e.tag
    if kind == 'LinearFunction': k = vec(e.findtext('coefficients')); return lambda v: k[0] * v + k[1]
    if kind == 'Constant': k = float(e.findtext('value')); return lambda v: k
    if kind == 'SimmSpline': return simm_spline(vec(e.findtext('x')), vec(e.findtext('y')))
    if kind == 'MultiplierFunction':
        inner, k = function(e.find('function')[0]), float(e.findtext('scale')); return lambda v: k * inner(v)
    raise ValueError(f'unsupported OpenSim function {kind}')

class Model:  # a scaled .osim: its bodies' mass centres and its joints, posed by coordinates (radians, metres)
    def __init__(self, path):
        root = ET.parse(path).getroot()
        self.mass_center = {b.get('name'): vec(b.findtext('mass_center')) for b in root.iter('Body')}
        self.markers = {m.get('name'): (m.findtext('socket_parent_frame').split('/')[-1], vec(m.findtext('location'))) for m in root.iter('Marker')}
        self.joints, self.rotational = [], set()
        for j in root.find('.//JointSet/objects'):
            frames = {f.get('name'): (f.findtext('socket_parent').split('/')[-1], transform(xyz(vec(f.findtext('orientation'))), vec(f.findtext('translation')))) for f in j.iter('PhysicalOffsetFrame')}
            ends = [frames.get(j.findtext(s), (j.findtext(s).split('/')[-1], np.eye(4))) for s in ('socket_parent_frame', 'socket_child_frame')]
            coords = [c.get('name') for c in j.iter('Coordinate')]
            if j.tag == 'CustomJoint':
                axes = [(a.get('name')[0], vec(a.findtext('axis')), (a.findtext('coordinates') or '').split(), function(a[-1])) for a in j.find('SpatialTransform')]
            elif j.tag == 'PinJoint': axes = [('r', np.array([0, 0, 1.]), coords, lambda v: v)]
            elif j.tag == 'UniversalJoint': axes = [('r', np.array([1., 0, 0]), coords[:1], lambda v: v), ('r', np.array([0, 1., 0]), coords[1:], lambda v: v)]
            elif j.tag == 'WeldJoint': axes = []
            else: axes = None  # (a joint this parser does not pose: its child and what hangs from it are left out)
            for kind, _, cs, _ in axes or []:
                if kind == 'r': self.rotational.update(cs)
            self.joints.append((ends[0], ends[1], axes))

    def world(self, q):  # each body's world transform for coordinates q (a dict; missing ones are zero)
        out = {'ground': np.eye(4)}; todo = list(self.joints)
        while todo:
            left = []
            for (parent, Xp), (child, Xc), axes in todo:
                if parent not in out: left.append(((parent, Xp), (child, Xc), axes)); continue
                if axes is None: continue
                R, p = np.eye(3), np.zeros(3)
                for kind, axis, cs, f in axes:
                    v = f(q.get(cs[0], 0.0)) if cs else f(0.0); axis = axis / np.linalg.norm(axis)
                    if kind == 'r': R = R @ turn(axis, v)
                    else: p = p + v * axis
                out[child] = out[parent] @ Xp @ transform(R, p) @ np.linalg.inv(Xc)
            if len(left) == len(todo): break
            todo = left
        return out

def table(path):  # an OpenSim .sto or .mot: its column names, its rows, and whether its angles are in degrees
    lines = Path(path).read_text(encoding='utf-8').splitlines(); end = next(i for i, l in enumerate(lines) if l.strip() == 'endheader')
    head = [l for l in lines[end + 1:] if l.strip()]
    return head[0].split(), np.array([[float(v) for v in l.split()] for l in head[1:]]), any(l.strip() == 'inDegrees=yes' for l in lines[:end])

SETTLE = 0.3  # s dropped next to a cut span: the tennis set's 6 Hz filter rings after a jump in its input
def driven(joints):  # every body the tree reads
    return {b for (_, body, point, _), _ in joints for b in (body, point) if isinstance(b, str)}

def ancestor(joints, i):  # the body driving joint i's nearest ancestor that has one
    i = joints[i][1]
    while not joints[i][0][1]: i = joints[i][1]
    return joints[i][0][1]

def build(model, frames):  # the BVH joints, rest and poses for a Model and each body's world transforms over time (n x 4 x 4)
    W = model.world({}); kin = flatten(tree(True), -1, [])
    for i, ((_, body, _, _), _) in enumerate(kin):  # (a body the parser cannot pose rests turned as its parent, at its median place in it)
        if body and body not in W:
            up = frames[ancestor(kin, i)]
            W[body] = W[ancestor(kin, i)] @ transform(np.eye(3), np.median(np.einsum('nji,nj->ni', up[:, :3, :3], frames[body][:, :3, 3] - up[:, :3, 3]), 0))
    spine = 'spine' if 'spine' in W else 'torso'  # (the lumbar joint: the tennis model's torso sits on a spine body)
    shoulder = np.mean([W[f'humerus_{k}'][1, 3] - W[spine][1, 3] for k in 'rl'])
    joints = flatten(tree(True, shoulder, spine), -1, [])
    return joints, pose(joints, W.__getitem__), [pose(joints, lambda b: frames[b][i]) for i in range(len(frames['pelvis']))]

def sane(frames, dt):  # the longest span with the body upright above the ground and not flying, less SETTLE at its cuts
    pelvis, torso = frames['pelvis'][:, :3, 3], frames['torso'][:, :3, 3]
    speed = np.r_[0, np.linalg.norm(np.diff(pelvis[:, [0, 2]], axis=0), axis=1) / dt]
    ok = (pelvis[:, 1] > 0.5) & (torso[:, 1] - pelvis[:, 1] > 0.25) & (speed < 11)
    edges = np.flatnonzero(np.diff(np.r_[0, ok.astype(int), 0])); k = np.argmax(edges[1::2] - edges[::2])
    a, b = edges[2 * k], edges[2 * k + 1]; settle = round(SETTLE / dt)
    return slice(a + settle if a > 0 else a, b - settle if b < len(ok) else b)

# each set's takes: (name, Model, each body's world transforms over time at RATE Hz, frame time)
def tennis(root):
    for osim in sorted(root.glob('P*/P*_fullbody_model_scaled.osim')):
        m = Model(osim); bodies = driven(flatten(tree(True, SHOULDER, 'spine'), -1, []))
        for sto in sorted(osim.parent.glob('kinematics/*_pos_global.sto')):
            names, rows, deg = table(sto); col = {c: i for i, c in enumerate(names)}; dt = np.median(np.diff(rows[:, 0]))
            frames = {}
            for b in bodies:
                angles = rows[:, [col[f'{b}_O{a}'] for a in 'xyz']]
                R = np.array([xyz(e) for e in (np.radians(angles) if deg else angles)])
                X = np.tile(np.eye(4), (len(rows), 1, 1)); X[:, :3, :3] = R
                X[:, :3, 3] = rows[:, [col[f'{b}_{a}'] for a in 'XYZ']] - R @ m.mass_center[b]; frames[b] = X
            keep, every = sane(frames, dt), round(1 / dt / RATE)
            yield f"{osim.parent.name}_{sto.name.split('-', 1)[1].split('_6Hz')[0]}", m, {b: X[keep][::every] for b, X in frames.items()}, every * dt

def nitschke(root):
    for osim in sorted(root.glob('Participant_*/*.osim')):
        m = Model(osim)
        for mot in sorted(osim.parent.glob('*/*_marker_tracking_coordinates.mot')):
            names, rows, deg = table(mot); t = rows[:, 0]; ts = np.arange(t[0], t[-1] + 1e-9, 1 / RATE)
            q = {c: np.interp(ts, t, np.radians(rows[:, k]) if deg and c in m.rotational else rows[:, k]) for k, c in enumerate(names) if k}
            worlds = [m.world({c: v[i] for c, v in q.items()}) for i in range(len(ts))]
            name = f"P{osim.stem.split('_')[1]}_{mot.parent.name.replace('slowrunning', '')}_{mot.name.split('_')[0]}"
            yield name, m, {b: np.array([w[b] for w in worlds]) for b in worlds[0]}, 1 / RATE

if __name__ == '__main__':
    kind, out, root = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]); out.mkdir(parents=True, exist_ok=True)
    for name, model, frames, dt in {'tennis': tennis, 'nitschke': nitschke}[kind](root):
        joints, rest, poses = build(model, frames)
        (out / f'{name}.bvh').write_text(bvh(joints, rest, poses, dt), encoding='utf-8'); print(name, len(poses), 'frames', flush=True)
