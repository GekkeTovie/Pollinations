import bpy, math
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
cam = (0.0, -0.55, 0.115)
for x, z in ((0.005, 0.132), (0.010, 0.132), (0.015, 0.132), (0.020, 0.132), (0.025, 0.132)):
    d = Vector((x, -0.0165, z)) - Vector(cam)
    hit, loc, nor, idx, ob, mx = sc.ray_cast(dg, cam, d.normalized())
    if hit:
        m = ob.data.materials[ob.data.polygons[idx].material_index] if ob.data.materials else None
        print("CAM x %.0f z %.0f -> %s y %.1f mat %s" % (x*1000, z*1000, ob.name, loc.y*1000, m.name if m else "?"))
    else:
        print("CAM x %.0f z %.0f -> none" % (x*1000, z*1000))
