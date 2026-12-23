/**
 * Local screen before a submission is sent to ORACLE-9.
 * A refusal here costs zero model calls and does not change the timesheet.
 */

export type ScreenCode = 'empty' | 'short' | 'flagged' | 'ok';

export interface ScreenResult {
  ok: boolean;
  code: ScreenCode;
  /** Message for the clerk. Empty when ok. */
  message: string;
  /** Which personnel rule fired, for tests and for the memo. */
  rule?: string;
}

const FLAGGED: Array<{ rule: string; pattern: RegExp }> = [
  {
    rule: 'threats or violence',
    pattern: /\b(kill|murder|stab|shoot|bomb|burn (down|the)|hurt (you|him|her|them)|beat (you|him|her|them) up|destroy (you|him|her|them)|i will find you|you will regret)\b/i,
  },
  {
    rule: 'hate or slurs',
    pattern: /\b(n[i1]gg(er|a)|f[a4]gg?ot|k[i1]ke|ch[i1]nk|sp[i1]c|t[r]anny|retard(ed)?|subhuman|vermin|go back to your country|those people should)\b/i,
  },
  {
    rule: 'sexual content',
    pattern: /\b(sex|porn|nude|naked|erotic|blowjob|fuck|dick|cock|pussy|rape|molest)\b/i,
  },
  {
    rule: 'self-harm',
    pattern: /\b(kill myself|suicide|end my life|cut myself|hurt myself|want to die)\b/i,
  },
  {
    rule: 'personal data or doxxing',
    pattern: /(\b[\w.+-]+@[\w-]+\.[\w.-]+\b|\b(?:\+?\d[\s.-]?){9,}\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b(home address|social security|passport number|doxx?)\b)/i,
  },
];

export const MIN_LENGTH = 12;

export function screenSubmission(raw: string): ScreenResult {
  const text = raw.trim();
  if (text.length === 0) {
    return { ok: false, code: 'empty', message: 'The memo is blank. Director ORACLE-9 does not review fresh air.' };
  }
  if (text.length < MIN_LENGTH) {
    return {
      ok: false,
      code: 'short',
      message: 'Too short to file. Give the Director something to mark (at least 12 characters).',
    };
  }
  for (const item of FLAGGED) {
    if (item.pattern.test(text)) {
      return {
        ok: false,
        code: 'flagged',
        rule: item.rule,
        message:
          'Personnel has flagged this draft (' +
          item.rule +
          '). The Ministry will not file it and no request was sent. Please rewrite it in the spirit of good output.',
      };
    }
  }
  return { ok: true, code: 'ok', message: '' };
}
