export const POLL_MS: number
export function createKeepAwake(deps: {
  powerSaveBlocker: { start(type: string): number; stop(id: number): void; isStarted(id: number): boolean }
  working: () => Promise<boolean>
  report?: (outcome: 'started' | 'ready', heldMs?: number) => void
  intervalMs?: number
  now?: () => number
}): { start(): void; stop(): void; check(): Promise<void>; holding(): boolean }
