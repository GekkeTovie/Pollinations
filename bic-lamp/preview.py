"""Render check views of the BIC lighter E27 holder (headless Blender)."""

import os
import math

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "build_lamp.py")
exec(compile(open(SRC, encoding="utf-8").read(), SRC, "exec"),
     {"__name__": "__build__", "__file__": SRC})

scene = bpy.context.scene
if scene.world is None:
    scene.world = bpy.data.worlds.new("W")
scene.world.color = (0.16, 0.16, 0.18)

objs = [o for o in scene.objects if o.type == "MESH"]
pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
center = (lo + hi) / 2.0
extent = max(hi - lo)

scene.render.engine = "BLENDER_WORKBENCH"
sh = scene.display.shading
sh.light = "STUDIO"
sh.color_type = "MATERIAL"
sh.show_cavity = True
sh.cavity_type = "BOTH"
sh.show_shadows = True
sh.show_object_outline = True
scene.render.resolution_x = 900
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = False

cam_data = bpy.data.cameras.new("CheckCam")
cam = bpy.data.objects.new("CheckCam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.clip_start = 0.0005
cam_data.clip_end = 50.0

views = [("front", Vector((0, -1, 0)), "ORTHO"),
         ("right", Vector((1, 0, 0)), "ORTHO"),
         ("top", Vector((0, 0, 1)), "ORTHO"),
         ("persp", Vector((1.0, -1.15, 0.55)).normalized(), "PERSP")]

for name, direction, kind in views:
    cam.location = center + direction * (extent * 2.6)
    if kind == "ORTHO":
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = extent * 1.18
        if name == "top":
            cam.rotation_euler = (0.0, 0.0, 0.0)
        else:
            cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    else:
        cam_data.type = "PERSP"
        cam_data.lens = 55.0
        cam_data.sensor_width = 36.0
        cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(HERE, "view_%s.png" % name)
    bpy.ops.render.render(write_still=True)

print("RENDER_DONE", scene.render.filepath)
