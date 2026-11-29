"""Presentation renders, orthographic elevations for the photo comparison, and the .blend."""

import base64
import math
import os

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "build_lamp.py")
RENDERS = os.path.join(HERE, "renders")
os.makedirs(RENDERS, exist_ok=True)

ns = {"__name__": "__build__", "__file__": SRC}
exec(compile(open(SRC, encoding="utf-8").read(), SRC, "exec"), ns)

MM = ns["MM"]
linear = ns["_linear"]
smooth = ns["smooth"]

scene = bpy.context.scene
body = bpy.data.objects["LighterBody"]
head = bpy.data.objects["E27Head"]
ring = bpy.data.objects["E27FitRing"]
lever = bpy.data.objects["E27Lever"]

BODY_TOP = ns["BODY_H"] * MM


# ------------------------------------------------------------------ materials
def make_mat(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    c = linear(color)
    b.inputs["Base Color"].default_value = c
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if emission:
        b.inputs["Emission Color"].default_value = linear(emission)
        b.inputs["Emission Strength"].default_value = strength
    m.diffuse_color = c
    return m


steel = make_mat("HoodSteel", "#c3c6cb", metallic=1.0, roughness=0.30)
wheel_steel = make_mat("WheelSteel", "#7f8388", metallic=0.9, roughness=0.38)
hub_dark = make_mat("WheelHub", "#232427", metallic=0.4, roughness=0.50)
blue = make_mat("BodyBlue", "#74bade", roughness=0.80)
red = make_mat("LeverRed", "#b6302a", roughness=0.34)
cap_mat = make_mat("BulbCap", "#b6b9be", metallic=1.0, roughness=0.32)
neck_mat = make_mat("BulbNeck", "#e7e7e4", roughness=0.5)
glass_mat = make_mat("BulbGlass", "#fff4e2", roughness=0.28,
                     emission="#ffd9a2", strength=1.1)
floor_mat = make_mat("Floor", "#c9cbcf", roughness=0.9)

body.data.materials[0] = blue
head.data.materials[0] = steel
head.data.materials[1] = wheel_steel
if len(head.data.materials) > 2:
    head.data.materials[2] = hub_dark
ring.data.materials[0] = steel
lever.data.materials[0] = red


# ------------------------------------------------------------------ bulb proxy
cap = ns["cylinder"]("BulbCap", 13.1, 0.0, 20.0, 72)
neck = ns["cylinder"]("BulbNeck", 12.6, 19.0, 25.0, 72)

bpy.ops.mesh.primitive_uv_sphere_add(segments=72, ring_count=36, radius=0.030, location=(0, 0, 0))
glass = bpy.context.active_object
glass.name = "BulbGlass"
glass.data.transform(Matrix.Translation((0.0, 0.0, 0.054)))

for ob, mat in ((cap, cap_mat), (neck, neck_mat), (glass, glass_mat)):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    smooth(ob, 40)

BULB = [cap, neck, glass]
BULB_Z = ns["BORE_FLOOR"] * MM


# ------------------------------------------------------------------ studio
bpy.ops.mesh.primitive_plane_add(size=1.8, location=(0, 0, -0.0002))
floor = bpy.context.active_object
floor.name = "Floor"
floor.data.materials.append(floor_mat)

world = scene.world or bpy.data.worlds.new("Studio")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.44, 0.46, 0.50, 1.0)
bg.inputs["Strength"].default_value = 0.6


def add_sun(name, energy, rot, angle=8.0):
    d = bpy.data.lights.new(name, 'SUN')
    d.energy = energy
    d.angle = math.radians(angle)
    o = bpy.data.objects.new(name, d)
    scene.collection.objects.link(o)
    o.rotation_euler = [math.radians(a) for a in rot]
    return o


add_sun("Key", 2.8, (52, 0, 38))
add_sun("Fill", 0.9, (66, 0, -118))
add_sun("Rim", 1.6, (72, 0, 196))
add_sun("TopFill", 2.0, (6, 0, 0))
# front fill: without it the red lever below the wheel sits in the wheel's shadow
add_sun("FrontFill", 1.3, (85, 0, 0))

cam_data = bpy.data.cameras.new("Cam")
cam_data.sensor_width = 36.0
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.render.resolution_x = 900
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"


