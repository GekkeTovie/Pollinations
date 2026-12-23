# Mira's Fitting Room — Chrome extension

A Manifest V3 extension that adds a **“Try it on with Mira”** button under large product photos. Click it on a shop
page and the fitting room opens in Chrome's side panel, with that product already on the hanger. Add a photo of
yourself, choose the fit, sign in with Pollinations, and Mira drapes the garment onto your photo and writes an honest
fit note.

## Load it unpacked (3 steps)

1. Download or clone this repository and keep the `extension/` folder somewhere you can find it.
2. Open `chrome://extensions` in Chrome, turn on **Developer mode** (top right), press **Load unpacked** and select the
   `extension/` folder.
3. Visit any shopping page with a large product photo. Wait a moment for the yellow **“Try it on with Mira”** button to
   appear under the photo and click it. The side panel opens. Add your own photo, click **Sign in with Pollinations**
   and approve the code on the Pollinations page. Then press **Step into the fitting room**.

You can also click the extension icon in the toolbar to open the fitting room directly and pick a garment photo by
hand.

## What happens when you press the button

The extension talks only to Pollinations:

| Step | Where | Model |
| --- | --- | --- |
| Sign in | `POST https://enter.pollinations.ai/api/device/code`, then `POST /api/device/token` (device flow, made for extensions) | — |
| Try-on picture | `POST https://gen.pollinations.ai/v1/images/edits` with your photo and the garment photo as data URLs | `microsoft/mai-image-2.7-flash` (quest credit, no `paid_only`) |
| Mira's verdict | `POST https://gen.pollinations.ai/v1/chat/completions` (JSON object reply) | `openai/gpt-5.4-nano` (quest credit) |

The access key is kept in `chrome.storage.session` for the browser session and is only sent to
`gen.pollinations.ai`. Your photos never go to a server of ours: there is no server of ours. They are copied into
memory, scaled to 1024 pixels in the panel, and sent to Pollinations only when you press **Step into the fitting room**.

## Why the permissions

- `sidePanel`: shows the fitting room next to the shop page.
- `storage`: keeps the signed-in key for the session, and hands the clicked product photo to the side panel.
- `gen.pollinations.ai` + `enter.pollinations.ai`: the only places your key and photos are sent.
- `https://*/*` (background only): copies the product photo you clicked into a data URL. Many shops block reading
  their images from a page script. If the copy fails, the panel says so and you can pick a garment photo by hand.
- Content script on all pages: adds the button under large product photos. It reads no page text and sends nothing
  except the image link of the photo you click, and only when you click.

## Files

| File | Role |
| --- | --- |
| `manifest.json` | Extension manifest (MV3) |
| `background.js` | Service worker: opens the side panel and copies the clicked product photo |
| `content.js` / `content.css` | Adds the “Try it on with Mira” button under large product photos |
| `panel.html` / `panel.css` / `panel.js` | The fitting room side panel, with device-flow sign-in |
| `icons/` | Toolbar and store icons (16, 48, 128 px) |

## Known limits

- Not published to the Chrome Web Store yet; it runs as an unpacked extension.
- Shops that render product photos as CSS backgrounds or canvas are not detected. Use the panel's own photo picker.
- The fitting room needs two photos and a signed-in Pollinations account with a little credit (quest credit works).
- Tested by loading the files and checking the manifests and syntax; a full manual click-through in a real Chrome
  profile on a real shop has not been recorded yet. See the main README's development status.
