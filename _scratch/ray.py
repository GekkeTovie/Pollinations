import bpy
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
for x, z in ((0.005, 0.132), (0.010, 0.132), (0.015, 0.132), (0.020, 0.132), (0.025, 0.132), (0.015, 0.1285)):
    hit, loc, nor, idx, ob, mx = sc.ray_cast(dg, (x, -1.0, z), (0, 1, 0))
    if hit:
        m = ob.data.materials[ob.data.polygons[idx].material_index] if ob.data.materials else None
        print("HIT x %.1f z %.1f -> %s y %.1f mm mat %s" % (x*1000, z*1000, ob.name, loc.y*1000, m.name if m else "?"))
    else:
        print("HIT x %.1f z %.1f -> none" % (x*1000, z*1000))
