export type NoticeTone = 'info' | 'warn' | 'error' | 'ok';

export interface Notice {
  tone: NoticeTone;
  text: string;
}
