import bpy, bmesh, math
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/bic_lighter_E27_head.stl")
ob = bpy.context.selected_objects[0]
bm = bmesh.new(); bm.from_mesh(ob.data)
# count shells
seen = set(); shells = 0
for f in bm.faces:
    if f.index in seen: continue
    shells += 1
    stack = [f]; seen.add(f.index)
    while stack:
        cur = stack.pop()
        for e in cur.edges:
            for nf in e.link_faces:
                if nf.index not in seen:
                    seen.add(nf.index); stack.append(nf)
print("SHELLS", shells, "faces", len(bm.faces))
# badge region: x -26..-14, z 137..147 -> what is the outermost y (most negative)?
cand = [v for v in bm.verts if -26 < v.co.x < -14 and 137 < v.co.z < 147]
print("verts in badge region", len(cand))
if cand:
    ys = sorted(v.co.y for v in cand)
    print("min y (front-most) mm %.2f  median %.2f" % (ys[0], ys[len(ys)//2]))
# compare with head surface expectation at x=-20,z=142 (no badge): ~ -16.0
print("materials", [m.name for m in ob.data.materials])
