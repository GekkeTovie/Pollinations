import bpy
import bmesh

BASE = ("C:/Users/TovieIT/.config/freebuff-desktop/local-projects/"
        "f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/")
FILES = ["bic_lighter_E27_body.stl", "bic_lighter_E27_head.stl",
         "bic_lighter_E27_lever.stl"]

for name in FILES:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.stl_import(filepath=BASE + name)
    ob = bpy.context.selected_objects[0]
    zs = [v.co.z for v in ob.data.vertices]
    scale = 1000.0 if max(zs) - min(zs) < 1.0 else 1.0
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4 / scale)
    bad = [e for e in bm.edges if len(e.link_faces) != 2]
    print("==", name, "bad", len(bad))
    for e in bad[:20]:
        a, b = e.verts
        print("  faces %d  len %.5f mm  (%.3f, %.3f, %.3f)-(%.3f, %.3f, %.3f)"
              % (len(e.link_faces), e.calc_length() * scale,
                 a.co.x * scale, a.co.y * scale, a.co.z * scale,
                 b.co.x * scale, b.co.y * scale, b.co.z * scale))
    bm.free()
