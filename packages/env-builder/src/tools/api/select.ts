import { defineTool } from '@deepseek-ai/dsh-tools'
import type { EnvStore } from '../../service/store.ts'
import { text } from '../libs/text.ts'

export function defineSelectTool(store: EnvStore) {
  return defineTool({
    name: 'env_select',
    description:
      'Select the environment shown in the UI. Tool execution uses the calling session’s environment binding.',
    parameters: {
      env: { type: 'string', required: true, description: 'Environment id' },
    },
    output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
    execute: async args => {
      store.select(args.env)
      return `selected ${args.env}`
    },
  })
}
