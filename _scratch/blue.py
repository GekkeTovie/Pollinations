import bpy
bpy.ops.wm.open_mainfile(filepath="C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/bic_lighter_E27.blend")
sc = bpy.context.scene
cam = sc.camera
cam.location = (0.0, -0.55, 0.115)
cam.rotation_euler = (1.5708, 0.0, 0.0)
cam.data.lens = 65.0
head = bpy.data.objects['E27Head']
mat = bpy.data.materials.new("Blue"); mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.0, 0.1, 1.0, 1.0)
head.data.materials.clear(); head.data.materials.append(mat)
for p in head.data.polygons: p.material_index = 0
sc.render.resolution_x = 900; sc.render.resolution_y = 900; sc.render.resolution_percentage = 50
sc.render.filepath = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/_scratch/front_blue.png"
bpy.ops.render.render(write_still=True)
print("DONE")
