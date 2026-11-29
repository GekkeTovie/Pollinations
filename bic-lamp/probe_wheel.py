"""Build once, then probe what actually covers the wheel from both render cameras."""
import math
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
g = {"__file__": os.path.join(HERE, "build_lamp.py"), "__name__": "build_lamp"}
exec(compile(open(g["__file__"]).read(), g["__file__"], "exec"), g)

head = g["head"]
cx, cz, R = g["WHEEL_X"], g["WHEEL_Z"], g["WHEEL_R"]
face_y = g["WHEEL_Y"] - g["WHEEL_W"] / 2.0
MM = 0.001
dg = bpy.context.evaluated_depsgraph_get()
sc = bpy.context.scene
print("PROBE wheel x %.2f z %.2f R %.2f face y %.2f" % (cx, cz, R, face_y))

target = Vector((9.0, -6.0, 181.5))
ddir = Vector((0.6, -0.78, 0.20)).normalized()
shots = [("FRONT", Vector((cx, -260.0, cz)), Vector((0.0, 1.0, 0.0))),
         ("DETAIL", target + ddir * 260.0, -ddir)]

for name, origin, view in shots:
    right = view.cross(Vector((0.0, 0.0, 1.0)))
    if right.length < 1e-6:
        right = Vector((1.0, 0.0, 0.0))
    right.normalize()
    up = right.cross(view).normalized()
    centre = Vector((cx, g["WHEEL_Y"], cz))
    print("SHOT", name, "origin", [round(v, 1) for v in origin],
          "right", [round(v, 2) for v in right])
    for fv in (-0.55, -0.2, 0.2, 0.55):
        row = []
        for fu in (-0.75, -0.45, -0.15, 0.15, 0.45, 0.75):
            p = centre + right * (fu * R) + up * (fv * R)
            o = p + (origin - centre)
            hit, loc, nor, idx, ob, mw = sc.ray_cast(dg, o * MM, view)
            if not hit:
                row.append("   --      ")
                continue
            mi = ob.data.polygons[idx].material_index if ob.name.startswith("E27Head") else -9
            tag = "W" if mi == 1 else ("c" if mi == 0 else str(mi))
            row.append("%5.1f%s%+0.2f" % (loc.y / MM, tag, nor.dot(view)))
        print("GRID", name, "fv %+0.2f" % fv, " ".join(row))
