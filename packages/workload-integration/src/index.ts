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
      readonly watchlist: readonly string[]
      readonly selected: string | undefined
    }
  }
}
function selectedRepoPath(ctx: Context): string {
  const repo = ctx.repos.selected
  if (repo === undefined) throw new Error('workload integration requires a selected repository')
  if (!ctx.repos.watchlist.includes(repo)) throw new Error('selected repository is not in the watchlist: ' + repo)
  const separator = repo.indexOf('/')
  if (separator <= 0 || separator === repo.length - 1)
    throw new Error('selected repository must use owner/name format: ' + repo)
  return ctx.repos.get(repo.slice(separator + 1))
}

export function apply(ctx: Context, config: Config): void {
  const buckyball = () => selectedRepoPath(ctx)
  ctx.systemPrompt.section({
    name: 'buckyball:workload',
    order: 60,
    text: () => (ctx.repos.selected === undefined ? '' : playbookText(buckyball())),
  })
  ctx.tools.register(defineModelInfoTool(config))
  ctx.tools.register(defineExistingModelsIndexTool(buckyball))
  ctx.tools.register(defineWorkloadAuditTool(buckyball))
}
