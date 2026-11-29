"""BIC lighter shaped E27 lamp holder -- printable parts.

All numbers in millimetres. Blender works in metres, so vertices are scaled by MM and the
STL writer scales back by 1000.

Geometry is derived from the BIC reference photos. The E27 socket is the fixed
constraint: it keeps its size (bore 27.30, thread 24.90..27.30) and its x = -11.5
position, while the lighter around it is 70 x 42 x 160 mm -- 25 % bigger than the
56 x 33.6 x 128 mm that matched the photo's body width, to make room for the bigger
spark wheel and the wide, low red paddle. The socket sits 0.164 W left of the centre:
in the reference the metal cap with the flame opening is left of the spark wheel.

E27 cap per IEC 60061-1 (7004-21): pitch 3.629, cap major 26.15..26.45,
cap minor 23.96..24.26. Printed socket: root 27.30 / crest 24.90, 5 turns (18 mm).

Parts: body, threaded head (with integrated spark wheel), gas lever, fit-test ring.
"""

import os
import math
import struct

import bpy
import bmesh
from mathutils import Matrix, Vector

MM = 0.001
HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(HERE, "stl")

SEG = 14  # arc segments per rounded corner

# ---------------------------------------------------------------- dimensions (mm)
# The cross-section follows the real BIC J26 Maxi 25 x 15 mm (ratio 1.667), but it is
# scaled up from the photo's 56 mm to 70 mm wide: that gives the spark wheel and the red
# paddle the room the Clipper-like 56 mm body did not have. The E27 socket itself keeps
# its size and its x/z position; only the plastic/metal body around it grows.
BODY_W, BODY_D, BODY_R = 70.0, 42.0, 16.0
BODY_H = 160.0
WALL = 2.6
FOOT = 3.0
CABLE_DIA = 10.0

HEAD_W, HEAD_D, HEAD_R = 70.6, 42.6, 16.2
HEAD_Z0 = 160.0
HEAD_H = 191.0
BORE_D = 27.30
BORE_X = -11.5  # socket far left: the cap with the flame is left of the wheel
THREAD_PITCH = 3.629
THREAD_CREST_D = 24.90
THREAD_TURNS = 5
BORE_FLOOR = 164.5
THREAD_START = 165.5
MOUTH_CHAMFER = 1.5

TIP_WIRE = 5.0
SHELL_WIRE = 3.6
SHELL_WIRE_Y = 12.0

# The spark wheel is the narrow knurled steel drum of the BIC photos: its axle runs
# ACROSS the width (x) and it only spans part of the depth. It sits at the OPPOSITE side
# of the lamp socket -- the right-hand side, above the red lever, exactly where the BIC
# has its wheel next to the flame opening. Its lower edge stays 0.2 mm above the lever's
# top edge (the lip) and it rises well above the cap so it reads at a glance.
WHEEL_R, WHEEL_W = 8.5, 8.5           # dia 17: 0.24 W, close to the photo's 0.16-0.2 W
WHEEL_X, WHEEL_Y, WHEEL_Z = 14.4, -14.8, 182.4   # as far left as the 3.7 mm keep-out allows
WHEEL_POCKET_BACK = 1.0   # the wheel bore runs from the front face back to here
WHEEL_TEETH, WHEEL_TOOTH = 60, 0.35
# the recess is kept 15.2 mm clear of the socket axis, so the E27 wall is never breached
WHEEL_POCKET_R = 8.95
WHEEL_POCKET_X0, WHEEL_POCKET_X1 = 11.2, 24.8
SOCKET_KEEPOUT_R = 15.2
# stamped side plates, the axle through them, and small dark hub caps
WHEEL_FACE_R, WHEEL_FACE_T = 9.4, 1.0
WHEEL_AXLE_R = 1.8
WHEEL_HUB_R, WHEEL_HUB_T = 2.6, 0.45
# The cap's top rim (187) would hide the drum down to the lever's lip (173.2), leaving
# 14 mm of metal between red and steel. Opening the hood's front face in front of the
# drum -- the way a BIC's hood is cut away -- brings the lip visually right under the
# wheel WITHOUT making the button taller. The cut stops 0.3 mm short of the drum.
# the recess is carried across the whole metal panel above the red button
WHEEL_WIN_X0, WHEEL_WIN_X1 = 4.6, 32.6
WHEEL_WIN_TOP = HEAD_H        # 187: the recess ends on the cap's top face, no sliver strip
WHEEL_WIN_R = 4.5       # stamped corner radius
WHEEL_WIN_TAPER = 0.0
WHEEL_WIN_BEZEL = 1.2   # width of the thin sheet edge around the opening
# The rim is pressed with a 0.9 mm skin of the cap's own surface (no flat floor), so its
# depth is the same all round and it cannot fade where the oval curves away.
RIM_DEPTH = 0.9

# The red paddle is lower than before (13 mm, was 15.8): a flat thumb plate with
# a small lip, not the tall Clipper-style side block. It wraps the right flank and the
# WHOLE back, so the rear view shows one continuous red band across the lighter.
LEVER_Z0, LEVER_Z1 = 160.2, 173.2
LEVER_T = 1.8
LEVER_X_MIN = 5.0
LEVER_PLATE_Z0 = 170.5  # top plate starts here; 0.8 mm lip over the lower block
LEVER_LIP = 0.8
LEVER_RIB_AMP = 0.35    # tooth depth on the plate's rim
LEVER_SEG = 192         # 96 ribs around the plate
BADGE_Z0, BADGE_Z1 = 135.0, 149.5

RING_H = 20.0
RING_R = 20.0
RING_SIDES = 8
RING_CHAMFER = 1.5


# ---------------------------------------------------------------- viewport helpers
def _linear(c):
    c = c.lstrip("#")
    out = []
    for i in (0, 2, 4):
        v = int(c[i:i + 2], 16) / 255.0
        out.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return tuple(out) + (1.0,)


