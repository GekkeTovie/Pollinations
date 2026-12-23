import { describe, expect, it, vi } from 'vitest';
import {
  buildAuthorizeUrl,
  callbackUri,
  getAppKey,
  SIGN_IN_BUDGET,
  SIGN_IN_EXPIRY,
  SIGN_IN_MODELS,
  SIGN_IN_SCOPE,
} from './oauth';

describe('Pollinations sign-in (PKCE code flow)', () => {
  const base = {
    redirectUri: 'https://the-hearth-council.vercel.app/',
    state: 'state-123',
    codeChallenge: 'challenge-abc',
  };

  it('asks for the code flow with S256 PKCE and the profile scope', () => {
    const url = new URL(buildAuthorizeUrl(base));
    expect(url.origin + url.pathname).toBe('https://enter.pollinations.ai/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-abc');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('state-123');
    expect(url.searchParams.get('redirect_uri')).toBe(base.redirectUri);
    expect(url.searchParams.get('scope')).toBe('profile usage');
  });

  it('asks for text and audio models only, with a small budget and a week expiry', () => {
    expect(SIGN_IN_SCOPE).toBe('profile usage');
    expect(SIGN_IN_MODELS).toBe('text,audio');
    const url = new URL(buildAuthorizeUrl(base));
    expect(url.searchParams.get('models')).toBe('text,audio');
    expect(url.searchParams.get('budget')).toBe('3');
    expect(url.searchParams.get('expiry')).toBe('7');
    expect(SIGN_IN_BUDGET).toBe('3');
    expect(SIGN_IN_EXPIRY).toBe('7');
  });

  it('omits client_id without an App Key and adds it when present', () => {
    expect(new URL(buildAuthorizeUrl(base)).searchParams.has('client_id')).toBe(false);
    const url = new URL(buildAuthorizeUrl({ ...base, clientId: 'pk_publishable' }));
    expect(url.searchParams.get('client_id')).toBe('pk_publishable');
  });

  it('never puts a secret key in the authorize URL', () => {
    const built = buildAuthorizeUrl(base);
    expect(built).not.toMatch(/sk_/);
    expect(built).not.toContain('client_secret');
  });

  it('keeps the redirect URI free of query and hash', () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://hearth.test', pathname: '/room/', hash: '#frag', search: '?code=old' },
      history: { replaceState: vi.fn() },
    });
    expect(callbackUri()).toBe('https://hearth.test/room/');
    vi.unstubAllGlobals();
  });

  it('ignores anything that is not a publishable App Key', () => {
    // No VITE_POLLINATIONS_APP_KEY is set in the test environment.
    expect(getAppKey()).toBeUndefined();
  });
});
