import bpy, sys, numpy as np
path = sys.argv[-1]
img = bpy.data.images.load(path)
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1]
rgb = px[..., :3]
for y in (40, 55, 70, 85, 100, 120):
    print("y=%d" % y)
    line = []
    for x in range(360, 481, 8):
        c = rgb[y, x]
        line.append("%d:(%.2f,%.2f,%.2f)" % (x, c[0], c[1], c[2]))
    print("   " + "  ".join(line))
