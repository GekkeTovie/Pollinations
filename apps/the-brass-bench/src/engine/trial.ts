/**
 * Signed-out trial counter for The Brass Bench.
 *
 * Two questions to Nell are free per tab. The count lives in sessionStorage so
 * a reload or the OAuth round trip cannot hand out a fresh pair of questions.
 * It is not tied to money or identity and disappears when the tab closes.
 */
import { TRIAL_LIMIT } from './nell';

export const TRIAL_KEY = 'app_trial_v1';

function store(): Storage | null {
  try {
    return globalThis.sessionStorage;
  } catch {
    return null;
  }
}

/** Signed-out questions already used in this tab (0..TRIAL_LIMIT). */
export function loadTrialUsed(): number {
  const session = store();
  if (!session) return 0;
  try {
    const raw = session.getItem(TRIAL_KEY);
    if (!raw) return 0;
    const value = Number.parseInt(raw, 10);
    if (!Number.isFinite(value) || value < 0) return 0;
    return Math.min(value, TRIAL_LIMIT);
  } catch {
    return 0;
  }
}

/** Remember how many trial questions have been used in this tab. Never throws. */
export function saveTrialUsed(count: number): void {
  const session = store();
  if (!session) return;
  try {
    const clean = Math.max(0, Math.min(TRIAL_LIMIT, Math.floor(count)));
    session.setItem(TRIAL_KEY, String(clean));
  } catch {
    // Blocked or full storage must not break the bench.
  }
}
