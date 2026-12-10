# Usage: blender -b --factory-startup --python tools/fbx2glb.py -- <in.fbx> <out.glb> [max texture px, 1024]
# A Mixamo character FBX as a GLB for public/models: its mesh, skin and Mixamo bone names as they are, no animation,
# in glTF's Y-up metres as X Bot is; only the base colour, normal and emission maps are kept, scaled down to the given
# size.
import bpy, sys

src, out, *rest = sys.argv[sys.argv.index('--') + 1:]
MAX = int(rest[0]) if rest else 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)

# the rest pose only: Mixamo's T-pose, which the page's retarget starts from
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
for arm in (o for o in bpy.data.objects if o.type == 'ARMATURE'):
    arm.animation_data_clear()
    for bone in arm.pose.bones:
        bone.matrix_basis.identity()
    # (the FBX's Z-up turn goes into the bones, as in X Bot, keeping its 0.01 scale)
    bpy.context.view_layer.objects.active = arm
    for o in bpy.data.objects:
        o.select_set(o == arm)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)


def linked_image(node, socket):
    links = node.inputs[socket].links
    while links:
        upstream = links[0].from_node
        if upstream.type == 'TEX_IMAGE':
            return upstream
        links = next((s.links for s in upstream.inputs if s.links), None)
    return None


# (Mixamo's specular and glossiness maps go: glTF has no glossiness, and they would double the file)
for mat in bpy.data.materials:
    tree = mat.node_tree
    if not tree:
        continue
    bsdf = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        continue
    keep = {linked_image(bsdf, s) for s in ('Base Color', 'Alpha', 'Normal', 'Emission Color')}
    for socket in ('Specular IOR Level', 'Roughness', 'Metallic', 'Specular Tint'):
        for link in list(bsdf.inputs[socket].links):
            tree.links.remove(link)
    bsdf.inputs['Roughness'].default_value = 0.7
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Specular IOR Level'].default_value = 0.5
    bsdf.inputs['Specular Tint'].default_value = (1, 1, 1, 1)
    # (cut-out, not blended: glTF's alpha mask, which a Round before Alpha exports as; blending a whole body sorts badly)
    for link in list(bsdf.inputs['Alpha'].links):
        cut = tree.nodes.new('ShaderNodeMath')
        cut.operation = 'ROUND'
        tree.links.new(link.from_socket, cut.inputs[0])
        tree.links.new(cut.outputs[0], bsdf.inputs['Alpha'])
    for node in [n for n in tree.nodes if n.type == 'TEX_IMAGE' and n not in keep]:
        tree.nodes.remove(node)

for image in bpy.data.images:
    if image.users and max(image.size) > MAX:
        w, h = image.size
        k = MAX / max(w, h)
        image.scale(max(1, round(w * k)), max(1, round(h * k)))

bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_skins=True,
                          export_image_format='AUTO', export_yup=True, export_apply=False)
