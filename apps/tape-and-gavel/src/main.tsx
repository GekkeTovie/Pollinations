import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles.css';
import App from './App';
import { completeSignInFromUrl, type SignInOutcome } from './engine/oauth';

async function boot(): Promise<void> {
  let signInOutcome: SignInOutcome | null = null;
  try {
    // Handled before React mounts so StrictMode cannot exchange the code twice.
    signInOutcome = await completeSignInFromUrl();
  } catch {
    signInOutcome = { error: 'Sign-in could not complete. Try again; your record is still here.' };
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App signInOutcome={signInOutcome} />
    </StrictMode>,
  );
}

void boot();
