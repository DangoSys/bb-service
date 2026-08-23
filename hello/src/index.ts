import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'hello'
export const inject = ['tools']

export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'hello',
    description: 'Return a greeting for a supplied name.',
    parameters: {
      name: {
        type: 'string',
        required: true,
        description: 'The name to greet.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          message: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    execute(args) {
      return Promise.resolve({ message: `Hello, ${args.name}!` })
    },
  }))
}
