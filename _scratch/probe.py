import struct, sys, numpy as np
p = "bic-lamp/stl/bic_lighter_E27_head.stl"
with open(p,'rb') as f:
    f.read(80); n = struct.unpack('<I', f.read(4))[0]
    tris = np.frombuffer(f.read(n*50), dtype=np.uint8).reshape(n,50)
v = tris[:,12:48].copy().view('<f4').reshape(n,3,3)
pts = v.reshape(-1,3)
print("verts", len(pts), "bbox", pts.min(0).round(2), pts.max(0).round(2))

def probe(name, x0,x1,z0,z1):
    m = (pts[:,0]>=x0)&(pts[:,0]<=x1)&(pts[:,2]>=z0)&(pts[:,2]<=z1)&(pts[:,1]<-10)
    sel = pts[m]
    if len(sel)==0:
        print(name, "no verts"); return
    print("%-14s n=%4d  y min %.3f max %.3f   (front face -21.10)" % (name, len(sel), sel[:,1].min(), sel[:,1].max()))

probe("badge left",  -26,-16, 136, 148)
probe("badge mid",    -20,-14, 136, 148)
probe("plain face",   -10, -8, 128, 132)
probe("flame slot",   -25,-13, 150.5, 152.3)
probe("well floor",   -6, 6, 138, 145)
probe("well ring",    11, 13, 146, 149)
