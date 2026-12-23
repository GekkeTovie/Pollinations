# Shared app kit

Copy `api.ts` and `oauth.ts` into `src/engine/` of a quest app.

- `api.ts`: Pollinations client (chat, JSON chat with retry, image edits, embeddings, transcription,
  speech, Exa web search via MCP, cosine). Free text model `openai/gpt-5.4-nano` works without a key
  in trial mode; key-gated calls send the player's `sk_` token.
- `oauth.ts`: Pollinations Pay sign-in with OAuth code + PKCE (`beginSignIn`,
  `completeSignInFromUrl`, `getAuth`, `clearAuth`, `saveDraft`, `loadDraft`).
  Change the `models` list in `beginSignIn` to match what the app uses (e.g. `text,image`).
- `completeSignInFromUrl()` is async. Handle the callback before React mounts and pass the outcome in,
  so StrictMode cannot exchange the code twice:

```tsx
const params = new URLSearchParams(window.location.search);
const pending = params.has('code') || params.has('error');
const outcome = await completeSignInFromUrl();
createRoot(document.getElementById('root')!).render(<StrictMode><App signInOutcome={outcome} signInPending={pending} /></StrictMode>);
```

(If top-level await is awkward, wrap the mount in an async `boot()` function.)

Optional App Key: `VITE_POLLINATIONS_APP_KEY=pk_...`. Never put an `sk_` key in the frontend.
