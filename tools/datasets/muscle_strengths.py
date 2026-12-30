"""How strong each muscle seen on a body is about the joints it works, N m at full effort, and which way a shoulder's pull, for public/models/muscle-strength.json: each muscle's greatest force times its lever about the joint,
in OpenSim models, summed over the heads that Aya draws as one.

    python -P tools/datasets/muscle_strengths.py <Rajagopal2016.osim> <stanford.osim> <out.json>   (needs `pip install opensim`)

Legs: Rajagopal 2016 full body model, MIT. Arms: Stanford-VA upper limb model, Holzbaur, Murray, Delp 2005, BSD 3-Clause (public/models/CREDITS.md)."""
import json, sys
import numpy as np, opensim as o

o.Logger.setLevelString('Off')
def opened(path): m = o.Model(path); return m, m.initSystem()
def stood(m, s, turns): [m.getCoordinateSet().get(k).setValue(s, float(np.radians(v)), False) for k, v in turns.items()]; m.assemble(s); m.realizePosition(s)
# (a group's moment about a coordinate, over 0 where it grows it, at the turns people are strongest near)
def moment(m, s, coordinate, names, turns): stood(m, s, turns); c = m.getCoordinateSet().get(coordinate); return sum(x.getMaxIsometricForce() * x.computeMomentArm(s, c) for x in (m.getMuscles().get(n) for n in names))
def hinge(m, s, coordinate, turns, bends, straightens, sign=1, stronger={}): return {side: {k: round(way * sign * moment(m, s, coordinate, v, turns) * stronger.get(k, 1)) for k, v in of.items()} for side, way, of in (('bends', 1, bends), ('straightens', -1, straightens))}

leg, ls = opened(sys.argv[1]); R = lambda *n: [f'{x}_r' for x in n]
HIP_BENDERS, SEAT, HAMS = R('psoas', 'iliacus', 'tfl', 'sart'), R('glmax1', 'glmax2', 'glmax3'), R('semimem', 'semiten', 'bflh')
out = {
    'Hip': hinge(leg, ls, 'hip_flexion_r', dict(hip_flexion_r=45, knee_angle_r=45), {'Quadriceps': R('recfem'), 'Hip Benders': HIP_BENDERS}, {'Glute': SEAT, 'Hamstrings': HAMS, 'Adductors': R('addmagIsch', 'addmagDist', 'addmagMid', 'addmagProx')}),
    'Knee': hinge(leg, ls, 'knee_angle_r', dict(hip_flexion_r=45, knee_angle_r=60), {'Hamstrings': R('semimem', 'semiten', 'bflh', 'bfsh'), 'Calf': R('gasmed', 'gaslat')}, {'Quadriceps': R('recfem', 'vasmed', 'vaslat', 'vasint')}),
    'Ankle': hinge(leg, ls, 'ankle_angle_r', dict(hip_flexion_r=0, knee_angle_r=10, ankle_angle_r=0), {'Shin': R('tibant', 'edl', 'ehl')}, {'Calf': R('gasmed', 'gaslat'), 'Calf Lower': R('soleus'), 'Deep Calf': R('tibpost', 'fdl', 'fhl', 'perlong', 'perbrev')}),
}
sideways = -moment(leg, ls, 'hip_adduction_r', R('glmed1', 'glmed2', 'glmed3', 'glmin1', 'glmin2', 'glmin3'), dict(hip_flexion_r=0, hip_adduction_r=0, knee_angle_r=0))

arm, s = opened(sys.argv[2]); ELBOW = dict(shoulder_elv=0, elbow_flexion=80)
# (its straighteners bear 43 N m at most where men measured bear 77: Pinter et al. 2010, J Electromyogr Kinesiol 20:923)
out['Elbow'] = hinge(arm, s, 'elbow_flexion', ELBOW, {'Biceps': ['BIClong', 'BICshort'], 'Brachialis': ['BRA'], 'Brachioradialis': ['BRD'], 'Forearm Extensors': ['ECRL']}, {'Triceps': ['TRIlong', 'TRIlat', 'TRImed']}, stronger={'Triceps': 1.8})
out['Wrist'] = hinge(arm, s, 'flexion', ELBOW, {'Forearm Flexors': ['FCR', 'FCU', 'PL', 'FDSL', 'FDSR', 'FDSM', 'FDSI', 'FDPL', 'FDPR', 'FDPM', 'FDPI']}, {'Forearm Extensors': ['ECRL', 'ECRB', 'ECU', 'EDCL', 'EDCR', 'EDCM', 'EDCI', 'EDM', 'EIP']})

# (a shoulder's: the greatest it gives the arm across it, the middle of arms held about the body. Which way each pulls is not taken from here: the model's front deltoid runs straight past the round of the shoulder and pulls in)
GROUPS = {'Deltoid Front': ['DELT1'], 'Deltoid Middle': ['DELT2', 'SUPSP'], 'Deltoid Back': ['DELT3'], 'Pectoral': ['PECM1', 'PECM2', 'PECM3'], 'Latissimus': ['LAT1', 'LAT2', 'LAT3'], 'Blade Edge': ['TMIN', 'TMAJ']}
at = lambda body: np.array(arm.getBodySet().get(body).getPositionInGround(s).to_numpy())
def push(names):
    c, e = at('humerus'), at('ulna'); way = (e - c) / np.linalg.norm(e - c); total = np.zeros(3)
    for n in names:
        m = arm.getMuscles().get(n); path = m.getGeometryPath().getCurrentPath(s); P = [(path.get(i).getParentFrame().findBaseFrame().getName(), np.array(path.get(i).getLocationInGround(s).to_numpy())) for i in range(path.getSize())]
        i = next(i for i, (b, _) in enumerate(P) if b == 'humerus'); u = P[i - 1][1] - P[i][1]; total += np.cross(P[i][1] - c, u / np.linalg.norm(u)) * m.getMaxIsometricForce()
    return np.linalg.norm(np.cross(total, way))
found = {k: [] for k in GROUPS}
for plane in (0, 30, 60, 90):
    for lift in (20, 45, 70, 95):
        stood(arm, s, dict(elv_angle=plane, shoulder_elv=lift, elbow_flexion=20)); [found[k].append(push(n)) for k, n in GROUPS.items()]
shoulder = {k: round(float(np.median(v))) for k, v in found.items()}
made = {'from': {'legs': 'Greatest force times lever, Rajagopal 2016 full body model, Copyright (c) 2015 Stanford University, MIT', 'arms': 'The same, Stanford-VA upper limb model: Holzbaur, Murray, Delp 2005 (Ann Biomed Eng 33:829), Copyright (c) 2005 Stanford University and VA Palo Alto Health Care System, BSD 3-Clause; the triceps 1.8 times as strong, by Pinter et al. 2010', 'chosen': "Chest, by hand: neither model has a trunk's muscles"}, 'hinges': {**out, 'Chest': {'bends': {'Abdomen': 150}, 'straightens': {'Lower Back': 250}}}, 'sideways': round(sideways), 'shoulder': shoulder}
json.dump(made, open(sys.argv[3], 'w'), separators=(',', ':')); print(json.dumps(made, indent=1)[:1800])
