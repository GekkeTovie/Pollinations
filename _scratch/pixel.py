import bpy
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
cam = sc.camera
cam.location = (0.0, -0.55, 0.115)
cam.rotation_euler = (1.5708, 0.0, 0.0)
cam.data.lens = 65.0
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
frame = cam.data.view_frame(scene=sc)
# frame: top-right, bottom-right, bottom-left, top-left in camera space
tr, br, bl, tl = [v for v in frame]
print("FRAME", [tuple(round(c, 3) for c in v) for v in (tr, br, bl, tl)])
for px, py in ((480, 398), (450, 398), (520, 398), (480, 340), (480, 430)):
    u = px / 900.0; v = py / 900.0
    top = tl.lerp(tr, u); bot = bl.lerp(br, u)
    p = top.lerp(bot, v)
    d = cam.matrix_world.to_quaternion() @ p
    hit, loc, nor, idx, ob, mx = sc.ray_cast(dg, cam.matrix_world.translation, d.normalized())
    if hit:
        m = ob.data.materials[ob.data.polygons[idx].material_index] if ob.data.materials else None
        print("PX %d,%d -> %s at x %.0f z %.0f y %.0f mat %s" % (px, py, ob.name, loc.x*1000, loc.z*1000, loc.y*1000, m.name if m else "?"))
    else:
        print("PX %d,%d -> none" % (px, py))
