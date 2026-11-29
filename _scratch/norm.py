import bpy, bmesh
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
ob = bpy.data.objects['E27Lever']
bm = bmesh.new(); bm.from_mesh(ob.data)
print("VOL", round(bm.calc_volume(signed=True) * 1e9, 1), "mm3")
# front-most faces around x=15, z=132
best = None
for f in bm.faces:
    c = f.calc_center_median()
    if abs(c.x*1000 - 15) < 2 and abs(c.z*1000 - 132) < 2 and c.y < -0.010:
        if best is None or c.y < best[0].y:
            best = (c, f)
if best:
    c, f = best
    print("FRONT face y %.2f n=(%.2f, %.2f, %.2f)" % (c.y*1000, f.normal.x, f.normal.y, f.normal.z))
mat = ob.data.materials[0]
print("CULL", getattr(mat, "use_backface_culling", None), "engine", bpy.context.scene.render.engine)
bm.free()
