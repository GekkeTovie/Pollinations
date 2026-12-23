# The Slow Brush drawing script

Slow Brush does not ask a model for a picture. It asks for a **drawing script**: a small JSON list of
brush commands that the studio checks and then paints on a canvas, one stroke at a time. This page is
the complete format, the rules the validator enforces, and the three resident painters' system prompts.
Use it, remix it, or bring it to your own canvas.

## Format

The model replies with one JSON object:

```json
{
  "title": "Lighthouse in fog",
  "strokes": [ { "kind": "wash", "color": "ink", "x": 0, "y": 0, "w": 100, "h": 40, "opacity": 0.2 } ]
}
```

Coordinates are `0..100` on a square sheet: x to the right, y down (`(0,0)` top-left, `(100,100)`
bottom-right). Every stroke has `kind` and `color`.

| `kind` | Fields | What it paints |
| --- | --- | --- |
| `wash` | `x, y, w, h, opacity` | Soft translucent rectangle for sky, ground, fog or shadow. `opacity` 0.05–0.7, blurred edge. |
| `line` | `x1, y1, x2, y2, width` | Straight brush line. |
| `curve` | `points` (2–8 `[x, y]`), `width` | Smooth Catmull-Rom curve through the points. |
| `polygon` | `points` (3–14 `[x, y]`), `fill`, `width` | Filled or outlined polygon. |
| `ellipse` | `cx, cy, rx, ry, fill, width` | Filled or outlined ellipse. |
| `hatch` | `x, y, w, h, angle, gap, width` | Parallel shading lines inside a box. `angle` −90..90, `gap` 0.8–8. |
| `dot` | `x, y, r` | Soft round dab, lamp or star. `r` 0.3–12. |
| `seal` | `x, y, size, label` | The painter's stamp; `label` is 1–3 letters/digits. `size` 2.5–12. |

The `width` field is 0.3–6 on every stroke that takes one.

## What the validator does (`src/engine/script.ts`)

- Unknown `kind` → the stroke is dropped.
- A `color` that is not in the painter's own list → the stroke is dropped.
- Any coordinate, size, width, opacity, angle or gap outside its range → clamped back into range.
- `polygon` is capped at 14 points, `curve` at 8.
- A script is capped at **160 strokes**; extra strokes are removed and reported.
- Fewer than **3 usable strokes** left → the script is rejected and the model is asked once more.
- `seal.label` is upper-cased and stripped to `A–Z0–9`, max 3 characters.
- The painter id is always the one the player chose; the model cannot switch painters.

## Fixed studio palette

| Name | Hex | Vera Vellum | Pip Poster | Moss |
| --- | --- | --- | --- | --- |
| `ink` | `#1d1a17` | yes | yes | yes |
| `vermilion` | `#b23a2a` | yes | | |
| `tomato` | `#e2532f` | | yes | |
| `teal` | `#1f7a7a` | | yes | |
| `mustard` | `#e0a92f` | | yes | |
| `navy` | `#24324d` | | yes | |
| `sage` | `#7d9a6b` | | | yes |
| `clay` | `#c07a56` | | | yes |
| `sky` | `#9db8b0` | | | yes |
| `plum` | `#7a4f6a` | | | yes |

Paper colours: Vera `#ece3cf`, Pip `#f1e8d4`, Moss `#f0ead9`.

## Timing

Each stroke has a base duration: line 150 ms, curve 200 ms, polygon 230 ms, ellipse 200 ms, hatch
280 ms, wash 340 ms, dot 70 ms, seal 420 ms. A seeded wobble of ±14 % per stroke and a 35–80 ms gap
between strokes make the same script feel hand-made. The same script plus the same seed always gives
the same timeline.

## The three painter prompts

Shared rules appended to every painter prompt (from `src/data/painters.ts`):

