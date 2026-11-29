"""Verify the four exported STLs: watertightness, the oval section, the badge and the thread.

Everything here is measured from the STL files themselves (not from the Blender scene), so
the numbers describe exactly what goes to the slicer.
"""
import bpy
import bmesh
import math

BASE = ("C:/Users/TovieIT/.config/freebuff-desktop/local-projects/"
        "f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/stl/")
FILES = ["bic_lighter_E27_body.stl", "bic_lighter_E27_head.stl",
         "bic_lighter_E27_lever.stl", "bic_lighter_E27_fit_ring.stl"]

BODY_W, BODY_H = 70.0, 160.0
BORE_X = -11.5
FOOT = 3.0


def load(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.stl_import(filepath=BASE + name)
    ob = bpy.context.selected_objects[0]
    zs = [v.co.z for v in ob.data.vertices]
    scale = 1000.0 if max(zs) - min(zs) < 1.0 else 1.0
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4 / scale)
    return ob, bm, scale


def edge_stats(bm):
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    loose = sum(1 for v in bm.verts if not v.link_edges)
    return open_edges, nonman, loose


def slice_loop(bm, z, scale):
    pts = []
    zz = z / scale
    for e in bm.edges:
        a, b = e.verts[0].co, e.verts[1].co
        if (a.z - zz) * (b.z - zz) < 0.0:
            t = (zz - a.z) / (b.z - a.z)
            pts.append(((a.x + t * (b.x - a.x)) * scale, (a.y + t * (b.y - a.y)) * scale))
    if not pts:
        return 0.0, 0.0, 0.0
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    w = max(xs) - min(xs)
    d = max(ys) - min(ys)
    return w, d, (w / d if d else 0.0)


print("== watertightness (measured on the STL surfaces) ==")
for name in FILES:
    ob, bm, scale = load(name)
    op, nm, lo = edge_stats(bm)
    print("  %-32s open edges %3d   non-manifold %3d   loose verts %3d   faces %5d"
          % (name.replace("bic_lighter_E27_", ""), op, nm, lo, len(bm.faces)))
    bm.free()

print("== body cross-section (width / depth) ==")
ob, bm, scale = load(FILES[0])
for z in (20.0, 80.0, 140.0):
    w, d, ratio = slice_loop(bm, z, scale)
    print("  z=%5.1f mm   W %6.2f   D %6.2f   W/D %.3f" % (z, w, d, ratio))

# badge: vertices that sit outside the body's own ellipse inside the badge's z band
BADGE_Z0, BADGE_Z1 = 135.0, 149.5
a = 34.91   # body half-width at the badge's height (the body tapers)
b = 20.91
xs, zs = [], []
for v in bm.verts:
    x, y, z = v.co.x * scale, v.co.y * scale, v.co.z * scale
    if BADGE_Z0 - 0.5 <= z <= BADGE_Z1 + 0.5 and y < 0.0:
        q = (x / a) ** 2 + (y / b) ** 2
        if q > 1.02:
            xs.append(x)
            zs.append(z)
if xs:
    bw = max(xs) - min(xs)
    print("  badge: W %.2f mm = %.3f of body W   centre x %+.2f mm = %+.3f W   "
          "z %.1f..%.1f (h %.1f mm)"
          % (bw, bw / BODY_W, (min(xs) + max(xs)) / 2.0,
             (min(xs) + max(xs)) / 2.0 / BODY_W, min(zs), max(zs), max(zs) - min(zs)))
else:
    print("  badge: NOT FOUND")
bm.free()

print("== E27 thread (head STL, z 166..180) ==")
ob, bm, scale = load(FILES[1])
rad = [math.hypot(v.co.x * scale - BORE_X, v.co.y * scale) for v in bm.verts
       if 166.0 <= v.co.z * scale <= 180.0
       and 11.5 < math.hypot(v.co.x * scale - BORE_X, v.co.y * scale) < 14.2]
if rad:
    print("  radius %.3f .. %.3f mm  ->  dia %.2f .. %.2f mm  (%d points)"
          % (min(rad), max(rad), 2 * min(rad), 2 * max(rad), len(rad)))
bm.free()