def material(name, color="#cccccc", metallic=0.0, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    rgba = _linear(color)
    node.inputs["Base Color"].default_value = rgba
    node.inputs["Metallic"].default_value = metallic
    node.inputs["Roughness"].default_value = roughness
    mat.diffuse_color = rgba
    mat.metallic = metallic
    mat.roughness = roughness
    return mat


def assign(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)


def smooth(ob, angle_deg=30.0):
    for p in ob.data.polygons:
        p.use_smooth = True
    try:
        ob.data.set_sharp_from_angle(angle=math.radians(angle_deg))
    except AttributeError:
        pass


for _o in list(bpy.data.objects):
    bpy.data.objects.remove(_o, do_unlink=True)


# ---------------------------------------------------------------- mesh helpers
OVAL_N = 3.0  # superellipse: flat front/back flanks with round sides, like the BIC body
# (2.0 is a pure ellipse, which reads as the rounder Clipper body)


def oval_section(w, d, r=None, seg=64):
    """Cross-section of the lighter: an oval superellipse, not a rounded rectangle.

    A real BIC has an oval body, so the section is an oval and not a box with rounded
    corners. The old corner radius `r` is ignored; it stays in the signature so the
    call sites keep reading the same.
    """
    hw, hd = w / 2.0, d / 2.0
    e = 2.0 / OVAL_N
    pts = []
    for i in range(seg):
        t = 2.0 * math.pi * i / seg
        c, s = math.cos(t), math.sin(t)
        pts.append((hw * math.copysign(abs(c) ** e, c),
                    hd * math.copysign(abs(s) ** e, s)))
    return pts


def serrated_oval(w, d, amp, seg=192):
    """Oval wall with alternating teeth: real grip ribbing, printable at 0.4 mm."""
    hw, hd = w / 2.0, d / 2.0
    pts = []
    for i in range(seg):
        t = 2.0 * math.pi * i / seg
        c, s = math.cos(t), math.sin(t)
        off = amp if i % 2 == 0 else 0.0
        pts.append((hw * c + off * c, hd * s + off * s))
    return pts


def disk(r, seg=80):
    return [(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg))
            for i in range(seg)]


def make_obj(name, verts_mm, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x * MM, y * MM, z * MM) for x, y, z in verts_mm], [], faces)
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(me)
    bm.free()
    me.update()
    return ob


def prism(name, poly, z0, z1):
    n = len(poly)
    verts = [(x, y, z0) for x, y in poly] + [(x, y, z1) for x, y in poly]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, j + n, i + n))
    return make_obj(name, verts, faces)


def loft(name, rings):
    n = len(rings[0][0])
    verts, faces = [], []
    for poly, z in rings:
        if len(poly) != n:
            raise ValueError("loft rings need the same point count")
        verts += [(x, y, z) for x, y in poly]
    for k in range(len(rings) - 1):
        a, b = k * n, (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            faces.append((a + i, a + j, b + j, b + i))
    faces.append(tuple(range(n - 1, -1, -1)))
    o = (len(rings) - 1) * n
    faces.append(tuple(range(o, o + n)))
    return make_obj(name, verts, faces)


def cylinder(name, r, z0, z1, seg=80):
    return prism(name, disk(r, seg), z0, z1)


def cone(name, r0, r1, z0, z1, seg=80):
    return loft(name, [(disk(r0, seg), z0), (disk(r1, seg), z1)])


def box(name, x0, x1, y0, y1, z0, z1):
    return prism(name, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1)


def prism_y(name, pts_xz, y0, y1):
    """Prism whose cross-section lies in x-z and is extruded along y (front to back)."""
    n = len(pts_xz)
    verts = [(x, y0, z) for x, z in pts_xz] + [(x, y1, z) for x, z in pts_xz]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, j + n, i + n))
    return make_obj(name, verts, faces)


def slant_prism_y(name, pts_xz, y_front, y_back):
    """Prism along y whose back follows y_back(x): a flat floor would stop short of the
    oval where it curves away, so the rim step follows the curve instead."""
    n = len(pts_xz)
    verts = ([(x, y_front, z) for x, z in pts_xz]
             + [(x, y_back(x), z) for x, z in pts_xz])
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, j + n, i + n))
    return make_obj(name, verts, faces)


def dense_outline(x0, x1, z0, z1, r, step=1.0, seg=10):
    """Same stamped outline, but sampled every `step` mm along the straight runs, so a
    floor that follows a function of x is a real surface and not one flat chord."""
    def line(a, b):
        n = max(1, int(round(math.hypot(b[0] - a[0], b[1] - a[1]) / step)))
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                for i in range(n)]
    pts = line((x0, z0 + r), (x0, z1))
    pts += line((x0, z1), (x1, z1))
    pts += line((x1, z1), (x1, z0 + r))
    for i in range(1, seg + 1):
        a = -0.5 * math.pi * i / seg
        pts.append((x1 - r + r * math.cos(a), z0 + r + r * math.sin(a)))
    pts += line((x1 - r, z0), (x0 + r, z0))
    for i in range(1, seg + 1):
        a = -0.5 * math.pi - 0.5 * math.pi * i / seg
        pts.append((x0 + r + r * math.cos(a), z0 + r + r * math.sin(a)))
    return pts


def u_outline(cx, cz, r, z_top, step=1.0, seg=96):
    """Open-topped U around (cx, cz): a half-round bottom of radius r and two straight
    sides up to z_top, closed along that top line so it is a valid prism."""
    def line(a, b):
        n = max(1, int(round(math.hypot(b[0] - a[0], b[1] - a[1]) / step)))
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                for i in range(n)]
    pts = line((cx - r, z_top), (cx - r, cz))
    for i in range(seg + 1):
        a = math.pi + math.pi * i / seg
        pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    pts += line((cx + r, cz), (cx + r, z_top))
    pts += line((cx + r, z_top), (cx - r, z_top))
    return pts


