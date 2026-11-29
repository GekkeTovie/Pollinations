import bpy, sys, numpy as np
path = sys.argv[-1]
img = bpy.data.images.load(path)
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1]
rgb = px[..., :3]
bg = rgb[2, 2]
mask = np.linalg.norm(rgb - bg, axis=2) > 0.06
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
mx = rgb.max(axis=2); mn = rgb.min(axis=2)
blue = mask & (b > r + 0.05) & (b > 0.35)
red = mask & (r > g + 0.12) & (r > b + 0.12)
dark = mask & (mx < 0.35) & ~red
metal = mask & ~blue & ~red & ~dark

rows = np.where(mask.any(axis=1))[0]; cols = np.where(mask.any(axis=0))[0]
r0, r1, c0, c1 = rows.min(), rows.max(), cols.min(), cols.max()
Wp = c1 - c0 + 1; Hp = r1 - r0 + 1
bodyc = (c0 + c1) / 2.0

def span(m, y):
    xs = np.where(m[y])[0]
    return (xs.min(), xs.max(), len(xs)) if len(xs) else (0, 0, 0)

print("bbox x %d..%d w=%d   y %d..%d h=%d   h/w=%.3f" % (c0, c1, Wp, r0, r1, Hp, Hp / Wp))
print("  y   y%%    blue(x)          metal(x)         dark(x)          red(x)")
for y in range(r0, r1 + 1, 12):
    vals = []
    for m in (blue, metal, dark, red):
        a, b2, n = span(m, y)
        vals.append("%4d-%4d n%3d" % (a, b2, n) if n else "   .      ")
    print("%4d %5.1f  %s" % (y, (y - r0) / Hp * 100, "  ".join(vals)))

# wheel: darkest cluster in the top third
top = dark.copy(); top[r0 + Hp // 3:] = False
ys, xs = np.where(top)
print("wheel-ish dark in top third: x %d..%d (w %d, %.3f W, cx %+.3f) y %d..%d"
      % (xs.min(), xs.max(), xs.max() - xs.min() + 1, (xs.max() - xs.min() + 1) / Wp,
         ((xs.min() + xs.max()) / 2 - bodyc) / Wp, ys.min(), ys.max()))
# red detail
ys, xs = np.where(red)
print("red: x %d..%d (w %.3f W, cx %+.3f)  y %d..%d (h %.3f W, cy %+.3f)"
      % (xs.min(), xs.max(), (xs.max() - xs.min() + 1) / Wp,
         ((xs.min() + xs.max()) / 2 - bodyc) / Wp, ys.min(), ys.max(),
         (ys.max() - ys.min() + 1) / Wp,
         ((ys.min() + ys.max()) / 2 - (r0 + r1) / 2) / Wp))
# where does blue start (shoulder) and end
blue_rows = np.where(blue.sum(axis=1) > 0.4 * Wp * 0.9)[0]
print("shoulder (first full blue row): y %d = %.1f%% of total" % (blue_rows.min(), (blue_rows.min() - r0) / Hp * 100))
