/**
 * Buckyball workload-construction capability for the DeepSeek Harness.
 *
 * Requires `ctx.repos` from `@dangosys/dsh-open-source-collaboration`. Call
 * `ensure_repo({ name: "buckyball" })` before workload tools that touch the tree.
 * @module dsh-workload-integration
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { defineModelInfoTool } from './tools/model-info.ts'
import { defineExistingModelsIndexTool } from './tools/existing-models-index.ts'
import { defineWorkloadAuditTool } from './tools/workload-audit.ts'

export const name = 'tool-workload-integration'
export const inject = ['tools', 'systemPrompt', 'repos']

export interface Config {
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
}

export const Config: z<Config> = z.object({
  fetchTimeoutMs: z.number().default(30000),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    repos: {
      path(name: string): string
      get(name: string): string
      ensure(name: string): string
    }
  }
}

export function apply(ctx: Context, config: Config): void {
  const buckyball = () => ctx.repos.get('buckyball')
  ctx.systemPrompt.section({
    name: 'buckyball:workload',
    order: 60,
    text: playbookText(ctx.repos.path('buckyball')),
  })
  ctx.tools.register(defineModelInfoTool(config))
  ctx.tools.register(defineExistingModelsIndexTool(buckyball))
  ctx.tools.register(defineWorkloadAuditTool(buckyball))
}
