import os
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.open_mainfile(filepath=os.path.join(HERE, "bic_lighter_E27.blend"))
scn = bpy.context.scene
cam = scn.camera
for ob in scn.objects:
    ob.hide_render = False
for c in bpy.data.collections:
    c.hide_render = False


def walk(lc):
    lc.exclude = False
    lc.hide_viewport = False
    for ch in lc.children:
        walk(ch)


for lc in bpy.context.view_layer.layer_collection.children:
    walk(lc)
print("MESHES", [o.name for o in scn.objects if o.type == 'MESH' and not o.hide_render])
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 58.0 * 0.001
cam.data.shift_x = 0.0
cam.data.shift_y = 0.0
cam.data.clip_start = 0.001
cam.data.clip_end = 10.0
target = Vector((9.0, -6.0, 181.5)) * 0.001
dirv = Vector((0.6, -0.78, 0.20)).normalized()
cam.location = target + dirv * 0.26
cam.rotation_euler = (-dirv).to_track_quat('-Z', 'Y').to_euler()
scn.render.filepath = os.path.join(HERE, "renders", "14_wheel_detail.png")
print("CAM", tuple(round(v, 1) for v in cam.location), "objs", len(scn.objects))
bpy.ops.render.render(write_still=True)
print("DETAIL_DONE")
