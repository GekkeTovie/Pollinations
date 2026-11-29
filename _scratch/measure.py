import bpy, sys, numpy as np

path = sys.argv[-1]
img = bpy.data.images.load(path)
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1]   # row 0 = top
rgb = px[..., :3]
a = px[..., 3]

if a.min() < 0.5:
    mask = a > 0.5
    src = "alpha"
else:
    bg = rgb[2, 2]
    mask = np.linalg.norm(rgb - bg, axis=2) > 0.06
    src = "bg=%s" % (np.round(bg, 2).tolist())

rows = np.where(mask.any(axis=1))[0]
cols = np.where(mask.any(axis=0))[0]
r0, r1, c0, c1 = rows.min(), rows.max(), cols.min(), cols.max()
Wp, Hp = c1 - c0 + 1, r1 - r0 + 1

r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
mx = rgb.max(axis=2)
blue = mask & (b > r + 0.04) & (b > 0.35)
red = mask & (r > g + 0.12) & (r > b + 0.12)
dark = mask & (mx < 0.42) & ~red
metal = mask & ~blue & ~red & ~dark

def bbox(m):
    if not m.any():
        return None
    rr = np.where(m.any(axis=1))[0]; cc = np.where(m.any(axis=0))[0]
    return (cc.min(), cc.max(), rr.min(), rr.max())

print("MEASURE %s  %dx%d  mask=%s" % (path.split("\\")[-1], W, H, src))
print("  bbox x %d..%d (w %d)  y %d..%d (h %d)" % (c0, c1, Wp, r0, r1, Hp))
print("  total h/w = %.3f" % (Hp / Wp))
for name, m in (("blue", blue), ("metal", metal), ("dark", dark), ("red", red)):
    bb = bbox(m)
    if bb:
        x0, x1, y0, y1 = bb
        print("  %-5s x %4d..%4d  y %4d..%4d   w=%3d (%.3f W)  h=%3d (%.3f W)  cx=%+.3f cy=%+.3f"
              % (name, x0, x1, y0, y1, x1 - x0 + 1, (x1 - x0 + 1) / Wp,
                 y1 - y0 + 1, (y1 - y0 + 1) / Wp,
                 ((x0 + x1) / 2 - (c0 + c1) / 2) / Wp,
                 ((y0 + y1) / 2 - (r0 + r1) / 2) / Wp))

# per-row width profile (relative to body width)
print("  row profile:  y%%   xL%%   xR%%   width%%")
for frac in (0.02, 0.06, 0.10, 0.14, 0.18, 0.22, 0.26, 0.30, 0.36, 0.44, 0.52, 0.60, 0.70, 0.80, 0.90, 0.98):
    yr = int(round(r0 + frac * (Hp - 1)))
    xs = np.where(mask[yr])[0]
    if len(xs) == 0:
        continue
    print("    %5.1f  %6.1f %6.1f %6.1f"
          % (frac * 100, (xs.min() - c0) / Wp * 100, (xs.max() - c0) / Wp * 100,
             (xs.max() - xs.min() + 1) / Wp * 100))

# ascii silhouette
print("  silhouette:")
SW, SH = 34, 40
for sy in range(SH):
    yy = r0 + int((sy + 0.5) / SH * Hp)
    line = ""
    for sx in range(SW):
        xx = c0 + int((sx + 0.5) / SW * Wp)
        if mask[yy, xx]:
            if red[yy, xx]: ch = "R"
            elif dark[yy, xx]: ch = "#"
            elif blue[yy, xx]: ch = "B"
            else: ch = "m"
        else:
            ch = "."
        line += ch
    print("   ", line)
