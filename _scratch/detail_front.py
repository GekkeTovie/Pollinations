import os
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "bic-lamp", "bic_lighter_E27.blend"))
scn = bpy.context.scene
for ob in scn.objects:
    ob.hide_render = False
cam = scn.camera
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 44.0 * 0.001
cam.data.shift_x = 0.0
cam.data.shift_y = 0.0
cam.data.clip_start = 0.001
cam.data.clip_end = 10.0
target = Vector((14.0, -6.0, 181.5)) * 0.001
dirv = Vector((0.04, -1.0, 0.05)).normalized()
cam.location = target + dirv * 0.26
cam.rotation_euler = (-dirv).to_track_quat('-Z', 'Y').to_euler()
scn.render.filepath = os.path.join(ROOT, "bic-lamp", "renders", "15_wheel_front.png")
bpy.ops.render.render(write_still=True)
print("FRONT_DONE")
