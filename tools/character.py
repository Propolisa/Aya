"""A Blender character for the rig (Blender Studio's Snow and Rain): its CloudRig deform skeleton reduced to the 23 Mixamo-named joints the rig
poses, at the character's own joint positions, its skin weights merged onto them (both upper-arm segments onto the arm,
the fingers onto the hand, the face and hair onto the head), its meshes at rest, exported as a GLB.
Usage: blender -b <file.blend> --python tools/character.py -- <rig object> <out.glb>"""
import re, sys
import bpy
from mathutils import Vector

rig_name, out = sys.argv[sys.argv.index('--') + 1:][:2]
rig = bpy.data.objects[rig_name]
W = rig.matrix_world
bone = lambda n: rig.data.bones[n]
head = lambda n: W @ bone(n).head_local
tail = lambda n: W @ bone(n).tail_local

# Each rig's names for the joints' bones (Blender Studio's Snow and Rain): the spine's three, neck, head, and per side the
# shoulder, arm, forearm, hand, thigh, shin, foot and toes (the first of a segmented bone)
NAMES = [
    {'spine': ['DEF-Spine', 'DEF-RibCage', 'DEF-Chest'], 'neck': 'DEF-Neck', 'head': 'DEF-Head', 'shoulder': 'DEF-Shoulder.{s}', 'arm': 'DEF-UpperArm_1.{s}',
     'forearm': 'DEF-Forearm_1.{s}', 'hand': 'DEF-Wrist.{s}', 'thigh': 'DEF-Thigh_1.{s}', 'shin': 'DEF-Knee_1.{s}', 'foot': 'DEF-Foot.{s}', 'toes': 'DEF-Toes.{s}'},
    {'spine': ['DEF-Spine1', 'DEF-Spine2', 'DEF-Spine3'], 'neck': 'DEF-Neck', 'head': 'DEF-Head', 'shoulder': 'DEF-Clavicle.{s}', 'arm': 'DEF-Upperarm1.{s}',
     'forearm': 'DEF-Forearm1.{s}', 'hand': 'DEF-Hand.{s}', 'thigh': 'DEF-Thigh1.{s}', 'shin': 'DEF-Shin1.{s}', 'foot': 'DEF-Foot.{s}', 'toes': 'DEF-Toe.{s}'},
]
N = next(n for n in NAMES if all(rig.data.bones.get(b) for b in n['spine']))

# the joints: name, parent, head, tail
def chain():
    sp, side = N['spine'], lambda key, s: N[key].format(s=s)
    # the hips joint above the thighs (by 7% of their height, as Mixamo's): the rig poses the pelvis along the segment from
    # it to the thighs' middle, which at the same point had no direction and flipped from frame to frame; the spine starts
    # above it (Rain's first spine bone starts below her hip joints)
    thighs = (head(side('thigh', 'L')) + head(side('thigh', 'R'))) / 2
    thighs.x = 0
    hips = thighs + Vector((0, 0, 0.07 * thighs.z))
    spine = head(sp[0]) if head(sp[0]).z > hips.z + 0.02 else hips.lerp(head(sp[1]), 0.4)
    j = [('Hips', None, hips, spine), ('Spine', 'Hips', spine, head(sp[1])), ('Spine1', 'Spine', head(sp[1]), head(sp[2])),
         ('Spine2', 'Spine1', head(sp[2]), head(N['neck'])), ('Neck', 'Spine2', head(N['neck']), head(N['head'])),
         ('Head', 'Neck', head(N['head']), tail(N['head'])), ('HeadTop_End', 'Head', tail(N['head']), tail(N['head']) + Vector((0, 0, 0.05)))]
    for name, s in (('Left', 'L'), ('Right', 'R')):
        b = lambda key: side(key, s)
        j += [(f'{name}Shoulder', 'Spine2', head(b('shoulder')), head(b('arm'))), (f'{name}Arm', f'{name}Shoulder', head(b('arm')), head(b('forearm'))),
              (f'{name}ForeArm', f'{name}Arm', head(b('forearm')), head(b('hand'))), (f'{name}Hand', f'{name}ForeArm', head(b('hand')), tail(b('hand'))),
              (f'{name}UpLeg', 'Hips', head(b('thigh')), head(b('shin'))), (f'{name}Leg', f'{name}UpLeg', head(b('shin')), head(b('foot'))),
              (f'{name}Foot', f'{name}Leg', head(b('foot')), head(b('toes'))), (f'{name}ToeBase', f'{name}Foot', head(b('toes')), tail(b('toes')))]
    return j

# a deform group's joint: by the part of the body its name names (correctives, COR-, with their part); anything else
# (face, hair, eyes) rides the head
RULES = [(r'^DEF-(Hips|Hip_Center|Pelvis)', 'Hips'), (r'^DEF-Spine1?$', 'Spine'), (r'^DEF-(RibCage|Spine2)$', 'Spine1'), (r'^DEF-(Chest|Spine3|Scarf)', 'Spine2'),
         (r'^DEF-Neck', 'Neck'), (r'^DEF-(COR-)?(Shoulder|Clavicle)', '{side}Shoulder'), (r'^DEF-(COR-)?Upper_?[Aa]rm', '{side}Arm'), (r'^DEF-(COR-)?Forearm', '{side}ForeArm'),
         (r'^DEF-(COR-)?(HLP-)?(Wrist|Hand|Finger|Thumb|Index|Middle|Ring|Pinky)', '{side}Hand'), (r'^DEF-(COR-)?Thigh', '{side}UpLeg'),
         (r'^DEF-(COR-)?(Knee|Shin)', '{side}Leg'), (r'^DEF-Foot', '{side}Foot'), (r'^DEF-Toe', '{side}ToeBase')]
