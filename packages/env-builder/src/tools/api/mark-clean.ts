import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import type { EnvStore } from '../../service/store.ts'
import { text } from '../libs/text.ts'

export function defineMarkCleanTool(ctx: Context, store: EnvStore) {
  return defineTool({
    name: 'env_mark_clean',
    description:
      'After filesystem cleanup succeeds, clear all environment and component session bindings together and mark the environment not running. This is the clean task’s success signal.',
    parameters: {
      env: { type: 'string', required: true, description: 'Environment id' },
    },
    output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
    execute: async args => {
      const env = store.markClean(args.env)
      ctx.emit('envBuilder/cleaned', env.id)
      return `cleaned ${env.id}`
    },
  })
}
