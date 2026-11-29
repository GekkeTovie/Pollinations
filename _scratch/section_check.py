"""Slice the exported body STL and prove the cross-section is one continuous oval.

Reports, per slice height: point count, width, depth, width/depth ratio, and how much of
the contour is (nearly) straight. A real ellipse has a maximum curvature radius of
a^2/b = 46.7 mm and no straight stretch at all; the old rounded rectangle had a flat
front of ~30 mm (radius > 1000 mm).
"""
import bpy
import bmesh
import math

STL = ("C:/Users/TovieIT/.config/freebuff-desktop/local-projects/"
       "f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/bic_lighter_E27_body.stl")
HEAD_STL = STL.replace("_body", "_head")


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.stl_import(filepath=path)
    ob = bpy.context.selected_objects[0]
    zs = [v.co.z for v in ob.data.vertices]
    height = max(zs) - min(zs)
    scale = 1000.0 if height < 1.0 else 1.0
    return ob, scale


def slice_z(ob, z_mm, scale):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    pts = []
    z = z_mm / scale
    for e in bm.edges:
        a, b = e.verts[0].co, e.verts[1].co
        if (a.z - z) * (b.z - z) < 0.0:
            t = (z - a.z) / (b.z - a.z)
            pts.append(((a.x + t * (b.x - a.x)) * scale,
                        (a.y + t * (b.y - a.y)) * scale))
    bm.free()
    return pts


def ordered_loop(pts):
    """sort the slice points into one loop around the centroid by walking neighbours"""
    if not pts:
        return []
    # bucket-sort by angle works because the section is star-shaped about the centre
    cx = sum(p[0] for p in pts) / len(pts)
    cy = sum(p[1] for p in pts) / len(pts)
    return sorted(pts, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))


def metrics(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    w = max(xs) - min(xs)
    d = max(ys) - min(ys)
    n = len(pts)
    radii = []
    for i in range(n):
        p0 = pts[i - 1]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        a = math.dist(p0, p1)
        b = math.dist(p1, p2)
        c = math.dist(p0, p2)
        area = abs((p1[0] - p0[0]) * (p2[1] - p0[1])
                   - (p2[0] - p0[0]) * (p1[1] - p0[1])) / 2.0
        if area < 1e-9:
            radii.append(1e9)
        else:
            radii.append((a * b * c) / (4.0 * area))
    # a stretch counts as "straight" when the local curvature radius is over 150 mm
    run = 0.0
    worst = 0.0
    for i in range(n):
        if radii[i] > 150.0:
            run += math.dist(pts[i], pts[(i + 1) % n])
        else:
            worst = max(worst, run)
            run = 0.0
    worst = max(worst, run)
    return w, d, w / d if d else 0.0, max(radii), worst


print("BODY STL:", STL.split("/")[-1])
for z in (20.0, 60.0, 100.0, 120.0):
    ob, scale = load(STL)
    pts = slice_z(ob, z, scale)
    loop = ordered_loop(pts)
    w, d, ratio, maxr, straight = metrics(loop)
    print("  z=%5.1f mm  points %3d  W %6.2f  D %6.2f  W/D %.3f  maxR %7.1f mm  "
          "straight %5.1f mm" % (z, len(loop), w, d, ratio, maxr, straight))

ob, scale = load(HEAD_STL)
xs = [v.co.x for v in ob.data.vertices]
ys = [v.co.y for v in ob.data.vertices]
zs = [v.co.z for v in ob.data.vertices]
hw = (max(xs) - min(xs)) * scale
hd = (max(ys) - min(ys)) * scale
print("  head outer bbox: %.2f x %.2f mm  W/D %.3f" % (hw, hd, hw / hd))
