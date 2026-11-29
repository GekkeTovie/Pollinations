import bpy
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
for ob in sc.objects:
    if ob.type == 'MESH':
        ob.hide_render = ob.name != 'E27Lever'
cam = sc.camera
print("CAM", tuple(round(v*1000, 1) for v in cam.location), "lens", cam.data.lens)
for ob in sc.objects:
    if ob.type == 'MESH' and not ob.hide_render:
        print("LEVER", ob.name, [m.name if m else None for m in ob.data.materials])
sc.render.resolution_x = 900
sc.render.resolution_y = 900
sc.render.resolution_percentage = 50
sc.render.filepath = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/_scratch/lever_only.png"
bpy.ops.render.render(write_still=True)
print("DONE")
