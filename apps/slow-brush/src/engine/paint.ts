import { chatJson, PollinationsError, type ChatUsage } from './api';
import { buildScriptMessages } from '../data/painters';
import { validateScript, type DrawingScript, type PainterId, type ScriptCheck } from './script';

export interface PaintResult {
  script: DrawingScript;
  usage: ChatUsage;
  model: string;
  check: Pick<ScriptCheck, 'dropped' | 'clamped' | 'truncated'>;
}

/**
 * Ask the model for a drawing script, validate it, and return the checked script.
 * One call; chatJson retries once only when the reply is not valid JSON or fails validation.
 */
export async function requestPainting(
  token: string | null | undefined,
  painterId: PainterId,
  prompt: string,
  seed: number,
  { signal, fetchImpl }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<PaintResult> {
  const messages = buildScriptMessages(painterId, prompt, seed);
  let lastCheck: ScriptCheck | null = null;

  // chatJson retries once when the reply is not valid JSON or fails validation.
  const result = await chatJson<DrawingScript>({
    token,
    model: 'openai/gpt-5.4-nano',
    messages,
    maxTokens: 4200,
    reasoningEffort: 'minimal',
    signal,
    fetchImpl,
    validate: (value) => {
      const checked = validateScript(value, painterId);
      lastCheck = checked;
      return checked.ok && checked.script ? checked.script : null;
    },
  });
  const check = lastCheck as ScriptCheck | null;
  if (result.data && check?.ok) {
    return {
      script: result.data,
      usage: result.usage,
      model: result.model,
      check: { dropped: check.dropped, clamped: check.clamped, truncated: check.truncated },
    };
  }
  throw new PollinationsError('bad_output', 'The painter could not finish a usable drawing script. Try again with a simpler subject.');
}

/** Calm, human error copy for the studio. */
export function paintErrorMessage(error: unknown): string {
  if (error instanceof PollinationsError) {
    switch (error.code) {
      case 'needs_key':
      case 'unauthorized':
        return 'Sign in with Pollinations to let a resident painter take the easel.';
      case 'insufficient':
        return 'This painting was not allowed by your Pollinations key. Check your balance or model permissions in the dashboard.';
      case 'rate_limited':
        return 'The studio is busy right now. Wait a few seconds and press Paint again.';
      case 'timeout':
        return 'The painter took too long. Press Paint to try a new sitting.';
      case 'network':
        return 'Could not reach Pollinations. Check your connection and try again.';
      case 'bad_output':
        return error.message;
      default:
        return 'The studio hit a snag while painting. Try again in a moment.';
    }
  }
  return 'The studio hit a snag while painting. Try again in a moment.';
}