def stamp_outline(x0, x1, z0, z1, r, taper=0.0, seg=10):
    """Outline of a stamped opening: straight top, sides leaning out a little, round
    bottom corners of radius r -- the shape a press leaves in a sheet-metal hood."""
    pts = [(x0 - taper, z1), (x1 + taper, z1), (x1, z0 + r)]
    for i in range(1, seg + 1):
        a = -0.5 * math.pi * i / seg
        pts.append((x1 - r + r * math.cos(a), z0 + r + r * math.sin(a)))
    pts.append((x0 + r, z0))
    for i in range(1, seg + 1):
        a = -0.5 * math.pi - 0.5 * math.pi * i / seg
        pts.append((x0 + r + r * math.cos(a), z0 + r + r * math.sin(a)))
    return pts


def move(ob, dx=0.0, dy=0.0, dz=0.0):
    ob.data.transform(Matrix.Translation((dx * MM, dy * MM, dz * MM)))
    return ob


def bake(ob):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.data = new
    ob.modifiers.clear()
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def triangulate_mesh(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY',
                          ngon_method='BEAUTY')
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def clean_mesh(ob, dist=1.0e-5):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=dist)
    bmesh.ops.dissolve_degenerate(bm, dist=dist, edges=list(bm.edges))
    # The tapered hood makes a boolean leave a very narrow open slit (0.25 mm) where the
    # U floor meets the side. Filling that slit bridges it with a pinched face (four
    # faces on one edge), so weld the two sides of such a slit first; the surface then
    # closes by itself and the pinched face is never created.
    for _ in range(4):
        boundary = [v for v in bm.verts if v.is_boundary]
        if not boundary:
            break
        count = len(boundary)
        bmesh.ops.remove_doubles(bm, verts=boundary, dist=0.00035)
        bmesh.ops.dissolve_degenerate(bm, dist=dist, edges=list(bm.edges))
        if len([v for v in bm.verts if v.is_boundary]) >= count:
            break
    # the boolean can leave a sliver face on both sides of a seam (three faces on one
    # edge). Such a pair only shows up after the STL triangulation, so it is removed here
    # by dropping exact duplicate faces, then any boundary loop left behind is filled.
    seen = {}
    duplicates = []
    for f in bm.faces:
        key = tuple(sorted(v.index for v in f.verts))
        if key in seen:
            duplicates.append(f)
        else:
            seen[key] = f
    if duplicates:
        bmesh.ops.delete(bm, geom=duplicates, context='FACES')
    # Fill boundary loops until none are left: one pass can leave a second loop behind
    # (the STL writer already repeats this, and the head needs the same repair).
    for _ in range(4):
        boundary = [e for e in bm.edges if len(e.link_faces) == 1]
        if not boundary:
            break
        bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3],
                              quad_method='BEAUTY', ngon_method='BEAUTY')
    # The tapered hood leaves one tiny pinch on the U floor: four faces meet on a
    # 0.25 mm edge. The STL triangulation turns that into a duplicate triangle and two
    # open edges. Drop the two sliver faces on that edge and close the resulting hole;
    # the remaining two faces make the edge manifold again.
    for _ in range(4):
        pinch = [e for e in bm.edges if len(e.link_faces) > 2 and e.calc_length() < 0.0005]
        if not pinch:
            break
        for e in pinch:
            faces = sorted(e.link_faces, key=lambda f: f.calc_area())
            bmesh.ops.delete(bm, geom=faces[:max(1, len(faces) // 2)], context='FACES')
        boundary = [e for e in bm.edges if len(e.link_faces) == 1]
        if boundary:
            bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3],
                                  quad_method='BEAUTY', ngon_method='BEAUTY')
    # A boolean can also leave a wire edge without faces; it is not a hole, so the
    # fill above ignores it and it must be removed explicitly.
    loose_edges = [e for e in bm.edges if not e.link_faces]
    if loose_edges:
        bmesh.ops.delete(bm, geom=loose_edges, context='EDGES')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def diagnose(ob, limit=4):
    """Print where the remaining non-manifold edges sit, in mm."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bad = [e for e in bm.edges if not e.is_manifold]
    print("  diag %s: %d bad edges" % (ob.name, len(bad)))
    for e in bad[:limit]:
        a, b = e.verts
        print("    edge len %.5f mm at (%.2f, %.2f, %.2f)-(%.2f, %.2f, %.2f) faces %d"
              % (e.calc_length() / MM, a.co.x / MM, a.co.y / MM, a.co.z / MM,
                 b.co.x / MM, b.co.y / MM, b.co.z / MM, len(e.link_faces)))
    bm.free()


def nonmanifold(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bad = sum(1 for e in bm.edges if not e.is_manifold)
    bm.free()
    return bad


DEBUG = True


def _run_bool(target, other, op, solver):
    target.modifiers.clear()
    mod = target.modifiers.new("bool", 'BOOLEAN')
    mod.operation = op
    mod.solver = solver
    mod.object = other
    if hasattr(mod, "material_mode"):
        mod.material_mode = 'INDEX'
    bake(target)


def boolop(target, other, op):
    other_name = other.name
    backup = target.data.copy()
    _run_bool(target, other, op, 'EXACT')
    if not target.data.polygons:
        print("  !! %s %s: EXACT gave nothing, retrying with FAST" % (op, other_name))
        target.data = backup.copy()
        _run_bool(target, other, op, 'FAST')
    if backup.users == 0:
        bpy.data.meshes.remove(backup)
    bpy.data.objects.remove(other, do_unlink=True)
    if DEBUG:
        print("  bool %-11s %-16s -> faces %5d  non-manifold %d"
              % (op, other_name, len(target.data.polygons), nonmanifold(target)))
    return target


def duplicate(ob, name):
    dup = ob.copy()
    dup.data = ob.data.copy()
    dup.name = name
    bpy.context.scene.collection.objects.link(dup)
    return dup


def bbox(ob):
    xs = [v.co.x for v in ob.data.vertices]
    ys = [v.co.y for v in ob.data.vertices]
    zs = [v.co.z for v in ob.data.vertices]
    return (min(xs) / MM, max(xs) / MM, min(ys) / MM, max(ys) / MM, min(zs) / MM, max(zs) / MM)


def write_stl(ob, path):
    # Triangulate on a cleaned copy: letting the mesh's own ngons be fan-triangulated here
    # produced zero-area triangles on the badge's end faces, which came back as open and
    # non-manifold edges once the file was re-imported. Merge first, then triangulate.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=2.0e-6)
    bmesh.ops.dissolve_degenerate(bm, dist=2.0e-6, edges=list(bm.edges))
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY',
                          ngon_method='BEAUTY')
    bmesh.ops.dissolve_degenerate(bm, dist=2.0e-6, edges=list(bm.edges))
    # Filling a boundary can itself expose a new sliver loop (it did on the lever's plate
    # step), so repeat until the surface is closed, then split the filled ngons again --
    # otherwise the collector below would skip them and leave the hole in the file.
    for _ in range(4):
        boundary = [e for e in bm.edges if len(e.link_faces) == 1]
        if not boundary:
            break
        bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3],
                              quad_method='BEAUTY', ngon_method='BEAUTY')
    tris = []
    for f in bm.faces:
        if len(f.verts) != 3:
            continue
        p0, p1, p2 = (v.co.copy() for v in f.verts)
        if (p1 - p0).cross(p2 - p0).length > 1.0e-12:
            tris.append((p0, p1, p2))
    bm.free()
    me = ob.data
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(b"BIC lighter E27 lamp holder - units mm".ljust(80, b" "))
        f.write(struct.pack("<I", len(tris)))
        for p in tris:
            n = (p[1] - p[0]).cross(p[2] - p[0])
            if n.length > 0.0:
                n.normalize()
            f.write(struct.pack("<3f", n.x, n.y, n.z))
            for v in p:
                f.write(struct.pack("<3f", v.x * 1000.0, v.y * 1000.0, v.z * 1000.0))
            f.write(b"\x00\x00")
    return len(tris)


def thread_coil(name, r_crest, r_bury, w_root, w_crest, pitch, turns, per_turn=110):
    """Closed helical thread ridge (right-hand helix, like E27)."""
    prof = [(r_bury, -w_root / 2.0), (r_crest, -w_crest / 2.0),
            (r_crest, w_crest / 2.0), (r_bury, w_root / 2.0)]
    n = int(round(turns * per_turn))
    verts, faces = [], []
    for i in range(n + 1):
        t = i / float(per_turn)
        a = 2.0 * math.pi * t
        ca, sa = math.cos(a), math.sin(a)
        for r, dz in prof:
            verts.append((r * ca, r * sa, pitch * t + dz))
    for i in range(n):
        b0, b1 = i * 4, (i + 1) * 4
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append((b0 + k, b0 + k2, b1 + k2, b1 + k))
    faces.append((3, 2, 1, 0))
    last = n * 4
    faces.append((last, last + 1, last + 2, last + 3))
    return make_obj(name, verts, faces)


def toothed(r_out, r_in, teeth, per_tooth=4):
    pts = []
    for i in range(teeth * per_tooth):
        a = 2.0 * math.pi * i / (teeth * per_tooth)
        r = r_out if i % per_tooth in (0, 1) else r_in
        pts.append((r * math.cos(a), r * math.sin(a)))
    return pts


# ---------------------------------------------------------------- materials
hood_mat = material("Hood", "#c8cbcf", metallic=0.9, roughness=0.35)
wheel_mat = material("Sparkwheel", "#7f8388", metallic=0.9, roughness=0.38)
hub_mat = material("WheelHub", "#1b1c1f", metallic=0.4, roughness=0.50)
body_mat = material("Lighter plastic", "#e9e5dc", roughness=0.45)
lever_mat = material("Gas lever", "#b12a24", roughness=0.38)

# ---------------------------------------------------------------- body
# tapered like the photo (3.4 % narrower at the foot) with a 3 mm foot chamfer
body = loft("LighterBody", [(oval_section(BODY_W - 6.0, BODY_D - 6.0, BODY_R - 1.2), 0.0),
                            (oval_section(BODY_W - 1.6, BODY_D - 1.6, BODY_R - 0.6), FOOT),
                            (oval_section(BODY_W, BODY_D, BODY_R), BODY_H)])

boolop(body, loft("cav", [(oval_section(BODY_W - 6.8, BODY_D - 6.8, BODY_R - 1.1), 3.0),
                          (oval_section(BODY_W - 5.2, BODY_D - 5.2, BODY_R - 0.6), BODY_H + 1.0)]),
       'DIFFERENCE')
boolop(body, cylinder("cable", CABLE_DIA / 2.0, -1.0, 5.0), 'DIFFERENCE')
boolop(body, cone("cable_chamfer", CABLE_DIA / 2.0 + 2.0, CABLE_DIA / 2.0, -0.5, 2.0), 'DIFFERENCE')
# Triangulate the loft before the badge is unioned on: the badge cuts a curved outline
# into the long side quads, and triangulating that afterwards left a 0.07 mm sliver
# running from the foot to the badge in the STL.
triangulate_mesh(body)

# ------------------------------------------------------------------ logo badge (body)
# On the reference the logo sits on the body, below the seam -- not on the metal hood.
# It is a partial loft that follows the oval surface: outer face 0,7 mm proud, inner face
# 1,5 mm sunk into the wall, with real end caps. No intersect boolean on a surface-parallel
# shell (that is what broke the cap earlier). Letters are left out: not printable at 0.4 mm.
def oval_arc(w, d, t0, t1, seg):
    hw, hd = w / 2.0, d / 2.0
    e = 2.0 / OVAL_N
    pts = []
    for i in range(seg + 1):
        t = t0 + (t1 - t0) * i / seg
        c, s = math.cos(t), math.sin(t)
        pts.append((hw * math.copysign(abs(c) ** e, c),
                    hd * math.copysign(abs(s) ** e, s)))
    return pts


# the printed BIC logo is ~0.53 body-width wide: on the ellipse that means wrapping from
# the left flank (203 deg) across the front centre (274 deg), giving a 27.8 mm projected
# width = 0.50 W with the centre at -0.21 W, like the reference
BADGE_T0, BADGE_T1 = math.radians(203.0), math.radians(274.0)
BADGE_OUT, BADGE_IN = 0.7, 1.5
BADGE_SW = (BODY_W - 1.6) + 1.6 * (0.5 * (BADGE_Z0 + BADGE_Z1) - FOOT) / (BODY_H - FOOT)
BADGE_SD = (BODY_D - 1.6) + 1.6 * (0.5 * (BADGE_Z0 + BADGE_Z1) - FOOT) / (BODY_H - FOOT)
# the pad is a patch whose outline is an oval on the curved wall: every z-slice gets an arc
# whose angular half-width follows an ellipse, so the badge reads as an oval, not a band
BADGE_TC = 0.5 * (BADGE_T0 + BADGE_T1)
BADGE_HA = 0.5 * (BADGE_T1 - BADGE_T0)
BADGE_ZC = 0.5 * (BADGE_Z0 + BADGE_Z1)
BADGE_HZ = 0.5 * (BADGE_Z1 - BADGE_Z0)
badge_rings = []
for i in range(13):
    z = BADGE_ZC - BADGE_HZ + 2.0 * BADGE_HZ * i / 12.0
    f = 1.0 - ((z - BADGE_ZC) / BADGE_HZ) ** 2
    ha = BADGE_HA * max(0.18, math.sqrt(max(0.0, f)))
    badge_rings.append((
        oval_arc(BADGE_SW + 2 * BADGE_OUT, BADGE_SD + 2 * BADGE_OUT,
                 BADGE_TC - ha, BADGE_TC + ha, 18)
        + oval_arc(BADGE_SW - 2 * BADGE_IN, BADGE_SD - 2 * BADGE_IN,
                   BADGE_TC + ha, BADGE_TC - ha, 18), z))
boolop(body, loft("badge", badge_rings), 'UNION')

# ---------------------------------------------------------------- head (stamped hood)
# bottom lip sits proud of the body (the crimped seam of the metal shell), the middle is
# nearly flush, the top edge is rolled out again
# The metal is a thin shell that sits just inside the body's top edge (the BIC seam
# is a thin line, not a proud crimped flange), then tapers and rolls over towards the
# top. The old +0.8 mm flange all round read as a Clipper cap.
head = loft("E27Head", [(oval_section(HEAD_W + 0.2, HEAD_D + 0.2, HEAD_R), HEAD_Z0),
                        (oval_section(HEAD_W + 0.2, HEAD_D + 0.2, HEAD_R), HEAD_Z0 + 3.0),
                        (oval_section(69.4, 41.6, HEAD_R - 0.2), HEAD_Z0 + 10.0),
                        (oval_section(67.0, 40.0, HEAD_R - 1.0), HEAD_Z0 + 20.0),
                        (oval_section(64.0, 38.4, HEAD_R - 1.8), HEAD_H)])
head.data.materials.append(hood_mat)
head.data.materials.append(wheel_mat)
head.data.materials.append(hub_mat)


# The wheel is set into the LOCAL FLOOR of the recess, not into a deep bore. The recess
# floor is deepened only in a disc around the drum, from 1.2 to 3.0 mm below the outer
# surface. That floor is behind the drum's face (-19.05) everywhere, so every point of the
# wheel face is free; outside the disc the shallow 1.2 mm floor stays as it is. The disc
# (R8.55) stops at x = 5.85, inside the 1.2 mm border, so the border is not cut either.
# BIC wheel cradle: an open-topped U that hugs the drum instead of the Clipper's wide
# stamped panel. The 1.2 mm rim follows the wheel; the sides run up to the cap's top
# face, so the opening is open at the top exactly like the photo's wheel bracket. The
# floor reaches 0.1 mm outside the local deepening so the two cutter walls never coincide.
PANEL_DEPTH = 1.2
RIM_WIDTH = 1.2     # the border is the same width on all four sides
RIM_DEPTH = 0.9     # and sits 0.3 mm proud of the local floor, like a stamped edge
PANEL_TOP = WHEEL_WIN_TOP + 0.6   # cutter pokes out of the cap so no coplanar top face
WIN_CX, WIN_CZ = WHEEL_X, WHEEL_Z
LOCAL_R = WHEEL_R + 0.15          # 8.65: 0.15 mm clear of the drum at the opening
FLOOR_R = LOCAL_R + 0.20          # 8.85: leaves a 0.2 mm floor strip, no coincident wall
PANEL_R = FLOOR_R + RIM_WIDTH     # 10.05: outer edge of the 1.2 mm rim


HEAD_FRONT_W, HEAD_FRONT_D = 66.35, 39.65  # hood section at the wheel's z = 182.4


def oval_surface(x):
    """Front surface of the hood at the wheel's height, as a superellipse (see OVAL_N)."""
    a = HEAD_FRONT_W / 2.0
    b = HEAD_FRONT_D / 2.0
    return -b * (max(0.0, 1.0 - (abs(x) / a) ** OVAL_N)) ** (1.0 / OVAL_N)


panel_cut = slant_prism_y(
    "side_panel", u_outline(WIN_CX, WIN_CZ, PANEL_R, PANEL_TOP),
    -HEAD_D / 2.0 - 2.0, lambda x: oval_surface(x) + RIM_DEPTH)
floor_cut = slant_prism_y(
    "panel_floor", u_outline(WIN_CX, WIN_CZ, FLOOR_R, PANEL_TOP + 0.3),
    -HEAD_D / 2.0 - 2.0, lambda x: oval_surface(x) + PANEL_DEPTH)
# Local deepening of the incave floor around the wheel. It follows the same oval as the
# panel floor but 3.0 mm deep instead of 1.2, so the step between both floors is 1.8 mm
# all round and the cut meets the floor at a steep angle. A flat back plane instead would
# graze the curved floor where the two depths cross (29 non-manifold edges). At 3.0 mm the
# floor is behind the drum's face (-19.05) everywhere, and the U (R8.55, 0.05 clearance)
# keeps the whole wheel free. Its left edge is x 5.85, inside the 1.2 mm border.
# The local deepening is a U too, not a disc: a round cutter met the cap's top face
# tangentially at z=187 and left three open edges. Nested U's give parallel vertical
# walls at the top edge. The cuts stay separate: unioning the three levels made the
# cutter itself non-manifold (11 edges) and the head far worse.
LOCAL_FLOOR_DEPTH = 3.0
local_floor = slant_prism_y(
    "wheel_floor", u_outline(WIN_CX, WIN_CZ, LOCAL_R, PANEL_TOP + 0.15),
    -HEAD_D / 2.0 - 2.0, lambda x: oval_surface(x) + LOCAL_FLOOR_DEPTH)
boolop(panel_cut, floor_cut, 'UNION')
boolop(head, panel_cut, 'DIFFERENCE')
boolop(head, local_floor, 'DIFFERENCE')

# the spark wheel: a fine-knurled steel drum on a FRONT-TO-BACK axle (turned 90 deg),
# so its round face with the rim of teeth shows at the front, as on the BIC photos.
wheel = prism("Sparkwheel", toothed(WHEEL_R, WHEEL_R - WHEEL_TOOTH, WHEEL_TEETH, 4),
              -WHEEL_W / 2.0, WHEEL_W / 2.0)
wheel.data.transform(Matrix.Rotation(math.radians(90.0), 4, 'X'))
move(wheel, dx=WHEEL_X, dy=WHEEL_Y, dz=WHEEL_Z)
wheel.data.materials.append(hood_mat)
wheel.data.materials.append(wheel_mat)
for p in wheel.data.polygons:
    p.material_index = 1
boolop(head, wheel, 'UNION')

# the axle runs back through the drum and into the cap; its front tip is the small
# dark hub you see in the middle of the wheel on the photos
axle = cylinder("wheel_axle", WHEEL_AXLE_R, -3.0, 12.0, 40)
axle.data.transform(Matrix.Rotation(math.radians(90.0), 4, 'X'))
move(axle, dx=WHEEL_X, dz=WHEEL_Z)
axle.data.materials.append(hood_mat)
axle.data.materials.append(wheel_mat)
for p in axle.data.polygons:
    p.material_index = 1
boolop(head, axle, 'UNION')

# the front of the wheel carries the pressed hub and the concentric ring of the real part
FACE_Y = WHEEL_Y - WHEEL_W / 2.0     # -18.25
hub = cylinder("wheel_hub", 3.2, -FACE_Y + 0.10, -FACE_Y + 0.65, 48)
hub.data.transform(Matrix.Rotation(math.radians(90.0), 4, 'X'))
move(hub, dx=WHEEL_X, dz=WHEEL_Z)
hub.data.materials.append(hood_mat)
hub.data.materials.append(wheel_mat)
for p in hub.data.polygons:
    p.material_index = 1
boolop(head, hub, 'UNION')

ring_pts = ([(6.9 * math.cos(2 * math.pi * i / 72), 6.9 * math.sin(2 * math.pi * i / 72))
             for i in range(72)]
            + [(6.2 * math.cos(-2 * math.pi * i / 72), 6.2 * math.sin(-2 * math.pi * i / 72))
               for i in range(72)])
ring = prism("wheel_ring", ring_pts, -FACE_Y + 0.10, -FACE_Y + 0.35)
ring.data.transform(Matrix.Rotation(math.radians(90.0), 4, 'X'))
move(ring, dx=WHEEL_X, dz=WHEEL_Z)
ring.data.materials.append(hood_mat)
ring.data.materials.append(wheel_mat)
for p in ring.data.polygons:
    p.material_index = 1
boolop(head, ring, 'UNION')

# the small flame window sits low in the metal panel, just above the seam, as on the photo
boolop(head, box("flame_slot", -8.0, -3.0, -HEAD_D / 2.0 - 1.0, -HEAD_D / 2.0 + 1.0,
                 HEAD_Z0 + 1.8, HEAD_Z0 + 4.8), 'DIFFERENCE')

# solid socket floor, threaded bore, mouth chamfer -- all on the shifted socket axis
boolop(head, move(cylinder("bore", BORE_D / 2.0, BORE_FLOOR, HEAD_H + 2.0), dx=BORE_X),
       'DIFFERENCE')
boolop(head, move(cone("mouth", BORE_D / 2.0,
                       BORE_D / 2.0 + MOUTH_CHAMFER, HEAD_H - MOUTH_CHAMFER, HEAD_H + 1.0),
                  dx=BORE_X), 'DIFFERENCE')

coil = thread_coil("thread", r_crest=THREAD_CREST_D / 2.0, r_bury=BORE_D / 2.0 + 0.35,
                   w_root=2.5, w_crest=1.0, pitch=THREAD_PITCH, turns=THREAD_TURNS)
zmin = min(v.co.z for v in coil.data.vertices) / MM
move(coil, dx=BORE_X, dz=THREAD_START - zmin)
boolop(head, coil, 'UNION')

# wire ways
boolop(head, move(cylinder("wire_tip", TIP_WIRE / 2.0, HEAD_Z0 - 0.5, BORE_FLOOR + 0.5, 40),
                  dx=BORE_X), 'DIFFERENCE')
boolop(head, move(cylinder("tip_recess", 5.0, HEAD_Z0 - 0.5, HEAD_Z0 + 2.5, 40),
                  dx=BORE_X), 'DIFFERENCE')
boolop(head, move(cylinder("wire_shell", SHELL_WIRE / 2.0, HEAD_Z0 - 0.5, BORE_FLOOR + 0.5, 40),
                  dx=BORE_X, dy=SHELL_WIRE_Y), 'DIFFERENCE')
boolop(head, move(box("wire_channel", -2.2, 2.2, SHELL_WIRE_Y - 2.2, BORE_D / 2.0 + 0.25,
                      BORE_FLOOR, BORE_FLOOR + 1.0), dx=BORE_X), 'DIFFERENCE')

# ---------------------------------------------------------------- gas lever (separate part)
# a 2 mm shell segment hugging the front-right corner of the hood, from the seam up to
# 62 % of the hood height - the big red lever of the photo
# The photo's button is a two-tier moulding: a slightly inset lower block and an
# overhanging top plate with a raised lip and fine grip ribs. The upper rings below
# build that plate; the teeth are real geometry (0.35 mm deep, 96 around the rim).
UP_X = HEAD_W + 0.8 + 2 * LEVER_T
UP_Y = HEAD_D + 0.8 + 2 * LEVER_T
def lever_section(w, d):
    return oval_section(w, d, seg=LEVER_SEG)
# 1.0 mm radial lip in x; only 0.5 mm in y, otherwise the plate would come in front of
# the wheel drum at x=15. The smooth plate wall runs up to the rim; the teeth sit only
# along the top edge, as on the photo, so the plate's lower edge stays a clean lip.
PLATE_X, PLATE_Y = UP_X + 2 * LEVER_LIP, UP_Y + LEVER_LIP
lever_outer = loft("E27Lever", [
    (lever_section(HEAD_W + 0.8 + 0.7, HEAD_D + 0.8 + 0.7), LEVER_Z0),
    (lever_section(UP_X, UP_Y), LEVER_Z0 + 0.9),
    (lever_section(UP_X, UP_Y), LEVER_PLATE_Z0),
    (lever_section(PLATE_X, PLATE_Y), LEVER_PLATE_Z0 + 0.4),
    (lever_section(PLATE_X, PLATE_Y), LEVER_Z1 - 1.1),
    (lever_section(PLATE_X, PLATE_Y), LEVER_Z1 - 0.4),
    (lever_section(PLATE_X - 0.2, PLATE_Y - 0.2), LEVER_Z1 - 0.2),
    (lever_section(PLATE_X - 0.4, PLATE_Y - 0.4), LEVER_Z1)])
# Subtract a plain oval envelope of the head, not the head itself: the head carries a
# bore and a wheel, and subtracting that open shape left the lever's top cap spanning
# the E27 bore (a solid red disc down the socket). The envelope gives the clip-on part
# a clean 0.2 mm clearance all round and a real hole for the head.
lever_core = prism("lever_core", oval_section(HEAD_W + 0.4, HEAD_D + 0.4, seg=LEVER_SEG),
                   HEAD_Z0 - 1.0, HEAD_H + 1.0)
boolop(lever_outer, lever_core, 'DIFFERENCE')
# Only the front-left quadrant is cut away: the right flank stays as before, and the
# back keeps the full width. That makes the red button continuous in the rear view, like
# the wide BIC paddle, instead of a short tab that stops halfway round.
boolop(lever_outer, box("lever_cut_frontleft", -200.0, LEVER_X_MIN, -200.0, 0.5,
                        0.0, 400.0), 'DIFFERENCE')
# trim the back band's left tip at x = -34.5, just inside the head's widest point, so
# it stays hidden behind the metal hood in the front view while still covering the back
boolop(lever_outer, box("lever_cut_left", -200.0, -(HEAD_W / 2.0 - 1.1), -30.0, 30.0,
                        159.0, 174.5), 'DIFFERENCE')

# The wheel is entirely above the lever now -- no bite: the lever's top edge at 173.2 is
# the flat lip that sits 0.2 mm under the drum's underside (173.4), as on the photo.

# the top plate carries the photo's oval thumb pad with a small centre dimple; the lower
# block gets the fine mould seam. All are shallow enough to stay printable.
# 1.0 mm high raised rim around the pad, as on the photo (was only 0.35 mm)
pad = prism("lever_pad", oval_section(1.6, 3.4, seg=64), 172.4, 173.7)
move(pad, dx=36.6, dy=-4.0)
boolop(lever_outer, pad, 'DIFFERENCE')
dot = cylinder("lever_dot", 0.25, 172.05, 172.75, 40)
move(dot, dx=36.6, dy=-4.0)
boolop(lever_outer, dot, 'DIFFERENCE')
# Seven fine grip grooves on the visible right cheek of the top plate, clear of the wheel
# bite so no sliver can form on the bite's cylindrical face.
for i in range(7):
    gx = 32.6 + i * 0.72
    gy = -(PLATE_Y / 2.0) * (max(0.0, 1.0 - (gx / (PLATE_X / 2.0)) ** OVAL_N)) ** (1.0 / OVAL_N)
    rib = cylinder("lever_rib", 0.18, 169.8, 172.8, 24)
    move(rib, dx=gx, dy=gy)
    boolop(lever_outer, rib, 'DIFFERENCE')
# BIC button instead of the Clipper band: keep the button's height, top plate, pad and
# grip ribs, but cut everything left of x = 7 away, so the wide right-front BIC button
# remains (the reference's red button is 0.43 W wide, not a narrow tab).
boolop(lever_outer, box("lever_cut_band", -200.0, 7.0, -200.0, 200.0, 159.0, 174.5),
       'DIFFERENCE')
# and only the front half remains: the BIC button is a wide block on the right-front,
# not a band running across the whole depth (which showed as a red side band).
boolop(lever_outer, box("lever_cut_backside", -200.0, 200.0, -2.0, 200.0, 159.0, 174.5),
       'DIFFERENCE')

# ---------------------------------------------------------------- fit test ring
ring_poly = [(RING_R * math.cos(2.0 * math.pi * (i + 0.5) / RING_SIDES),
              RING_R * math.sin(2.0 * math.pi * (i + 0.5) / RING_SIDES))
             for i in range(RING_SIDES)]
ring = prism("E27FitRing", ring_poly, 0.0, RING_H)
# one closed cutter with both mouths chamfered: separate cutters that touch the bore wall
# exactly produced non-manifold edges in the EXACT solver
boolop(ring, loft("ring_bore", [(disk(BORE_D / 2.0 + RING_CHAMFER), -1.0),
                                (disk(BORE_D / 2.0), RING_CHAMFER),
                                (disk(BORE_D / 2.0), RING_H - RING_CHAMFER),
                                (disk(BORE_D / 2.0 + RING_CHAMFER), RING_H),
                                (disk(BORE_D / 2.0 + RING_CHAMFER), RING_H + 1.0)]),
       'DIFFERENCE')

ring_coil = thread_coil("ring_thread", r_crest=THREAD_CREST_D / 2.0, r_bury=BORE_D / 2.0 + 0.35,
                        w_root=2.5, w_crest=1.0, pitch=THREAD_PITCH, turns=4.2)
zmin = min(v.co.z for v in ring_coil.data.vertices) / MM
move(ring_coil, dz=1.6 - zmin)
boolop(ring, ring_coil, 'UNION')

# ---------------------------------------------------------------- finish
clean_mesh(body)
clean_mesh(head, dist=6.0e-5)
clean_mesh(ring)
clean_mesh(lever_outer)
# Triangulate the lever's own loft before the STL writer sees it: the plate step at
# z = 170.9 leaves a 0.03 mm sliver quad on the oval's flank, and the writer's fan
# triangulation turned that into a zero-area pair that came back as four open edges.
triangulate_mesh(lever_outer)
# same for the head: the new hub/ring n-gons fan-triangulate into slivers on export
triangulate_mesh(head)
print("  cleanup -> body %d, head %d, ring %d, lever %d non-manifold"
      % (nonmanifold(body), nonmanifold(head), nonmanifold(ring), nonmanifold(lever_outer)))
for _ob in (body, head, ring, lever_outer):
    if nonmanifold(_ob):
        diagnose(_ob)

assign(body, body_mat)
assign(ring, hood_mat)
assign(lever_outer, lever_mat)
smooth(body, 35)
smooth(head, 30)
smooth(ring, 30)
smooth(lever_outer, 35)

os.makedirs(STL_DIR, exist_ok=True)
t_body = write_stl(body, os.path.join(STL_DIR, "bic_lighter_E27_body.stl"))
t_head = write_stl(head, os.path.join(STL_DIR, "bic_lighter_E27_head.stl"))
t_lever = write_stl(lever_outer, os.path.join(STL_DIR, "bic_lighter_E27_lever.stl"))
t_ring = write_stl(ring, os.path.join(STL_DIR, "bic_lighter_E27_fit_ring.stl"))


def mesh_health(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bad = sum(1 for e in bm.edges if not e.is_manifold)
    loose = sum(1 for v in bm.verts if not v.link_faces)
    faces = len(bm.faces)
    bm.free()
    return bad, loose, faces


print("BUILD_REPORT")
print("  body bbox mm:", [round(v, 2) for v in bbox(body)], "tris", t_body)
print("  head bbox mm:", [round(v, 2) for v in bbox(head)], "tris", t_head)
print("  lever bbox mm:", [round(v, 2) for v in bbox(lever_outer)], "tris", t_lever)
print("  ring bbox mm:", [round(v, 2) for v in bbox(ring)], "tris", t_ring)
print("  body non-manifold/loose/faces:", mesh_health(body))
print("  head non-manifold/loose/faces:", mesh_health(head))
print("  lever non-manifold/loose/faces:", mesh_health(lever_outer))
print("  ring non-manifold/loose/faces:", mesh_health(ring))
print("  bore root dia %.2f  crest dia %.2f  pitch %.3f  turns %d"
      % (BORE_D, THREAD_CREST_D, THREAD_PITCH, THREAD_TURNS))

band = []
for v in head.data.vertices:
    z = v.co.z / MM
    r = math.hypot(v.co.x / MM - BORE_X, v.co.y / MM)
    if THREAD_START + 4 < z < THREAD_START + 12 and 11.0 < r < 14.5:
        band.append(r)
print("  socket axis x %+.1f mm (%.3f W left of centre)" % (BORE_X, -BORE_X / BODY_W))
crown = [v for v in head.data.vertices if v.co.z / MM > HEAD_H - 1.0]
print("  wheel dia %.2f  width %.2f  axle along x at x %+.1f, y %.1f, z %.1f"
      % (2 * WHEEL_R, WHEEL_W, WHEEL_X, WHEEL_Y, WHEEL_Z))
print("  wheel top %.2f = %.1f mm above the cap; underside %.2f = %.1f mm above the lever lip"
      % (WHEEL_Z + WHEEL_R, WHEEL_Z + WHEEL_R - HEAD_H, WHEEL_Z - WHEEL_R,
         WHEEL_Z - WHEEL_R - LEVER_Z1))
if crown:
    print("  above-cap vertices %d, x %.2f .. %.2f, y %.2f .. %.2f, zmax %.2f"
          % (len(crown), min(v.co.x / MM for v in crown), max(v.co.x / MM for v in crown),
             min(v.co.y / MM for v in crown), max(v.co.y / MM for v in crown),
             max(v.co.z / MM for v in crown)))
else:
    print("  !! nothing above the cap -- the wheel is missing")
lw = [v.co.x / MM for v in lever_outer.data.vertices]
print("  lever bbox x %.2f .. %.2f, z %.1f .. %.1f; front band %.2f wide; plate %.1f..%.1f, "
      "lip %.1f x / %.1f y, 7 grooves 0.36 wide / 0.18 deep at 0.72 pitch, pad + dimple"
      % (min(lw), max(lw), LEVER_Z0, LEVER_Z1, max(lw) - 7.0,
         LEVER_PLATE_Z0, LEVER_Z1, LEVER_LIP, LEVER_LIP / 2.0))
print("  thread band 133-146 mm: r %.2f .. %.2f mm  -> dia %.2f .. %.2f"
      % (min(band), max(band), 2 * min(band), 2 * max(band)))

W = BODY_W
print("  ratios  body h/w %.3f   hood/w %.3f   total/w %.3f   wheel above hood %.1f mm"
      % (BODY_H / W, (HEAD_H - HEAD_Z0) / W, (WHEEL_Z + WHEEL_R) / W,
         (WHEEL_Z + WHEEL_R) - HEAD_H))
print("  bore check: root %.2f, crest %.2f, keep-out %.2f -> metal at the wall %.2f mm"
      % (BORE_D, THREAD_CREST_D, 2 * SOCKET_KEEPOUT_R,
         SOCKET_KEEPOUT_R - BORE_D / 2.0))

# park loose parts beside the lamp for previews (does not affect the STLs)
ring.location = (110.0 * MM, 0.0, 0.0)
lever_outer.location = (0.0, 0.0, 0.0)
