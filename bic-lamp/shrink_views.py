import os
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
for name in ("front", "right", "top", "persp"):
    src = os.path.join(HERE, "view_%s.png" % name)
    img = bpy.data.images.load(src)
    img.scale(700, 700)
    img.filepath_raw = os.path.join(HERE, "_scratch", "v_%s.png" % name)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    print("SHRUNK", name)
