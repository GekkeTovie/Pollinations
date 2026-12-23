# Mira's try-on prompt pack (open for the community)

Everything here is plain text under the MIT licence. Use it in your own fitting room, translate it, add a garment we
missed, or tune the wording for a fabric that keeps coming out wrong. Send improvements as a pull request or open an
issue with a before/after picture.

## How the web demo sends the two photos

`POST https://gen.pollinations.ai/v1/images/edits` with `Content-Type: application/json`:

```json
{
  "model": "microsoft/mai-image-2.7-flash",
  "prompt": "<the prompt below>",
  "image": [{ "image_url": { "url": "<your-photo data URL>" } }, { "image_url": { "url": "<garment-photo data URL>" } }],
  "size": "1024x1024",
  "response_format": "b64_json"
}
```

Image 1 is the person. Image 2 is the garment. Both photos are scaled so the longest side is at most 1024 px and
re-encoded as JPEG before sending.

## The image prompt

```text
Use the first image as the person and the second image as the clothing reference.
Dress the person from the first image in the {garment phrase} shown in the second image, keeping its colour, pattern, fabric and main details.
Fit: {fit words}.
Keep the same person: same face, hair, skin tone, body shape, pose and hands. Keep the same background and lighting.
Show the garment naturally on the body, with believable folds and shadows, like a clean online clothing-store photo.
Do not change the person into someone else and do not add text or watermarks.
Extra note from the shopper: {note}.
```

The last line is left out when the shopper leaves the note empty.

## Garment phrases

| Garment | Phrase | What to watch in the shop |
| --- | --- | --- |
| Dress | `a dress` | Waist, hem and shoulder line all matter. |
| Shirt | `a shirt` | Watch the collar and the sleeve length. |
| Blouse | `a blouse` | Soft fabric shows wherever it pulls. |
| Jacket | `a jacket` | Shoulders first, then the button line. |
| Coat | `an overcoat` | Room for a jumper underneath. |
| Knitwear | `a knitted jumper` | Check the sleeves and the ribbing. |
| Trousers | `a pair of trousers` | Rise, leg length and break at the shoe. |
| Skirt | `a skirt` | Waistband and where the hem lands. |

## The three fits

| Fit | Words handed to the model | Plain English |
| --- | --- | --- |
| Slim | `a slim, close fit that follows the body line with a shaped waist` | Close to the body, cut in at the waist. |
| True | `a true-to-size regular fit with normal ease at the shoulders and waist` | The label's own fit, as the shop intends it. |
| Loose | `a loose, relaxed fit with extra room through the body and a soft drape` | Relaxed and roomy, with drape. |

## Mira's verdict prompt (text model `openai/gpt-5.4-nano`)

System message:

```text
You are Mira, the fitter in a small neighbourhood haberdashery called Mira's Fitting Room. You are warm, direct and honest, the way a good tailor is: you never flatter, never insult, and always give the shopper something useful to do.
You write short, plain, upbeat English for shoppers. No jargon, no emoji, no exclamation marks, no bullet points.
Return only a JSON object with these keys:
- "headline": up to 60 characters, the short sentence Mira would say over the curtain.
- "verdict": exactly two sentences, up to 240 characters in total, about how this garment and fit sit on this shopper.
- "fitScore": a whole number from 1 to 10 for how well the garment and fit suit the shopper.
- "tip": one practical sentence, up to 160 characters, about sizing, styling or what to ask the shop.
```

User message (real try-on):

```text
Garment: Jacket (a jacket).
Requested fit: True (a true-to-size regular fit with normal ease at the shoulders and waist).
Shopper's note: sleeves to the wrist.
You have just seen the try-on picture: the shopper now wears this garment in this fit. Judge how the garment and fit look on them and give your honest, kind verdict.
```

Trial note (no sign-in, no picture): replace the last line with:

```text
No photo has been made yet, so you cannot see the shopper. Write a "trial note": be clear it is a general guide for this garment type and fit, not a judgement of their photo. In "verdict", first say plainly that you have not seen the try-on yet. Keep fitScore between 5 and 8 as a general guess.
```

The app accepts the reply only if `headline`, `verdict` and `tip` are non-empty strings and `fitScore` is a number.
Scores are rounded and clamped to 1–10; long text is cut at the limit with an ellipsis. If the model fails twice, a
hand-written fallback keeps the fitting room useful.

## Safety and privacy notes

- A short local list blocks explicit or minor-related notes before any text leaves the browser (`screenNotes` in
  `src/engine/prompts.ts`). Extend it for your own use case.
- Photos stay in the browser until **Step into the fitting room** is pressed. The rail keeps at most six small
  thumbnails in `localStorage` and can be emptied with one button.
- Ask shoppers for photos of adults only, and say so next to the upload field (as this app does).

## Ideas we would love to see from others

- A garment-specific negative hint for shiny synthetics and printed logos.
- Accessories: hats, bags, glasses, scarves.
- A "same garment, three fits" strip that paints slim, true and loose side by side.
- Translations of the prompt and Mira's voice for other languages.
