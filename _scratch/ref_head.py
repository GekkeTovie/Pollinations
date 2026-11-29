"""Measure the reference photo's head and write enlarged crops for visual checks."""
import os
import sys

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHOTO = os.path.join(ROOT, ".cloud-attachments",
                     "bbe0f2baf4881e4d35865299af6edf04de9d82721d058e086c95ca48b4158924.webp")
FRONT = os.path.join(ROOT, "bic-lamp", "renders", "07_ref_front.png")
OUT = os.path.join(ROOT, "_scratch")


def load(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy()
    bpy.data.images.remove(img)
    return a


def save(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new("crop", width=w, height=h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1], dtype=np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    print("WROTE", path, w, "x", h)


def spans(mask, row):
    idx = np.nonzero(mask[row])[0]
    return (int(idx[0]), int(idx[-1])) if len(idx) else None


ph = load(PHOTO)
rgb = ph[..., :3]
h, w = rgb.shape[:2]
print("PHOTO", w, h)

# body width from the blue plastic
blue = ((rgb[..., 2] > rgb[..., 0] + 0.10) & (rgb[..., 1] > rgb[..., 0] + 0.04)
        & (rgb[..., 2] > 0.40))
rows = np.nonzero(blue.sum(1) > 40)[0]
cols = np.nonzero(blue.sum(0) > 40)[0]
W = cols[-1] - cols[0] + 1
CX = (cols[0] + cols[-1]) / 2.0
print("BLUE x %d..%d  W %.1f  cx %.1f" % (cols[0], cols[-1], W, CX))

# head region only, above the blue
top = rgb[0:rows[0] + 4]
dark = top.max(-1) < 0.30
red = (top[..., 0] > top[..., 1] + 0.12) & (top[..., 0] > top[..., 2] + 0.10) & (top[..., 0] > 0.25)
metal = ((top.max(-1) - top.min(-1) < 0.11) & (top.max(-1) > 0.34)
         & (top.max(-1) < 0.93))
for name, m in (("DARK", dark), ("RED", red), ("METAL", metal)):
    ys, xs = np.nonzero(m)
    if not len(xs):
        print(name, "none")
        continue
    print("%s bbox x %d..%d y %d..%d  w %.1f h %.1f px  (x-cx)/W %+.3f..%+.3f"
          % (name, xs.min(), xs.max(), ys.min(), ys.max(),
             xs.max() - xs.min() + 1, ys.max() - ys.min() + 1,
             (xs.min() - CX) / W, (xs.max() - CX) / W))
    print("   centre x %+.3f W  y %d  diameter/W %.3f"
          % (((xs.min() + xs.max()) / 2 - CX) / W, (ys.min() + ys.max()) // 2,
             (xs.max() - xs.min() + 1) / W))
    for yy in (30, 50, 70, 90, 110, 130, 140):
        if yy < top.shape[0]:
            s = spans(m, yy)
            if s:
                print("   row %3d: %d..%d  (%+.3f..%+.3f W)" % (yy, s[0], s[1],
                                                                (s[0] - CX) / W, (s[1] - CX) / W))

# metal silhouette per row around the head (right edge especially)
for yy in range(35, min(rows[0], 150), 10):
    s = spans(metal | dark | red, yy)
    if s:
        print("HEAD row %3d silhouette %d..%d (%+.3f..%+.3f W)"
              % (yy, s[0], s[1], (s[0] - CX) / W, (s[1] - CX) / W))

# crops 3x
crop = ph[10:170, 210:510]
crop = np.repeat(np.repeat(crop, 3, 0), 3, 1)
save(crop, os.path.join(OUT, "ref_head_x3.png"))

me = load(FRONT)
mh, mw = me.shape[:2]
crop2 = me[0:330, 250:800]
crop2 = np.repeat(np.repeat(crop2, 2, 0), 2, 1)
save(crop2, os.path.join(OUT, "model_head_x2.png"))
print("FRONT", mw, mh)
