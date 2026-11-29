import bpy, bmesh, math
BASE = ("C:/Users/TovieIT/.config/freebuff-desktop/local-projects/"
        "f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath=BASE + "bic_lighter_E27_body.stl")
ob = bpy.context.selected_objects[0]
zs = [v.co.z for v in ob.data.vertices]
scale = 1000.0 if max(zs) - min(zs) < 1.0 else 1.0
bm = bmesh.new(); bm.from_mesh(ob.data)
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4/scale)
open_e = [e for e in bm.edges if len(e.link_faces) == 1]
nm_e = [e for e in bm.edges if len(e.link_faces) > 2]
print("OPEN", len(open_e), "NONMAN", len(nm_e))
for e in open_e[:12]:
    a = e.verts[0].co; b = e.verts[1].co
    print("  open %.2f %.2f %.2f  ->  %.2f %.2f %.2f  len %.3f" % (
        a.x*scale, a.y*scale, a.z*scale, b.x*scale, b.y*scale, b.z*scale, e.calc_length()*scale))
for e in nm_e[:8]:
    a = e.verts[0].co
    print("  nonman at %.2f %.2f %.2f  faces %d" % (a.x*scale, a.y*scale, a.z*scale, len(e.link_faces)))
# shells
seen=set(); shells=0
for f in bm.faces:
    if f.index in seen: continue
    shells+=1; stack=[f]; seen.add(f.index)
    while stack:
        cur=stack.pop()
        for ed in cur.edges:
            for nf in ed.link_faces:
                if nf.index not in seen:
                    seen.add(nf.index); stack.append(nf)
print("SHELLS", shells)
bm.free()
