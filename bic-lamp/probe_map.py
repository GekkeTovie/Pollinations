"""Depth map of the cap front: what surface does a +y ray hit, and is it cut at all?"""
import math
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
g = {"__file__": os.path.join(HERE, "build_lamp.py"), "__name__": "build_lamp"}
exec(compile(open(g["__file__"]).read(), g["__file__"], "exec"), g)

head = g["head"]
MM = 0.001
sc = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
oval = g["oval_surface"]

print("MATS", [m.name for m in head.data.materials])
from collections import Counter
cnt = Counter(p.material_index for p in head.data.polygons)
print("POLYS_BY_MAT", dict(cnt))

hits = {}
for z in range(173, 190, 2):
    row = []
    for x in range(2, 35, 2):
        o = Vector((x, -260.0, z)) * MM
        hit, loc, nor, idx, ob, mw = sc.ray_cast(dg, o, Vector((0.0, 1.0, 0.0)))
        if not hit:
            row.append("  --  ")
            hits[(x, z)] = None
            continue
        y = loc.y / MM
        mi = ob.data.polygons[idx].material_index if ob.name.startswith("E27Head") else -9
        hits[(x, z)] = (y, mi)
        base = oval(x)
        if mi == 1:
            tag = "W"
        elif abs(y - base) < 0.2:
            tag = "O"          # untouched outer oval
        elif abs(y - (base + 1.2)) < 0.25:
            tag = "F"          # panel floor
        elif abs(y - (base + 0.9)) < 0.25:
            tag = "B"          # rim band
        else:
            tag = "?"
        row.append("%5.1f%s" % (y, tag))
    print("Z %3d %s" % (z, " ".join(row)))
print("X      " + " ".join("%5d" % x for x in range(2, 35, 2)))

print("SECTION z=182.4")
for i in range(0, 64):
    x = 4.0 + i * 0.5
    o = Vector((x, -260.0, 182.4)) * MM
    hit, loc, nor, idx, ob, mw = sc.ray_cast(dg, o, Vector((0.0, 1.0, 0.0)))
    if hit:
        mi = ob.data.polygons[idx].material_index if ob.name.startswith("E27Head") else -9
        print("  x %5.1f  y %6.2f  mat %d  outer %6.2f  floor %6.2f"
              % (x, loc.y / MM, mi, oval(x), oval(x) + 1.2))
    else:
        print("  x %5.1f  --" % x)
