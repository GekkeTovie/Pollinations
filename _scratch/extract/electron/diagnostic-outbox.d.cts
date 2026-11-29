export function createDiagnosticOutbox(options: {
  file: string
  /** `accounts[i]`: the account signed in when `records[i]` was recorded, or null. */
  send(records: Record<string, unknown>[], accounts: (string | null)[]): Promise<boolean>
  now?: () => number
}): { flush(): Promise<void>; enqueue(record: Record<string, unknown>, account?: string | null): void }
