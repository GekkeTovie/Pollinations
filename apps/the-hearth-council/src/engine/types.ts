export type RegularVoiceId = 'ilse' | 'ansel' | 'nia' | 'tobias' | 'rook';
export type VoiceId = RegularVoiceId | 'keeper';

export type EmblemName = 'ferry' | 'lamp' | 'pin' | 'anchor' | 'letter' | 'flame';

export type Phase = 'idle' | 'running' | 'done' | 'stalled';

export interface Voice {
  id: VoiceId;
  name: string;
  role: string;
  /** Short note printed under the name on the seat card. */
  seat: string;
  /** Two sentences for the cast card and the picker. */
  blurb: string;
  /** Voice name for POST /v1/audio/speech (openai/tts-1). */
  ttsVoice: string;
  emblem: EmblemName;
  /** Accent colour used on paper cards and seats (CSS colour). */
  accent: string;
  /** System prompt for this regular. Empty for the Keeper, who uses keeperSystem(). */
  system: string;
}

export interface KeeperNote {
  commonThread: string;
  whereItSplits: string;
  oneThingToTry: string;
  closingLine: string;
}

export interface CouncilAnswer {
  voiceId: Exclude<VoiceId, 'keeper'>;
  text: string;
  words: number;
  model: string;
  promptTokens: number;
  completionTokens: number;
}

export interface CouncilResult {
  question: string;
  answers: CouncilAnswer[];
  keeper: KeeperNote;
  keeperModel: string;
  model: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}