def joint_of(group):
    side = 'Left' if group.endswith('.L') else 'Right'
    for pattern, joint in RULES:
        if re.search(pattern, group): return joint.format(side=side)
    return 'Head'

joints = chain()
# (helpers and deformers, and alternatives the file keeps hidden, left out)
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == rig and not re.search(r'helper|deformer', o.name) and not o.hide_render and o.visible_get()]

# A ponytail (or braid) modelled straight out, as the rig holds it until an animator poses it, hung down: each of its vertices
# swung down about the root of its bones, the more the farther along it lies, to about 80 degrees past a hand's width
import math
HANGING = re.compile(r'Ponytail|Braid|Pigtail', re.I)
def hang(o):
    groups = {g.index for g in o.vertex_groups if HANGING.search(g.name)}
    bones = [b for b in rig.data.bones if HANGING.search(b.name) and b.use_deform]
    if not groups or not bones: return
    root = min((W @ b.head_local for b in bones), key=lambda p: (p - head(N['head'])).length)
    out = (max((W @ b.tail_local for b in bones), key=lambda p: (p - root).length) - root); out.z = 0; out.normalize()
    side = out.cross(Vector((0, 0, 1))).normalized()
    from mathutils import Matrix
    for v in o.data.vertices:
        if sum(g.weight for g in v.groups if g.group in groups) <= 0.5: continue
        p = o.matrix_world @ v.co - root
        along = max(0.0, p.dot(out)); angle = math.radians(80) * min(1.0, along / 0.12)
        v.co = o.matrix_world.inverted() @ (root + Matrix.Rotation(-angle, 3, side) @ p)
# the meshes at rest, every modifier but the skin applied (subdivision dropped: the rig wants a light mesh)
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
for o in meshes:
    bpy.context.view_layer.objects.active = o
    if o.data.shape_keys: # the neutral shape (the face rig drives its keys; mixed as the file left them, a face folded away)
        with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.shape_key_remove(all=True, apply_mix=False)
    for m in list(o.modifiers):
        if m.type == 'ARMATURE': o.modifiers.remove(m); continue
        if m.type in ('SUBSURF', 'MULTIRES') or not m.show_viewport: o.modifiers.remove(m); continue
        try:
            with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=m.name)
        except RuntimeError: o.modifiers.remove(m)

for o in meshes: hang(o)

# the new skeleton
arm = bpy.data.objects.new('Armature', bpy.data.armatures.new('Armature'))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, parent, h, t in joints:
    b = arm.data.edit_bones.new(name); b.head, b.tail = h, t
    if parent: b.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# the skin, merged onto the joints
for o in meshes:
    weights = {}
    for v in o.data.vertices:
        for g in v.groups:
            name = o.vertex_groups[g.group].name
            if g.weight > 0 and rig.data.bones.get(name) and rig.data.bones[name].use_deform:
                key = (v.index, joint_of(name)); weights[key] = weights.get(key, 0) + g.weight
    o.vertex_groups.clear()
    groups = {name: o.vertex_groups.new(name=name) for name, *_ in joints}
    totals = {}
    for (i, j), w in weights.items(): totals[i] = totals.get(i, 0) + w
    for (i, j), w in weights.items(): groups[j].add([i], w / totals[i], 'REPLACE')
    unweighted = [v.index for v in o.data.vertices if v.index not in totals]
    if unweighted: groups['Head'].add(unweighted, 1, 'REPLACE')
    world = o.matrix_world.copy(); o.parent = arm; o.matrix_world = world
    o.modifiers.new('Armature', 'ARMATURE').object = arm

# textures tiled over UV tiles (UDIM) whose faces lie in tiles the image lacks, as single images: the exporter splits a tiled
# texture into a material per tile and drops the faces of tiles it has no image for (most of Snow's face); Rain's keep theirs
def tiles_used(image):
    used = set()
    for o in meshes:
        uv = o.data.uv_layers.active
        if not uv: continue
        slots = {k for k, slot in enumerate(o.material_slots) if slot.material and slot.material.node_tree and any(getattr(n, 'image', None) == image for n in slot.material.node_tree.nodes)}
        for poly in o.data.polygons:
            if poly.material_index in slots:
                u, v = uv.data[poly.loop_start].uv; used.add(1001 + int(u // 1) + 10 * int(v // 1))
    return used
for image in bpy.data.images:
    if image.source == 'TILED' and not tiles_used(image) <= {t.number for t in image.tiles}: image.source = 'FILE'

# textures at most 1024 px, for a phone
for image in bpy.data.images:
    if image.size[0] > 1024 or image.size[1] > 1024:
        f = 1024 / max(image.size); image.scale(max(1, round(image.size[0] * f)), max(1, round(image.size[1] * f)))

bpy.ops.object.select_all(action='DESELECT')
for o in [arm, *meshes]: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_animations=False, export_apply=False, export_yup=True, export_def_bones=False, export_image_format='AUTO', export_jpeg_quality=85)
print('EXPORTED', out, len(meshes), 'meshes', sum(len(o.data.vertices) for o in meshes), 'vertices')
