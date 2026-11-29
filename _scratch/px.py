import bpy, numpy as np
P = "C:/Users/TovieIT/.config/freebuff-desktop/local-projects/f41cd0fe-abdf-41a7-af40-b587d1fae4ef/"
for name, path in (("02", "bic-lamp/renders/02_front.png"), ("all", "_scratch/front_all.png"), ("blue", "_scratch/front_blue.png")):
    img = bpy.data.images.load(P + path)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]
    sc = w / 900.0
    print(name, w, h)
    for px, py in ((480, 398), (460, 398), (500, 398), (520, 398), (540, 398), (480, 370), (480, 420)):
        q = a[int(py*sc), int(px*sc)]
        print("  %d,%d  rgb %.3f %.3f %.3f" % (px, py, q[0], q[1], q[2]))
