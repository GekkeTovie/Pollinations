import bpy, numpy as np
P = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/"
img = bpy.data.images.load(P + ".cloud-attachments/bbe0f2baf4881e4d35865299af6edf04de9d82721d058e086c95ca48b4158924.webp")
w, h = img.size
a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]
x0, y0, x1, y1 = 330, 40, 530, 230
c = np.repeat(np.repeat(a[y0:y1, x0:x1], 5, axis=0), 5, axis=1)
out = bpy.data.images.new("crop_button", c.shape[1], c.shape[0], alpha=True)
out.pixels = c[::-1].ravel().tolist()
out.filepath_raw = P + "_scratch/ref_button.png"
out.file_format = "PNG"
out.save()
print("CROP", w, h, out.size[:])
