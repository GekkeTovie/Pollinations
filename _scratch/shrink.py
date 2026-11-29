import bpy, os
D = os.path.join(os.getcwd(), "bic-lamp", "renders")
for name in sorted(os.listdir(D)):
    if not name.endswith(".png") or name.endswith("_small.png"):
        continue
    img = bpy.data.images.load(os.path.join(D, name))
    img.scale(620, 620)
    img.filepath_raw = os.path.join(os.getcwd(), "_scratch", "s_" + name)
    img.file_format = 'PNG'
    img.save()
    print("wrote", img.filepath_raw)
