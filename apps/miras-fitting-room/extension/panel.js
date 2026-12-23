/* Mira's Fitting Room — side panel logic.
   Sign-in uses the Pollinations device flow (made for extensions and CLIs).
   The try-on calls /v1/images/edits with microsoft/mai-image-2.7-flash and
   Mira's verdict calls /v1/chat/completions with openai/gpt-5.4-nano. */

const ENTER_BASE = 'https://enter.pollinations.ai';
const GEN_BASE = 'https://gen.pollinations.ai';
const IMAGE_MODEL = 'microsoft/mai-image-2.7-flash';
const TEXT_MODEL = 'openai/gpt-5.4-nano';
const TOKEN_KEY = 'mira_token';
const PICKED_KEY = 'mira_picked';
const MAX_FILE = 8 * 1024 * 1024;

const GARMENTS = {
  dress: { label: 'Dress', phrase: 'a dress' },
  shirt: { label: 'Shirt', phrase: 'a shirt' },
  blouse: { label: 'Blouse', phrase: 'a blouse' },
  jacket: { label: 'Jacket', phrase: 'a jacket' },
  coat: { label: 'Coat', phrase: 'an overcoat' },
  knitwear: { label: 'Knitwear', phrase: 'a knitted jumper' },
  trousers: { label: 'Trousers', phrase: 'a pair of trousers' },
  skirt: { label: 'Skirt', phrase: 'a skirt' },
};

const FITS = {
  slim: { label: 'Slim', words: 'a slim, close fit that follows the body line with a shaped waist' },
  true: { label: 'True', words: 'a true-to-size regular fit with normal ease at the shoulders and waist' },
  loose: { label: 'Loose', words: 'a loose, relaxed fit with extra room through the body and a soft drape' },
};

const BLOCKED = ['nude', 'naked', 'undress', 'remove clothes', 'child', 'minor', 'underage', 'teen', 'schoolgirl', 'schoolboy'];

const $ = (id) => document.getElementById(id);

const state = {
  token: null,
  productDataUrl: null,
  userDataUrl: null,
  busy: false,
  pollTimer: null,
};

function showError(message) {
  const el = $('error');
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.textContent = message;
  el.hidden = false;
}

function refreshTryButton() {
  $('try-btn').disabled = state.busy || !state.token || !state.productDataUrl || !state.userDataUrl;
  $('try-btn').textContent = state.busy ? 'Mira is pinning the hem…' : 'Step into the fitting room';
}

/* ---------- sign-in (device flow) ---------- */

async function loadToken() {
  try {
    const stored = await chrome.storage.session.get(TOKEN_KEY);
    const value = stored[TOKEN_KEY];
    if (value && typeof value.token === 'string' && value.expiresAt > Date.now() + 30000) {
      state.token = value.token;
    } else {
      state.token = null;
    }
  } catch {
    state.token = null;
  }
  renderAuth();
}

function renderAuth() {
  const signedIn = Boolean(state.token);
  $('auth-state').textContent = signedIn
    ? 'Signed in. The try-on is paid from your own Pollinations balance.'
    : 'Sign in with Pollinations Pay so Mira can make the try-on picture from your own balance.';
  $('signin-btn').hidden = signedIn;
  if (signedIn) $('device-box').hidden = true;
  refreshTryButton();
}

async function startDeviceFlow() {
  showError(null);
  $('signin-btn').disabled = true;
  try {
    const response = await fetch(`${ENTER_BASE}/api/device/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.device_code !== 'string') {
      throw new Error('Pollinations did not start a sign-in. Try again in a moment.');
    }
    $('device-code').textContent = data.user_code || '';
    $('device-link').href = data.verification_uri_complete || data.verification_uri || `${ENTER_BASE}/device`;
    $('device-status').textContent = 'Waiting for your approval…';
    $('device-box').hidden = false;
    const interval = Math.max(5, Number(data.interval) || 5) * 1000;
    if (state.pollTimer) window.clearInterval(state.pollTimer);
    state.pollTimer = window.setInterval(() => void pollDeviceToken(data.device_code), interval);
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Sign-in could not start.');
  } finally {
    $('signin-btn').disabled = false;
  }
}

async function pollDeviceToken(deviceCode) {
  try {
    const response = await fetch(`${ENTER_BASE}/api/device/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_code: deviceCode }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && typeof data.access_token === 'string' && data.access_token.startsWith('sk_')) {
      if (state.pollTimer) window.clearInterval(state.pollTimer);
      state.pollTimer = null;
      const expiresIn = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 3600;
      state.token = data.access_token;
      await chrome.storage.session.set({ [TOKEN_KEY]: { token: state.token, expiresAt: Date.now() + expiresIn * 1000 } });
      $('device-box').hidden = true;
      renderAuth();
      return;
    }
    const code = typeof data.error === 'string' ? data.error : '';
    if (code === 'authorization_pending' || code === 'slow_down') return;
    if (state.pollTimer) window.clearInterval(state.pollTimer);
    state.pollTimer = null;
    $('device-status').textContent = code === 'access_denied' ? 'Sign-in was cancelled.' : 'That sign-in code expired. Press Sign in again.';
  } catch {
    // Network blip: keep polling until the code expires.
  }
}