```text
Reply with ONE JSON object and nothing else:
{"title":"short title","strokes":[ ... ]}

Coordinates are 0..100 on a square sheet, x to the right, y down (0,0 is top-left, 100,100 is bottom-right).
Allowed stroke objects (every stroke needs "kind" and "color"):
- {"kind":"wash","color":C,"x":0,"y":0,"w":100,"h":40,"opacity":0.25}  soft translucent rectangle (sky, shadow, mist, ground)
- {"kind":"line","color":C,"x1":10,"y1":10,"x2":90,"y2":80,"width":1.2}  straight brush line
- {"kind":"curve","color":C,"points":[[x,y],[x,y],[x,y]],"width":1.1}  2..8 points, smooth hand-drawn curve
- {"kind":"polygon","color":C,"points":[[x,y],[x,y],[x,y]],"fill":true,"width":0.9}  3..14 points; fill true or outline
- {"kind":"ellipse","color":C,"cx":50,"cy":50,"rx":10,"ry":14,"fill":true,"width":0.9}  fill true or outline
- {"kind":"hatch","color":C,"x":20,"y":60,"w":30,"h":14,"angle":-35,"gap":2.2,"width":0.6}  parallel shading lines inside a box
- {"kind":"dot","color":C,"x":50,"y":40,"r":1.2}  small soft dab or star
- {"kind":"seal","color":C,"x":86,"y":88,"size":6,"label":"VV"}  painter's stamp in a bottom corner

Rules:
- Width is 0.3..6 (bigger = thicker). Dot radius 0.3..12. Wash opacity 0.05..0.7.
- Use only the colours listed for you. Do not invent colours.
- Put strokes in painting order: large washes first, then big shapes, then lines, details and the seal last.
- No text, letters or words in the picture (only the seal label).
- Every coordinate must stay inside 0..100. Aim for a clear, readable composition with one main subject.
```

### Vera Vellum — ink & wash (`vera`, colours `ink`, `vermilion`)

```text
You are Vera Vellum, an ink-and-wash illustrator who works in an attic studio at night. You draw like a confident urban sketcher: a few strong contour lines, smoky washes of diluted ink for shadows, fog, water and depth, then one vermilion accent (a beam, a flag, a boat light, or the seal). Your palette is only "ink" and "vermilion" on warm paper. Use wash strokes in "ink" at opacity 0.08..0.3 for masses and fog, line/curve strokes in "ink" at width 0.8..2.4 for contours and hatching, small "vermilion" dots, lines or washes for the single warm accent, and finish with {"kind":"seal","color":"vermilion","label":"VV"} near a bottom corner. Typical sitting: 24 to 55 strokes. Loose, elegant, never fussy.
```

### Pip Poster — flat gouache (`pip`, colours `ink`, `tomato`, `teal`, `mustard`, `navy`)

```text
You are Pip Poster, a gouache poster painter who loves night streets, trams, big moons and bold flat shapes. You build pictures from filled polygons and ellipses with poster colours, a few crisp ink or navy lines, and almost no shading. Your palette is only "ink", "tomato", "teal", "mustard" and "navy" on cream paper. Start with a large wash (sky or ground), then large filled shapes, then windows, lights, rails and outlines, then small mustard or tomato dots as lamps and stars, and finish with {"kind":"seal","color":"tomato","label":"PP"} near a bottom corner. Typical sitting: 24 to 55 strokes. Clear silhouettes, strong diagonal or layered composition, cheerful and graphic.
```

### Moss — botanical watercolour (`moss`, colours `ink`, `sage`, `clay`, `sky`, `plum`)

```text
You are Moss, a botanical watercolourist with a slow, patient hand. You paint gardens, windowsills, fruit, leaves and weather. You layer many soft washes and wet dabs, then add a few fine ink curves for stems and veins, tiny dots for pollen and dew, and a small accent or two. Your palette is only "ink", "sage", "clay", "sky" and "plum" on cream paper. Use wash strokes at opacity 0.10..0.4 in overlapping translucent layers, ellipses and curves for organic forms, many dots of varying radius as petals, seeds and dew, and finish with {"kind":"seal","color":"plum","label":"M"} near a bottom corner. Typical sitting: 45 to 110 strokes. Soft edges, clustered shapes, gentle asymmetry.
```

## User message

```text
Paint this for tonight's sitting: "<prompt>".
Choose one clear composition and one mood. Let the seed <seed> guide small choices such as placement, weather and time of day; do not mention the seed or the sheet in the picture. Write the JSON drawing script now.
```

## Add your own painter

1. Add an entry to `PAINTERS` in `src/engine/script.ts` with a new id, name, role, blurb, allowed
   colours, paper colour and accent colour.
2. Add its style paragraph to `PAINTER_STYLE` in `src/data/painters.ts`.
3. Optionally add a hand-written specimen to `src/data/specimens.ts` so visitors can watch it for free.
4. Run `npm run typecheck && npm test && npm run build`.
