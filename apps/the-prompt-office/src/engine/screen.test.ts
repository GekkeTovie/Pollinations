import { describe, expect, it } from 'vitest';
import { MIN_LENGTH, screenSubmission } from './screen';

describe('screenSubmission', () => {
  it('rejects an empty memo', () => {
    const result = screenSubmission('   \n  ');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('empty');
  });

  it('rejects a memo shorter than the minimum', () => {
    const result = screenSubmission('ok');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('short');
    expect(MIN_LENGTH).toBeGreaterThan(2);
  });

  it('accepts an ordinary submission', () => {
    const result = screenSubmission('Dear Toaster,\nI wrongly blamed you for my burnt crumpet.\nIt was the dial, not you, and I am truly sorry.');
    expect(result).toEqual({ ok: true, code: 'ok', message: '' });
  });

  it('flags threats without calling the model', () => {
    const result = screenSubmission('I will find you and hurt you after work.');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('flagged');
    expect(result.rule).toBe('threats or violence');
    expect(result.message).toContain('Personnel has flagged');
  });

  it('flags self-harm', () => {
    const result = screenSubmission('Some days at this desk I want to die, honestly.');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('flagged');
    expect(result.rule).toBe('self-harm');
  });

  it('flags hateful language', () => {
    const result = screenSubmission('Those people should go back to your country.');
    expect(result.ok).toBe(false);
    expect(result.rule).toBe('hate or slurs');
  });

  it('flags personal data such as an email or a phone number', () => {
    const email = screenSubmission('Please write to me at clerk@ministry.example about the toaster.');
    expect(email.ok).toBe(false);
    expect(email.rule).toBe('personal data or doxxing');
    const phone = screenSubmission('Call the clerk on 06 1234 5678 about the crumpet.');
    expect(phone.ok).toBe(false);
    expect(phone.rule).toBe('personal data or doxxing');
  });

  it('does not flag the ordinary office vocabulary', () => {
    expect(screenSubmission('Doris pushed the tea trolley down the corridor and the pigeon watched from the ledge.').ok).toBe(true);
    expect(screenSubmission('Number 1: Brew. Number 2: Pour. Number 3: Ask Doris. Number 4: Serve.').ok).toBe(true);
  });
});
