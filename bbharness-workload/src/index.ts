/**
 * Buckyball workload-construction capability for the DeepSeek Harness.
 *
 * Contributes the domain playbook as a system-prompt section plus three tools:
 * `buckyball_model_info` (fetch a HuggingFace model's config),
 * `buckyball_catalog` (ground truth scan of the local buckyball repo), and
 * `buckyball_workload_audit` (read-only completion checks for the workload).
 * The agent uses those facts to construct and validate one ModelTest e2e
 * workload; this plugin supplies knowledge and repository grounding.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module bb-buckyball-agent-plugin
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { defineModelInfoTool } from './tools/model-info.ts'
import { defineCatalogTool } from './tools/catalog.ts'
import { defineWorkloadAuditTool } from './tools/workload-audit.ts'

export const name = 'tool-buckyball'
export const inject = ['tools', 'systemPrompt']

/** Buckyball plugin configuration. */
export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath?: string
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
}

/** Schemastery configuration for the buckyball plugin. */
export const Config: z<Config> = z.object({
  repoPath: z.string(),
  fetchTimeoutMs: z.number().default(30000),
})

/**
 * Resolve the buckyball checkout: the `repoPath` config field wins, the
 * BUCKYBALL_REPO environment variable is the fallback.
 */
function resolveRepoPath(config: Config): string {
  const repoPath = config.repoPath ?? process.env.BUCKYBALL_REPO
  if (repoPath === undefined || repoPath === '') {
    throw new Error(
      'tool-buckyball: set config.repoPath or the BUCKYBALL_REPO environment '
      + 'variable to the absolute path of the local buckyball checkout',
    )
  }
  return repoPath
}

/**
 * Register the prompt section and workload tools. Both registries dispose their
 * contributions with the calling fiber, so plain calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const resolved = { ...config, repoPath: resolveRepoPath(config) }
  ctx.systemPrompt.section({
    name: 'buckyball:workload',
    order: 60,
    text: playbookText(resolved.repoPath),
  })
  ctx.tools.register(defineModelInfoTool(resolved))
  ctx.tools.register(defineCatalogTool(resolved))
  ctx.tools.register(defineWorkloadAuditTool(resolved))
}
