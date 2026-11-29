import bpy
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
cam = sc.camera
cam.location = (0.0, -0.55, 0.115)
cam.rotation_euler = (1.5708, 0.0, 0.0)
cam.data.lens = 65.0
sc.render.resolution_x = 900
sc.render.resolution_y = 900
sc.render.resolution_percentage = 50
P = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/_scratch/"
for tag, only_lever in (("all", False), ("lever", True)):
    for ob in sc.objects:
        if ob.type == 'MESH':
            ob.hide_render = only_lever and ob.name != 'E27Lever'
    sc.render.filepath = P + "front_" + tag + ".png"
    bpy.ops.render.render(write_still=True)
    print("R", tag)
print("DONE")