/* ---------- photos ---------- */

function dataUrlToImage(dataUrl, maxSide = 1024) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const scale = longest > maxSide ? maxSide / longest : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('This browser cannot resize photos.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => reject(new Error('That picture did not open. Try another photo.'));
    img.src = dataUrl;
  });
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('That photo could not be read.'));
    reader.readAsDataURL(file);
  });
}

async function acceptProductDataUrl(raw) {
  try {
    const prepared = await dataUrlToImage(raw, 1024);
    state.productDataUrl = prepared;
    $('product-img').src = prepared;
    $('product-img').hidden = false;
    $('product-status').hidden = true;
  } catch (error) {
    state.productDataUrl = null;
    $('product-img').hidden = true;
    $('product-status').hidden = false;
    $('product-status').textContent = error instanceof Error ? error.message : 'The product photo could not be prepared.';
  }
  refreshTryButton();
}

async function handlePicked(picked) {
  if (!picked) return;
  state.productDataUrl = null;
  $('product-img').hidden = true;
  $('product-status').hidden = false;
  if (picked.loading) {
    $('product-status').textContent = 'Copying the product photo from the page…';
  } else if (picked.error) {
    $('product-status').textContent = `Could not copy the product photo (${picked.error}). Choose a garment photo below instead.`;
  } else if (picked.dataUrl) {
    await acceptProductDataUrl(picked.dataUrl);
  }
  refreshTryButton();
}

/* ---------- try-on ---------- */

function buildPrompt(garmentId, fitId, notes) {
  const garment = GARMENTS[garmentId] || GARMENTS.jacket;
  const fit = FITS[fitId] || FITS.true;
  const parts = [
    'Use the first image as the person and the second image as the clothing reference.',
    `Dress the person from the first image in the ${garment.phrase} shown in the second image, keeping its colour, pattern, fabric and main details.`,
    `Fit: ${fit.words}.`,
    'Keep the same person: same face, hair, skin tone, body shape, pose and hands. Keep the same background and lighting.',
    'Show the garment naturally on the body, with believable folds and shadows, like a clean online clothing-store photo.',
    'Do not change the person into someone else and do not add text or watermarks.',
  ];
  const clean = notes.replace(/\s+/g, ' ').trim().slice(0, 140);
  if (clean) parts.push(`Extra note from the shopper: ${clean}.`);
  return parts.join(' ');
}

function cleanNotes(notes) {
  const clean = notes.replace(/\s+/g, ' ').trim().slice(0, 140);
  const lower = clean.toLowerCase();
  if (BLOCKED.some((word) => lower.includes(word))) {
    throw new Error("Mira keeps the fitting room kind and grown-up: that note can't go to the model. Describe the fit instead.");
  }
  return clean;
}

