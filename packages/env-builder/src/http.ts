export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export function statusOf(err: unknown): number {
  if (err instanceof HttpError) return err.status
  const msg = err instanceof Error ? err.message : String(err)
  if (msg.includes('bad path') || msg.includes('unknown environment')) return 404
  if (msg.includes('missing repo') || msg.includes('invalid repo ref') || msg.includes('invalid json')) return 400
  if (msg.includes('duplicate component') || msg.includes('path exists')) return 409
  if (msg.includes('git clone failed')) return 502
  return 500
}
