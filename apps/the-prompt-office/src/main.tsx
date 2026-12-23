import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource/courier-prime/400.css';
import '@fontsource/courier-prime/400-italic.css';
import '@fontsource/courier-prime/700.css';
import './styles.css';
import App from './App';
import { completeSignInFromUrl } from './engine/oauth';

// Handle the OAuth callback before React mounts so StrictMode cannot exchange the code twice.
async function boot(): Promise<void> {
  const callbackParams = new URLSearchParams(window.location.search);
  const signInPending = callbackParams.has('code') || callbackParams.has('error');
  const signInOutcome = await completeSignInFromUrl();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App signInOutcome={signInOutcome} signInPending={signInPending} />
    </StrictMode>,
  );
}

void boot();
