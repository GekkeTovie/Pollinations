import bpy, numpy as np
R = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/bic-lamp/renders/"
for name, box in (("02_front", (250, 230, 660, 500)), ("07_ref_front", (250, 230, 660, 500))):
    img = bpy.data.images.load(R + name + ".png")
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    a = a[::-1]
    x0, y0, x1, y1 = box
    c = np.repeat(np.repeat(a[y0:y1, x0:x1], 3, axis=0), 3, axis=1)
    out = bpy.data.images.new("crop_" + name, c.shape[1], c.shape[0], alpha=True)
    out.pixels = c[::-1].ravel().tolist()
    out.filepath_raw = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/_scratch/crop_" + name + ".png"
    out.file_format = "PNG"
    out.save()
    print("CROP", name)
