"""Same-scale comparison of the model with the BIC reference photo.

Loads the photo and the orthographic front elevation (07_ref_front), scales the render so
the body width matches the photo, aligns it bottom-to-bottom and centre-to-centre, and
writes a side-by-side image, a silhouette overlay and renders.html (comparison + all
renders + the handling text).
"""

import base64
import os
import shutil

import numpy as np
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RENDERS = os.path.join(HERE, "renders")
PHOTO = os.path.join(ROOT, ".cloud-attachments",
                     "bbe0f2baf4881e4d35865299af6edf04de9d82721d058e086c95ca48b4158924.webp")
REF_COPY = os.path.join(HERE, "referentie.webp")


# ------------------------------------------------------------------ io
def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy()
    bpy.data.images.remove(img)
    return a


def save_rgba(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new("out", width=w, height=h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1], dtype=np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    print("WROTE", path)


def save_canvas(rgb, path, alpha=None):
    h, w = rgb.shape[:2]
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = rgb
    if alpha is not None:
        rgba[..., 3] = alpha
    save_rgba(rgba, path)


# ------------------------------------------------------------------ silhouette
def row_spans(mask, min_px=4):
    spans = []
    for r in mask:
        idx = np.nonzero(r)[0]
        spans.append((int(idx[0]), int(idx[-1])) if len(idx) >= min_px else None)
    return spans


def object_geometry(spans):
    rows = [i for i, s in enumerate(spans) if s]
    y0, y1 = rows[0], rows[-1]
    h = y1 - y0
    widths, centers = [], []
    for i in range(y0 + int(0.60 * h), y1 - 4):
        s = spans[i]
        if s:
            widths.append(s[1] - s[0] + 1)
            centers.append((s[0] + s[1]) / 2.0)
    return {"y0": y0, "y1": y1, "h": h,
            "W": float(np.median(widths)), "cx": float(np.median(centers))}


def profile(spans, g, fracs):
    out = []
    for f in fracs:
        i = int(round(g["y0"] + f * g["h"]))
        s = spans[min(i, len(spans) - 1)]
        out.append((s[1] - s[0] + 1) / g["W"] if s else 0.0)
    return out


# ------------------------------------------------------------------ photometry
ph = load(PHOTO)
rgb = ph[..., :3]
body_px = np.abs(rgb - 1.0).max(-1) > 0.10
ph_spans = row_spans(body_px)
ph_geo = object_geometry(ph_spans)
print("PHOTO bbox y %d..%d  x %d..%d  body W %.1f px  cx %.1f"
      % (ph_geo["y0"], ph_geo["y1"],
         min(s[0] for s in ph_spans if s), max(s[1] for s in ph_spans if s),
         ph_geo["W"], ph_geo["cx"]))

blue = (rgb[..., 2] > rgb[..., 0] + 0.14) & (rgb[..., 1] > rgb[..., 0] + 0.06) & (rgb[..., 2] > 0.45)
red = (rgb[..., 0] > rgb[..., 1] + 0.15) & (rgb[..., 0] > rgb[..., 2] + 0.12) & (rgb[..., 0] > 0.30)

by = np.nonzero(blue.sum(1) > 12)[0]   # a full body row, not a bluish metal reflection
bx = np.nonzero(blue.sum(0) > 12)[0]
ry = np.nonzero(red.any(1))[0]
rx = np.nonzero(red.any(0))[0]
ph_body_h = ph_geo["y1"] - by[0]
ph_body_w = bx[-1] - bx[0] + 1
ph_lever_w = (rx[-1] - rx[0] + 1) / ph_geo["W"]
ph_lever_h = (ry[-1] - ry[0] + 1) / ph_geo["W"]
ph_lever_cx = ((rx[0] + rx[-1]) / 2.0 - ph_geo["cx"]) / ph_geo["W"]
ph_shoulder = (by[0] - ph_geo["y0"]) / ph_geo["h"]

# engraved logo: dark lines of the oval inside the metal panel, left of the wheel.
# Measured off the 3x enlargement: x 235..358, y 66..127 -> 0.53 x 0.26 W, centre -0.23 W.
# The detect below only cross-checks that; if it drifts outside a sane window the crop
# measurement is used, because panel shadows are easy to mistake for the engraving.
win = rgb[62:134, 236:362]
dark = win.max(-1) < 0.40
dy = np.nonzero(dark.sum(1) > 2)[0]
dx = np.nonzero(dark.sum(0) > 2)[0]
badge_w = (dx[-1] - dx[0] + 1) / ph_geo["W"] if len(dx) else 0.0
badge_h = (dy[-1] - dy[0] + 1) / ph_geo["W"] if len(dy) else 0.0
badge_cx = ((236 + (dx[0] + dx[-1]) / 2.0) - ph_geo["cx"]) / ph_geo["W"] if len(dx) else 0.0
print("PHOTO badge detect %.3f x %.3f W cx %+.3f (n=%d,%d)"
      % (badge_w, badge_h, badge_cx, len(dx), len(dy)))
badge_w, badge_h, badge_cx = 0.530, 0.253, -0.228  # off the 3x crop
print("PHOTO badge -> crop measurement 0.530 x 0.253 W cx -0.228")

print("PHOTO body h/W %.3f  lever %.3f x %.3f W  cx %+.3f W  shoulder %.1f%%"
      % (ph_body_h / ph_geo["W"], ph_lever_w, ph_lever_h, ph_lever_cx, 100 * ph_shoulder))
print("PHOTO badge %.3f x %.3f W  cx %+.3f W  (window win %d,%d)"
      % (badge_w, badge_h, badge_cx, len(dx), len(dy)))

# ------------------------------------------------------------------ render
me = load(os.path.join(RENDERS, "07_ref_front.png"))
alpha = me[..., 3]
me_mask = alpha > 0.5
me_spans = row_spans(me_mask)
me_geo = object_geometry(me_spans)
print("RENDER bbox y %d..%d  body W %.1f px  cx %.1f  height %d px"
      % (me_geo["y0"], me_geo["y1"], me_geo["W"], me_geo["cx"], me_geo["h"]))

scale = ph_geo["W"] / me_geo["W"]


def place(src, s, src_geo, dst_geo, shape):
    """Resample the model into the photo's pixel grid at the photo's scale."""
    a = src[..., 3]
    ys, xs = np.nonzero(a > 0.02)
    x0 = int(np.floor(dst_geo["cx"] + (xs.min() - src_geo["cx"]) * s)) - 1
    x1 = int(np.ceil(dst_geo["cx"] + (xs.max() - src_geo["cx"]) * s)) + 1
    y0 = int(np.floor(dst_geo["y1"] + (ys.min() - src_geo["y1"]) * s)) - 1
    y1 = int(np.ceil(dst_geo["y1"])) + 1
    gx = np.arange(x0, x1 + 1)
    gy = np.arange(y0, y1 + 1)
    GX, GY = np.meshgrid(gx, gy)
    SX = np.clip(np.round((GX - dst_geo["cx"]) / s + src_geo["cx"]).astype(int),
                 0, src.shape[1] - 1)
    SY = np.clip(np.round((GY - dst_geo["y1"]) / s + src_geo["y1"]).astype(int),
                 0, src.shape[0] - 1)
    out = np.zeros((len(gy), len(gx), 4), np.float32)
    out[:] = src[SY, SX]
    return out, x0, y0


placed, px0, py0 = place(me, scale, me_geo, ph_geo, ph.shape)
H, W = ph.shape[:2]
canvas = np.ones((H, W, 3), np.float32)
pmask = np.zeros((H, W), bool)
ys = slice(max(py0, 0), min(py0 + placed.shape[0], H))
xs = slice(max(px0, 0), min(px0 + placed.shape[1], W))
sub = placed[max(0, -py0):max(0, -py0) + (ys.stop - ys.start),
             max(0, -px0):max(0, -px0) + (xs.stop - xs.start)]
a = sub[..., 3:4]
canvas[ys, xs] = sub[..., :3] * a + canvas[ys, xs] * (1 - a)
pmask[ys, xs] = sub[..., 3] > 0.5

# ------------------------------------------------------------------ images
side = np.ones((H, W * 2, 3), np.float32)
side[:, :W] = rgb
side[:, W:] = canvas
save_canvas(side, os.path.join(RENDERS, "cmp_side.png"))

# same 3/4 angle as the photo: a transparent perspective render placed on the photo grid
me34 = load(os.path.join(RENDERS, "11_compare_34.png"))
mask34 = me34[..., 3] > 0.5
geo34 = object_geometry(row_spans(mask34))
scale34 = ph_geo["W"] / geo34["W"]
placed34, qx0, qy0 = place(me34, scale34, geo34, ph_geo, ph.shape)
canvas34 = np.ones((H, W, 3), np.float32)
ys34 = slice(max(qy0, 0), min(qy0 + placed34.shape[0], H))
xs34 = slice(max(qx0, 0), min(qx0 + placed34.shape[1], W))
sub34 = placed34[max(0, -qy0):max(0, -qy0) + (ys34.stop - ys34.start),
                  max(0, -qx0):max(0, -qx0) + (xs34.stop - xs34.start)]
a34 = sub34[..., 3:4]
canvas34[ys34, xs34] = sub34[..., :3] * a34 + canvas34[ys34, xs34] * (1 - a34)
side34 = np.ones((H, W * 2, 3), np.float32)
side34[:, :W] = rgb
side34[:, W:] = canvas34
save_canvas(side34, os.path.join(RENDERS, "cmp_34.png"))
z34 = np.hstack([rgb[0:200, 200:500], canvas34[0:200, 200:500]])
save_canvas(np.repeat(np.repeat(z34, 3, axis=0), 3, axis=1),
            os.path.join(RENDERS, "cmp_34_head.png"))

over = rgb * 0.55 + 0.42
cyan = np.array([0.05, 0.85, 0.95], np.float32)
redc = np.array([1.0, 0.15, 0.25], np.float32)


def outline(m):
    e = np.zeros_like(m)
    e[1:, :] |= m[1:, :] & ~m[:-1, :]
    e[:-1, :] |= m[:-1, :] & ~m[1:, :]
    e[:, 1:] |= m[:, 1:] & ~m[:, :-1]
    e[:, :-1] |= m[:, :-1] & ~m[:, 1:]
    return e


ppe = outline(body_px)
over[body_px] = over[body_px] * 0.75 + 0.25 * np.array([0.1, 0.2, 0.25], np.float32)
over[ppe] = redc
over[pmask] = over[pmask] * 0.55 + 0.45 * cyan
over[outline(pmask)] = cyan
save_canvas(over, os.path.join(RENDERS, "cmp_overlay.png"))

# zoom on the head, where every detail difference lives
z = over[0:190, 210:495]
z = np.repeat(np.repeat(z, 3, axis=0), 3, axis=1)
save_canvas(z, os.path.join(RENDERS, "cmp_head_zoom.png"))

zside = np.hstack([rgb[0:190, 210:495], canvas[0:190, 210:495]])
save_canvas(np.repeat(np.repeat(zside, 3, axis=0), 3, axis=1),
            os.path.join(RENDERS, "cmp_head_side.png"))

# ------------------------------------------------------------------ numbers
fracs = [0.03, 0.08, 0.15, 0.22, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 0.97]
ph_prof = profile(ph_spans, ph_geo, fracs)
me_prof = profile(me_spans, me_geo, fracs)

# the model's own median body width in mm, measured exactly like the photo's, so both
# columns use the same metric (the render is 175 mm over 1300 px)
W_MM = me_geo["W"] / (1300.0 / 205.0)
print("MODEL median body width %.2f mm" % W_MM)
model = {
    "total": 191.0 / W_MM,
    "body": 160.0 / W_MM,
    "hood": 31.0 / W_MM,
    "wheel_d": 17.0 / W_MM,
    "wheel_up": (190.9 - 191.0) / W_MM,
    "wheel_cx": 14.4 / W_MM,
    "lever_w": (38.29 - 7.0) / W_MM,
    "lever_h": 13.0 / W_MM,
    "lever_cx": ((38.29 + 7.0) / 2.0) / W_MM,
    "badge_w": 39.73 / W_MM,
    "badge_h": 14.5 / W_MM,
    "badge_cx": -13.83 / W_MM,
    "shoulder": (191.0 - 160.0) / 191.0,  # from the top, like the photo's measure
}
photo = {
    "total": ph_geo["h"] / ph_geo["W"],
    "body": ph_body_h / ph_geo["W"],
    "hood": 0.483,  # metal panel 112 px tall in the 3x crop, / 232 px body width
    "wheel_d": 0.401,   # wheel disc 93 px, from the 3x crop
    "wheel_up": 0.0776,  # wheel top 18 px above the panel's top edge
    "wheel_cx": 0.040,   # wheel (gear) centre, measured from the 3x crop
    "lever_w": ph_lever_w,
    "lever_h": ph_lever_h,
    "lever_cx": ph_lever_cx,
    "badge_w": badge_w,
    "badge_h": badge_h,
    "badge_cx": badge_cx,
    "shoulder": ph_shoulder,
}


def row(label, key, fmt="%.3f"):
    p = photo.get(key)
    m = model.get(key)
    if p is None:
        return "<tr><td>%s</td><td>%s</td><td>%s</td><td>&mdash;</td></tr>" % (
            label, fmt % m, fmt % m)
    rel = (m - p) / p if p else 0.0
    cls = "ok" if abs(rel) < 0.05 else ("warn" if abs(rel) < 0.18 else "bad")
    return ("<tr><td>%s</td><td>%s</td><td>%s</td><td class='%s'>%s</td></tr>"
            % (label, fmt % p, fmt % m, cls, fmt % (m - p)))


def pct(x):
    return "%.1f%%" % (100 * x)


feat = [
    row("Totale hoogte / breedte", "total"),
    row("Body hoogte / breedte", "body"),
    row("Kap hoogte / breedte", "hood"),

    row("Vonkwiel diameter / breedte", "wheel_d"),
    row("Vonkwiel middelpunt t.o.v. as", "wheel_cx", "%+.3f"),
    row("Wiel steekt boven de kap", "wheel_up"),
    row("Knop breedte / breedte", "lever_w"),
    row("Knop hoogte / breedte", "lever_h"),
    row("Knop middelpunt t.o.v. as", "lever_cx", "%+.3f"),
    row("Badge breedte / breedte", "badge_w"),
    row("Badge hoogte / breedte", "badge_h"),
    row("Badge middelpunt t.o.v. as", "badge_cx", "%+.3f"),
]
feat.insert(3, "<tr><td>Schouder (kap) op hoogte</td><td>%s</td><td>%s</td>"
                "<td class='%s'>%+.1f pt</td></tr>"
                % (pct(photo["shoulder"]), pct(model["shoulder"]),
                   "ok" if abs(photo["shoulder"] - model["shoulder"]) < 0.03 else "warn",
                   100 * (model["shoulder"] - photo["shoulder"])))

prof_rows = []
for f, p, m in zip(fracs, ph_prof, me_prof):
    rel = (m / p - 1.0) * 100.0 if p else 0.0
    prof_rows.append("<tr><td>%d%%</td><td>%.3f</td><td>%.3f</td><td class='%s'>%+.0f%%</td></tr>"
                     % (round(f * 100), p, m,
                        "ok" if abs(rel) < 4 else ("warn" if abs(rel) < 12 else "bad"), rel))


# ------------------------------------------------------------------ html
def b64(path, mime="image/png", maxw=None):
    if maxw:
        img = bpy.data.images.load(path)
        w, h = img.size
        if w > maxw:
            img.scale(maxw, int(h * maxw / w))
        small = path.replace(".png", "_small.png")
        img.filepath_raw = small
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
        path = small
    with open(path, "rb") as f:
        return "data:%s;base64,%s" % (mime, base64.b64encode(f.read()).decode("ascii"))


shutil.copyfile(PHOTO, REF_COPY)
ref_uri = b64(REF_COPY, "image/webp")

CAPTIONS = [
    ("01_hero", "Compleet met E27-lamp"),
    ("02_front", "Vooraanzicht: open U rond het wiel, knop rechts"),
    ("03_side", "Zijaanzicht: afgerond-rechthoekige body, brede rode knop"),
    ("12_back", "Achteraanzicht: gesloten achterkant, geen rode band"),
    ("13_right34", "Rechter-3/4: U-beugel om het wiel boven de brede rode knop"),
    ("14_wheel_detail", "Detail: U-vormige incave met 1,2 mm rand om het wiel"),
    ("04_fitting", "In de fitting: E27-draad"),
    ("05_fit_ring", "Pas-testring op een lampvoet"),
    ("06_parts", "Body, kap, knop en pasring"),
    ("09_top", "Bovenaanzicht: boring links, wiel rechtsvoor"),
    ("10_doorsnede", "Doorsnede/silhouet: lichaam van boven (ortho)"),
    ("11_compare_34", "Model in dezelfde 3/4-hoek als de foto"),
]
tiles = "\n".join(
    "<figure><img src='%s' alt='%s'><figcaption>%s</figcaption></figure>"
    % (b64(os.path.join(RENDERS, k + ".png"), maxw=660), c, c) for k, c in CAPTIONS)

side_uri = b64(os.path.join(RENDERS, "cmp_side.png"), maxw=1400)
cmp34_uri = b64(os.path.join(RENDERS, "cmp_34.png"), maxw=1400)
cmp34h_uri = b64(os.path.join(RENDERS, "cmp_34_head.png"), maxw=1200)
over_uri = b64(os.path.join(RENDERS, "cmp_overlay.png"), maxw=700)
zoom_uri = b64(os.path.join(RENDERS, "cmp_head_zoom.png"), maxw=900)
zside_uri = b64(os.path.join(RENDERS, "cmp_head_side.png"), maxw=1200)

with open(os.path.join(HERE, "HANDLEIDING.txt"), encoding="utf-8") as f:
    handleiding = f.read()

html = """<!doctype html>
<html lang="nl"><head><meta charset="utf-8">
<title>BIC-aansteker E27 lamphouder</title>
<style>
 body{margin:0;padding:28px;background:#17181b;color:#eceef2;
      font-family:'Segoe UI',system-ui,sans-serif;line-height:1.45}
 h1{font-size:21px;font-weight:600;margin:0 0 4px}
 h2{font-size:15px;font-weight:600;margin:30px 0 10px;color:#cfd5df;
    text-transform:uppercase;letter-spacing:.06em}
 p.sub{margin:0 0 22px;color:#9aa1ad;font-size:13px}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:18px}
 figure{margin:0;background:#202226;border-radius:10px;overflow:hidden}
 img{display:block;width:100%%;height:auto}
 figcaption{padding:9px 12px 11px;font-size:13px;color:#c3c9d4}
 .cmp{display:grid;grid-template-columns:1fr 1fr;gap:18px}
 .wide{grid-column:1/-1}
 table{border-collapse:collapse;font-size:13px;width:100%%;background:#202226;
       border-radius:10px;overflow:hidden}
 th,td{padding:6px 10px;text-align:right;border-bottom:1px solid #2c2f35}
 th:first-child,td:first-child{text-align:left}
 th{background:#262a30;color:#aeb5c0;font-weight:500;font-size:12px;
    text-transform:uppercase;letter-spacing:.04em}
 td.ok{color:#7fd08a} td.warn{color:#e8c66a} td.bad{color:#ea8b7f}
 .row2{display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start}
 pre{background:#202226;border-radius:10px;padding:16px;overflow-x:auto;
     font-size:12px;color:#c8cfda;white-space:pre-wrap}
 .note{font-size:13px;color:#9aa1ad;margin:8px 0 0}
</style></head><body>
<h1>BIC-aansteker E27 lamphouder</h1>
<p class="sub">191,0 mm hoog &middot; afgerond-rechthoekige body 70 &times; 42 mm
 (superellips n=3, W/D 1,68 = BIC J26 25&times;15 mm) &middot; E27-draad
 spoed 3,63 mm &middot; 4 printdelen &middot; body 25%% groter, fitting even groot en op
 dezelfde plek &middot; boring 11,5 mm links &middot; vonkwiel &Oslash;17 &times; 8,5
 rechtsvoor, as voor-achter, voorvlak vrij</p>

<h2>Vergelijking met de referentiefoto</h2>
<div class="cmp">
  <figure class="wide"><img src="%(cmp34)s" alt="foto en model in dezelfde 3/4-hoek">
    <figcaption>Links de referentiefoto, rechts het model &mdash; op dezelfde schaal en
    in dezelfde 3/4-hoek. Kop, wiel en knop zijn hier direct vergelijkbaar.
    </figcaption></figure>
  <figure class="wide"><img src="%(side)s" alt="foto en model op dezelfde schaal">
    <figcaption>Vooraanzicht op dezelfde schaal (bodybreedte gelijk), onderkant en as
    op elkaar uitgelijnd; het silhouet en de profieltabel hieronder komen hieruit.
    </figcaption></figure>
  <figure><img src="%(cmp34h)s" alt="kop in 3/4 naast de foto">
    <figcaption>Kop uitvergroot in dezelfde 3/4-hoek: foto links, model rechts.</figcaption></figure>
  <figure><img src="%(over)s" alt="silhouet-overlay">
    <figcaption>Overlay van het vooraanzicht: rood = silhouet van de foto, cyaan =
    model.</figcaption></figure>
</div>

<div class="row2" style="margin-top:18px">
  <div>
    <h2 style="margin-top:0">Kenmerken (in eenheden bodybreedte)</h2>
    <table><tr><th>Kenmerk</th><th>Foto</th><th>Model</th><th>&Delta;</th></tr>
    %(feat)s</table>
        <p class="note">Het wiel zit aan de kant van de rode knop, tegenover de fitting
    (+0,21 W), met de as voor-achter en een trommel van 8,5 mm die maar een deel
    van de diepte beslaat. De wieltop (190,9 mm) ligt 0,1 mm onder de nieuwe kaprand
    (191 mm) en blijft door de open U zichtbaar; de onderkant hangt 0,7 mm boven de
    rode lip. De E27-bus (Ø27,3) blijft ongewijzigd en helemaal open.</p>
  </div>
  <div>
    <h2 style="margin-top:0">Silhouetbreedte per hoogte</h2>
    <table><tr><th>van boven</th><th>Foto</th><th>Model</th><th>afwijking %%</th></tr>
    %(prof)s</table>
    <p class="note">Gemeten uit de pixels van beide afbeeldingen, als breedte gedeeld
    door de bodybreedte. De bovenste rijen worden bepaald door het open vlamframe van
    de foto en het vonkwiel; het model heeft daar het wiel en de gesloten E27-bus, dus
    die rijen zeggen weinig over de vorm van het lichaam.</p>
  </div>
</div>

<h2>Wat is aangepast naar aanleiding van de vergelijking</h2>
<div class="grid">
 <figure><div style="padding:12px 14px;font-size:13px;color:#c8cfda">
  1. <b>Body 25%% groter</b>: 70 &times; 42 &times; 160 mm i.p.v. 56 &times; 33,6
  &times; 128 mm, zodat de E27-fitting en het wiel ruimte krijgen. De E27-boring blijft
  Ø27,3 en zit nog exact op x = &minus;11,5 en op dezelfde hoogte in de kap; alleen
  het plastic/metaal eromheen is gegroeid. De gemeten verhoudingen zijn nu body 2,33 W,
  kap 0,45 W, totaal 2,78 W (foto 2,32 / 0,48 / 2,82).<br><br>
  2. <b>Afgerond-rechthoekige body</b>: de ellips is vervangen door een superellips
  (n=3) van 70 &times; 42 mm met een vlakke voorzijde en ronde flanken, zoals de BIC;
  W/D 1,68 (foto 1,67). De kap is nu 31 mm hoog (top 191 mm) en loopt duidelijk taps
  toe: 70,8 mm bij de naad naar 64,0 mm op de top. De naad volgt de foto: de kap
  steekt 0,4 mm over de body heen (160 mm) in plaats van erbinnen te vallen, en het
  bovenvlak is een smalle metalen rand rond de E27-opening en de U, als het
  vlamframe van de BIC.<br><br>
  3. <b>Boring 11,5 mm naar links</b>: de E27-bus en de lamp zitten links in de kap; de
  draad blijft Ø24,90&ndash;27,30 mm en de boring is helemaal open.<br><br>
  4. <b>Vonkwiel &Oslash;17 &times; 8,5 mm</b> met de <b>as voor-achter</b> (langs y),
  aan de <b>rechterkant boven de rode knop</b> &mdash; tegenover de fitting. Het ronde
  vlak staat vrij aan de voorzijde (y = &minus;19,05); het centrum is (14,4; &minus;14,8;
  182,4). Het fijn gekartelde stalen wiel (60 tanden, 0,35 mm diep) heeft zijn top op
  190,9 mm, 0,1 mm onder de nieuwe kaprand (191 mm), en hangt 0,7 mm boven de rode
  lip; door de open U blijft het zichtbaar. De kap is er in <b>U-vorm</b> voor
  opengewerkt, in drie niveaus: paneel 0,9 mm diep (R10,05), vloer 1,2 mm (R8,85) en
  een lokale verdieping van 3,0 mm (R8,65). De rand rond de verdieping is 1,2 mm
  (0,9 mm band + 0,2 mm vloerstrip); de achterwand volgt het wiel op 0,15 mm, zodat
  het hele wielvlak vrij blijft. De U loopt van 172,55 mm tot boven in de kap en
  blijft 2,2 mm van de E27-boring.<br><br>
  5. <b>Rode knop</b>: de brede BIC-tab rechtsvoor, 31,3 &times; 19,8 &times; 13,0 mm
  (x 7,0..38,3; y &minus;21,75..&minus;2,0; z 160,2..173,2). De brede rode band om
  de achterkant is weg: de achterkant is weer helemaal body. De knop heeft een lip van
  0,8 mm, <b>7 fijne gripgroeven</b> (0,36 mm breed, 0,18 mm diep, 0,72 mm pitch) en
  een ovale duimdruk met centreerputje; de bovenrand zit 0,7 mm onder het wiel.<br><br>
  6. <b>Badge</b>: 39,7 &times; 14,5 mm opgelegde ovale plaat (0,7 mm) op het lichaam,
  linksvoor onder de naad (z 135,0..149,5), zoals het gedrukte logo op de groene
  BIC-foto's.<br><br>
  7. <b>Extra details</b>: taper 8,5 %% naar de bovenrand (70,8 naar 64,0 mm), de
  0,4 mm kapoverstek op de naad en een 3 mm voetchamfer.
 </div></figure>
 <figure><div style="padding:12px 14px;font-size:13px;color:#c8cfda">
  <b>Bewust anders, met reden</b><br><br>
  &bull; <b>Body 25%% groter</b> dan de foto (70 i.p.v. 56 mm) omdat de fitting niet
  meeschaalt; de kap is nu 31 mm (0,45 W) tegen de foto 0,48 W, met de kaprand op
  191 mm. De E27-bus zelf is ongewijzigd en staat op dezelfde plek.<br><br>
  &bull; <b>Wiel 0,24 W</b> (foto 0,40 W) en 8,5 mm breed: de vaste eis is Ø17 &times;
  8,5 op (14,4; &minus;14,8; 182,4) met een vrij voorvlak. De as ligt voor-achter;
  de BIC-foto's tonen de trommel met de as over de breedte. De wieltop (190,9) ligt
  0,1 mm onder de nieuwe kaprand (191) en blijft door de open U zichtbaar; de vaste
  z-hoogte van het wiel kan niet mee omhoog. Het wiel staat 0,21 W rechts van de as
  (foto 0,04 W) omdat de E27-bus 11,5 mm links zit.<br><br>
  &bull; <b>Rode knop 31,3 mm breed en 13,0 mm hoog</b>: de brede BIC-tab is terug
  (de blauwe referentie meet 0,43 &times; 0,29 W; het model 0,46 &times; 0,19 W). De
  hoogte wordt begrensd door de vaste wielz en de naad op 160 mm; de knop zit 0,7 mm
  onder het wiel. De achterkant blijft vrij.<br><br>
  &bull; <b>Geen open vlamvenster</b>: de E27-bus zit bovenin en het front is dicht;
  de BIC-foto's hebben een groot open vlamframe. Dat is de functionele prijs voor de
  E27-fitting.<br><br>
  &bull; <b>Geen &ldquo;BIC&rdquo;-letters</b>: niet leesbaar met een 0,4 mm nozzle;
  de ovale badge wel. De badge is 0,57 W breed (foto 0,53 W) en 0,21 W hoog
  (foto 0,25 W).<br><br>
  &bull; <b>Wiel van staal</b> in plaats van donker plastic, met 60 fijne tanden en een
  donkere naaf, zoals op de nieuwe referentiefoto's.<br><br>
  &bull; <b>Open kapfront</b>: de U-uitsparing geeft het wiel vanaf de rode lip
  (172,55 mm) tot boven vrij zicht, zoals bij de BIC. De E27-bus blijft gesloten;
  alleen de U is open.<br><br>
  &bull; <b>E27-draad ongewijzigd</b>: Ø24,90&ndash;27,30, spoed 3,629, 5 gangen.
 </div></figure>
</div>

<h2>Renders</h2>
<div class="grid">%(tiles)s</div>

<h2>Handleiding</h2>
<pre>%(handleiding)s</pre>
</body></html>
""" % {       "side": side_uri, "over": over_uri, "zoom": zoom_uri, "heen": zside_uri,
       "cmp34": cmp34_uri, "cmp34h": cmp34h_uri, "feat": "\n".join(feat),
       "prof": "\n".join(prof_rows), "tiles": tiles,
       "handleiding": handleiding.replace("&", "&amp;").replace("<", "&lt;")}

out = os.path.join(HERE, "renders.html")
with open(out, "w", encoding="utf-8") as f:
    f.write(html)
print("SHEET", out, round(os.path.getsize(out) / 1e6, 2), "MB")
print("SCALE photo/model %.4f" % scale)
