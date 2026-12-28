import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import './styles.css';
import App from './App';
import { completeSignInFromUrl, getAuth } from './engine/oauth';

// Handle the OAuth callback before React mounts so StrictMode cannot exchange the code twice.
async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const signInPending = params.has('code') || params.has('error');
  const signInOutcome = signInPending ? await completeSignInFromUrl() : null;
  const root = createRoot(document.getElementById('root')!);
  root.render(
    <StrictMode>
      <App initialAuth={getAuth()} signInOutcome={signInOutcome} signInPending={signInPending} />
    </StrictMode>,
  );
}

void boot();
