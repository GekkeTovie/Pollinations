import bpy
import bmesh

BASE = ("C:/Users/TovieIT/.config/freebuff-desktop/local-projects/"
        "f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath=BASE + "bic_lighter_E27_head.stl")
ob = bpy.context.selected_objects[0]
zs = [v.co.z for v in ob.data.vertices]
scale = 1000.0 if max(zs) - min(zs) < 1.0 else 1.0
bm = bmesh.new()
bm.from_mesh(ob.data)
# the wheel caps/hubs are the only geometry outside the cap's own depth (±21.3)
vs = [v for v in bm.verts if abs(v.co.y * scale) > 21.5 and v.co.z * scale > 160.0]
xs = [v.co.x * scale for v in vs]
ys = [v.co.y * scale for v in vs]
zsw = [v.co.z * scale for v in vs]
if xs:
    print("WHEEL x %.2f .. %.2f mm  centre %+.2f mm  dia %.2f mm"
          % (min(xs), max(xs), (min(xs) + max(xs)) / 2.0, max(xs) - min(xs)))
    print("      y %.2f .. %.2f mm (depth %.2f)  ztop %.2f mm"
          % (min(ys), max(ys), max(ys) - min(ys), max(zsw)))
    print("      lever starts at x 5.00 -> wheel overlaps the button by %.2f mm"
          % (max(xs) - 5.0))
bm.free()