async function runTryOn() {
  if (state.busy) return;
  showError(null);
  const notes = cleanNotes($('notes').value);
  const garmentId = $('garment').value;
  const fitId = $('fit').value;
  if (!state.token) {
    showError('Sign in with Pollinations first.');
    return;
  }
  if (!state.productDataUrl || !state.userDataUrl) {
    showError('Mira needs two photos: the garment and you.');
    return;
  }
  state.busy = true;
  refreshTryButton();
  try {
    const editResponse = await fetch(`${GEN_BASE}/v1/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt: buildPrompt(garmentId, fitId, notes),
        image: [{ image_url: { url: state.userDataUrl } }, { image_url: { url: state.productDataUrl } }],
        size: '1024x1024',
        response_format: 'b64_json',
      }),
    });
    const editData = await editResponse.json().catch(() => null);
    if (!editResponse.ok) {
      throw new Error(
        editResponse.status === 401
          ? 'Your Pollinations session has ended. Sign in again.'
          : (editData && editData.error && editData.error.message) || 'The image service could not make the try-on.',
      );
    }
    const first = editData && Array.isArray(editData.data) ? editData.data[0] : null;
    const imageUrl = first && typeof first.b64_json === 'string' ? `data:image/png;base64,${first.b64_json}` : first && first.url;
    if (!imageUrl) throw new Error('The image service returned no picture.');

    $('result-img').src = imageUrl;
    $('verdict-kicker').textContent = `${GARMENTS[garmentId]?.label || 'Garment'} · ${FITS[fitId]?.label || 'True'} fit`;
    $('verdict-headline').textContent = 'Mira is looking in the mirror…';
    $('verdict-text').textContent = '';
    $('verdict-tip').textContent = '';
    $('result-card').hidden = false;
    $('result-card').scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    let verdict = null;
    try {
      const verdictResponse = await fetch(`${GEN_BASE}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: TEXT_MODEL,
          max_tokens: 420,
          temperature: 0.6,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'You are Mira, the warm, direct and honest fitter in a small haberdashery. Write short, plain English, no emoji, no exclamation marks. Return only JSON: {"headline": string up to 60 chars, "verdict": exactly two sentences up to 240 chars, "fitScore": whole number 1-10, "tip": one practical sentence up to 160 chars}.',
            },
            {
              role: 'user',
              content: `Garment: ${GARMENTS[garmentId]?.label}. Requested fit: ${FITS[fitId]?.label}. ${notes ? `Shopper note: ${notes}.` : 'No extra note.'} You have just seen the try-on picture: the shopper now wears this garment in this fit. Give your honest, kind verdict.`,
            },
          ],
        }),
      });
      if (verdictResponse.ok) {
        const envelope = await verdictResponse.json();
        const text = envelope && envelope.choices && envelope.choices[0] && envelope.choices[0].message ? envelope.choices[0].message.content : '';
        try {
          const parsed = JSON.parse(String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, ''));
          if (parsed && typeof parsed.verdict === 'string' && typeof parsed.headline === 'string' && typeof parsed.tip === 'string') {
            const score = Math.min(10, Math.max(1, Math.round(Number(parsed.fitScore) || 6)));
            verdict = { headline: parsed.headline, verdict: parsed.verdict, tip: parsed.tip, fitScore: score };
          }
        } catch {
          verdict = null;
        }
      }
    } catch {
      verdict = null;
    }
    if (!verdict) {
      verdict = {
        headline: 'The mirror is holding its tongue',
        verdict: 'I could not put this fitting into words, but the picture is above. Look at the shoulders and the waist first.',
        fitScore: 6,
        tip: 'If it pulls across the chest or sags at the shoulders, try one size up or the next fit.',
      };
    }
    $('verdict-headline').textContent = verdict.headline;
    $('verdict-text').textContent = `${verdict.verdict} (Fit score ${verdict.fitScore}/10)`;
    $('verdict-tip').textContent = `Mira's tip: ${verdict.tip}`;
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The fitting room could not finish. Try again.');
  } finally {
    state.busy = false;
    refreshTryButton();
  }
}

/* ---------- wire up ---------- */

$('signin-btn').addEventListener('click', () => void startDeviceFlow());
$('try-btn').addEventListener('click', () => void runTryOn());

$('product-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > MAX_FILE) {
    showError('Pick a JPG, PNG or WebP photo under 8 MB.');
    return;
  }
  showError(null);
  try {
    await acceptProductDataUrl(await readFile(file));
  } catch (error) {
    showError(error instanceof Error ? error.message : 'That photo could not be read.');
  }
});

$('you-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > MAX_FILE) {
    showError('Pick a JPG, PNG or WebP photo under 8 MB.');
    return;
  }
  showError(null);
  try {
    state.userDataUrl = await dataUrlToImage(await readFile(file), 1024);
    $('you-img').src = state.userDataUrl;
    $('you-img').hidden = false;
    $('you-status').hidden = true;
    refreshTryButton();
  } catch (error) {
    showError(error instanceof Error ? error.message : 'That photo could not be read.');
  }
});

chrome.storage.session.get(PICKED_KEY).then((stored) => {
  const picked = stored[PICKED_KEY];
  if (picked && picked.at && Date.now() - picked.at < 10 * 60 * 1000) void handlePicked(picked);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[PICKED_KEY]) void handlePicked(changes[PICKED_KEY].newValue);
});

void loadToken();
