import os, struct
from collections import defaultdict
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bic-lamp", "stl")
for name in sorted(os.listdir(D)):
    if not name.endswith(".stl"):
        continue
    data = open(os.path.join(D, name), "rb").read()
    n = struct.unpack("<I", data[80:84])[0]
    lo = [1e9]*3; hi = [-1e9]*3; tris = []; flat = 0
    for i in range(n):
        off = 84 + 50*i
        nx, ny, nz = struct.unpack("<3f", data[off:off+12])
        if nx == ny == nz == 0.0: flat += 1
        tri = []
        for k in range(3):
            v = struct.unpack("<3f", data[off+12+12*k: off+24+12*k]); tri.append(v)
            for a in range(3):
                lo[a] = min(lo[a], v[a]); hi[a] = max(hi[a], v[a])
        tris.append(tri)
    edges = defaultdict(int)
    for tri in tris:
        for k in range(3):
            a = tuple(round(c, 3) for c in tri[k]); b = tuple(round(c, 3) for c in tri[(k+1) % 3])
            if a != b: edges[(a, b) if a <= b else (b, a)] += 1
    bad = sum(1 for c in edges.values() if c != 2)
    print("%-34s %6d tris  size %6.2f x %6.2f x %6.2f mm  z %6.2f..%6.2f  open edges %d  flat %d  file %s"
          % (name, n, hi[0]-lo[0], hi[1]-lo[1], hi[2]-lo[2], lo[2], hi[2], bad, flat,
             "ok" if len(data) == 84 + 50*n else "SIZE MISMATCH"))
