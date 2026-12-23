import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import './styles.css';
import App from './App';
import { completeSignInFromUrl } from './engine/oauth';

// Handle the OAuth callback before React mounts so StrictMode cannot exchange the code twice.
async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const signInPending = params.has('code') || params.has('error');
  let signInOutcome = null;
  try {
    signInOutcome = await completeSignInFromUrl();
  } catch {
    signInOutcome = { error: 'Pollinations could not finish the sign-in. Try again.' };
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App signInOutcome={signInOutcome} signInPending={signInPending} />
    </StrictMode>,
  );
}

void boot();
