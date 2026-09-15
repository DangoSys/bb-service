import type { Context } from '@deepseek-ai/cordis'
import type {} from '@dangosys/dsh-env-builder'

export function resolveRepoPath(ctx: Context, sessionId: string): string {
  return ctx.envBuilder.store.ensureComponent('buckyball', sessionId)
}