# ------------------------------------------------------------------ helpers
ALL = [body, head, ring, lever] + BULB


def only(objs):
    keep = {o.name for o in objs}
    for o in ALL:
        o.hide_render = o.name not in keep


def bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def place_camera(objs, direction, lens=60.0, margin=1.18, target=None):
    lo, hi = bounds(objs)
    center = Vector(target) if target else (lo + hi) / 2.0
    extent = max(hi - lo)
    fov = 2.0 * math.atan(18.0 / lens)
    dist = (extent * 0.5) / math.tan(fov * 0.5) * margin
    d = Vector(direction).normalized()
    cam.location = center + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = lens
    cam_data.type = 'PERSP'
    cam_data.clip_start = 0.005
    cam_data.clip_end = 20.0


def shoot(name, objs, direction, lens=60.0, margin=1.18, target=None):
    place_camera(objs, direction, lens, margin, target)
    path = os.path.join(RENDERS, name + ".png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)
    return path


ORTHO_SCALE = 205.0  # mm covered vertically, same for front and side (192 mm model)


def light_card(name, loc, rot, size=1.3, strength=1.2):
    """Bright card that shows up in the chrome but never in the frame."""
    bpy.ops.mesh.primitive_plane_add(size=size, location=loc,
                                     rotation=[math.radians(a) for a in rot])
    o = bpy.context.active_object
    o.name = name
    m = make_mat(name + "Mat", "#ffffff", roughness=0.9, emission="#ffffff",
                 strength=strength)
    o.data.materials.append(m)
    o.visible_camera = False
    return o


def ortho_shot(name, direction):
    """Clean elevation with an exact alpha silhouette, at a fixed mm-per-pixel scale."""
    old_col = tuple(bg.inputs["Color"].default_value)
    old_str = bg.inputs["Strength"].default_value
    bg.inputs["Color"].default_value = (0.60, 0.62, 0.66, 1.0)
    bg.inputs["Strength"].default_value = 0.45
    # a mirror in a uniform environment shows no shape at all; for the elevation the
    # metal is made semi-matte so recesses, seams and the badge actually read
    steel_bsdf = next(n for n in steel.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    old_metal = steel_bsdf.inputs["Metallic"].default_value
    old_rough = steel_bsdf.inputs["Roughness"].default_value
    steel_bsdf.inputs["Metallic"].default_value = 0.45
    steel_bsdf.inputs["Roughness"].default_value = 0.42
    cards = [light_card("CardFront", (0, -0.42, 0.09), (90, 0, 0), strength=1.35),
             light_card("CardTop", (0, 0, 0.42), (180, 0, 0), strength=1.1),
             light_card("CardSide", (0.55, 0, 0.09), (90, 0, 90), strength=0.7)]
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 1300
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = ORTHO_SCALE * MM
    lo, hi = bounds([body, head, lever])
    center = Vector((0.0, 0.0, (lo.z + hi.z) / 2.0))
    d = Vector(direction).normalized()
    cam.location = center + d * 0.7
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam_data.clip_start = 0.01
    cam_data.clip_end = 5.0
    path = os.path.join(RENDERS, name + ".png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    cam_data.type = 'PERSP'
    for c in cards:
        bpy.data.objects.remove(c, do_unlink=True)
    bg.inputs["Color"].default_value = old_col
    bg.inputs["Strength"].default_value = old_str
    steel_bsdf.inputs["Metallic"].default_value = old_metal
    steel_bsdf.inputs["Roughness"].default_value = old_rough
    floor.hide_render = False
    return path


def alpha_shot(name, direction, lens=100.0, margin=1.10):
    """Transparent perspective render at the photo's 3/4 angle, no bulb."""
    floor.hide_render = True
    old_col = tuple(bg.inputs["Color"].default_value)
    old_str = bg.inputs["Strength"].default_value
    # the photo's body has a clear lit/shadow side; the studio world alone flattens it
    bg.inputs["Strength"].default_value = 0.34
    old_exp = scene.view_settings.exposure
    scene.view_settings.exposure = -0.20
    steel_bsdf = next(n for n in steel.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    old_metal = steel_bsdf.inputs["Metallic"].default_value
    old_rough = steel_bsdf.inputs["Roughness"].default_value
    cards = []
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = 1100
    scene.render.resolution_y = 1100
    only([body, head, lever])
    place_camera([body, head, lever], direction, lens, margin)
    path = os.path.join(RENDERS, name + ".png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    for c in cards:
        bpy.data.objects.remove(c, do_unlink=True)
    bg.inputs["Color"].default_value = old_col
    bg.inputs["Strength"].default_value = old_str
    scene.view_settings.exposure = old_exp
    steel_bsdf.inputs["Metallic"].default_value = old_metal
    steel_bsdf.inputs["Roughness"].default_value = old_rough
    floor.hide_render = False
    return path


# ------------------------------------------------------------------ shots
def assemble():
    body.location = (0, 0, 0)
    head.location = (0, 0, 0)
    ring.location = (0.095, 0, 0)
    lever.location = (0, 0, 0)
    for o in BULB:
        o.location = (ns["BORE_X"] * MM, 0, BULB_Z)


assemble()
only([body, head, lever] + BULB)
shoot("01_hero", [body, head, lever] + BULB, (0.78, -1.0, 0.34), lens=62, margin=1.10)
shoot("02_front", [body, head, lever] + BULB, (0.0, -1.0, 0.12), lens=85, margin=1.05)
shoot("03_side", [body, head, lever] + BULB, (1.0, 0.0, 0.12), lens=85, margin=1.05)
# rear view: the red paddle must read as one continuous band across the whole width
shoot("12_back", [body, head, lever] + BULB, (0.0, 1.0, 0.12), lens=85, margin=1.05)
# right 3/4: the wheel now sits above the red lever, opposite the socket
shoot("13_right34", [body, head, lever] + BULB, (0.88, -0.85, 0.34), lens=70, margin=1.10)

only([body, head, lever])
shoot("04_fitting", [head], (0.55, -0.60, 1.0), lens=80, margin=1.22,
      target=(ns["BORE_X"] * MM, 0, 172 * MM))

# fit ring on a bulb cap, standing on the floor
only([ring, cap, neck, glass])
for o in BULB:
    o.location = (0, 0, 0)
ring.location = (0, 0, 1.0 * MM)
shoot("05_fit_ring", [ring, cap], (0.50, -1.0, 0.26), lens=80, margin=1.42,
      target=(0, 0, 12 * MM))

# parts overview
only([body, head, ring, lever])
body.location = (-0.085, 0, 0)
head.location = (-0.010, 0, -ns["HEAD_Z0"] * MM)
ring.location = (0.055, 0, 0)
lever.location = (0.082, 0.010, 0)
shoot("06_parts", [body, head, ring, lever], (0.18, -1.0, 0.36), lens=58, margin=1.20)

# plan view from above: this is where the oval cross-section and the off-centre spark
# wheel are actually visible
assemble()
only([body, head, lever])
# high camera, little azimuth: the oval section and the wheel's offset stay measurable
# camera exactly in the x = 0 plane: the horizontal image axis is pure x, so the wheel's
# 3 mm offset towards the lever shows without any parallax shift
shoot("09_top", [head, lever], (0.0, -0.30, 1.00), lens=58, margin=1.12,
      target=(0, 0, ns["HEAD_H"] * MM * 0.90))

# scale-true elevations for the comparison with the reference photo
assemble()
only([body, head, lever])
ortho_shot("07_ref_front", (0.0, -1.0, 0.0))
ortho_shot("08_ref_side", (1.0, 0.0, 0.0))

# same 3/4 angle as the reference photo (front, slightly right and above)
assemble()
alpha_shot("11_compare_34", (0.22, -1.0, 0.12))

# cross-section / silhouette proof: the body from straight above, long lens = nearly
# orthographic, tight frame so the 56 x 33.6 mm ellipse fills the picture
only([body])
shoot("10_doorsnede", [body], (0.006, 0.0, 1.0), lens=200, margin=0.62,
      target=(0, 0, ns["BODY_H"] * MM * 0.5))

# ------------------------------------------------------------------ save blend
assemble()
only(ALL)
place_camera([body, head, lever] + BULB, (0.78, -1.0, 0.34), lens=62, margin=1.10)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "bic_lighter_E27.blend"))
print("SAVED_BLEND", os.path.join(HERE, "bic_lighter_E27.blend"))
print("RENDERS_DONE")
