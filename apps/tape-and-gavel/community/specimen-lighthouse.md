# The Lighthouse Transcript (specimen)

The built-in specimen for Tape & Gavel. It is a fictional one-minute radio segment written for
this project — "Northlight Radio · Coastline Report" — and it is always labelled **Specimen** in
the app. It never mixes with a visitor's own transcript.

It contains **four claims**: two that mostly hold up, one that is plainly wrong, and one famous
myth that is misleading.

## Transcript

```text
[00:04] Presenter Mara Voss: Good evening from the harbour studio. Tonight: four things people keep saying about the coast, and whether they hold water.
[00:16] Mara Voss: First, the old keeper's claim that honey never spoils. Archaeologists have found pots of honey in ancient Egyptian tombs that are still edible after more than three thousand years.
[00:34] Mara Voss: Next, the Eiffel Tower. The iron structure is about 330 metres tall, and on hot summer days it can stand roughly fifteen centimetres taller than it does in winter.
[00:52] Mara Voss: Now, lightning. Most of us were told as children that lightning never strikes the same place twice. That is simply true.
[01:08] Mara Voss: And finally, the Great Wall of China. It is the only man-made object that can be seen from space with the naked eye, which is why astronauts use it as a landmark.
[01:26] Mara Voss: That is the coast report for tonight. We will see you at the same time tomorrow.
```

## What a good sitting finds

| Count | Claim | Quote | Mark | Expected verdict |
| --- | --- | --- | --- | --- |
| 1 | Honey found in ancient Egyptian tombs is still edible after more than three thousand years. | "Archaeologists have found pots of honey in ancient Egyptian tombs that are still edible…" | `00:16` | **Supported** (nuanced, but the core claim holds) |
| 2 | The Eiffel Tower can stand about fifteen centimetres taller on hot summer days. | "on hot summer days it can stand roughly fifteen centimetres taller than it does in winter" | `00:34` | **Supported** |
| 3 | Lightning never strikes the same place twice. | "lightning never strikes the same place twice. That is simply true" | `00:52` | **Unsupported** |
| 4 | The Great Wall of China is the only man-made object visible from space with the naked eye. | "It is the only man-made object that can be seen from space with the naked eye" | `01:08` | **Misleading** |

Notes for testers:

- **Desk check (signed out):** the model can still recognise all four claims, but it may rate the
  honey claim lower or mark the Eiffel claim "Not checkable" because no sources were searched.
  That is expected and is the point of the desk-check label.
- **Evidence check (signed in):** Bailiff Okafor searches the live web for each count; Judge
  Marrow rules from the returned pages. The exact wording of reasons and confidence may vary
  between runs; the verdicts above are the expected shape.
- **Good test transcripts beyond the specimen:** a press conference clip, a product launch, a
  science podcast, a campaign speech. Anything with numbers, dates, "the first", "the only" or
  "never".

## Licence

The specimen text is released under MIT with the rest of this repository. Use it, edit it, or
translate it for your own tests.
