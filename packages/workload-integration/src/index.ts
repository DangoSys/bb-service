/**
 * Buckyball workload-construction capability for the DeepSeek Harness.
 *
 * Contributes the domain playbook as a system-prompt section plus three tools:
 * `buckyball_model_info` (fetch a HuggingFace model repo snapshot),
 * `buckyball_existing_models_index` (list existing local e2e models), and
 * `buckyball_workload_audit` (read-only completion checks for the workload).
 * The agent uses those facts to construct and validate one ModelTest e2e
 * workload; this plugin supplies knowledge and repository grounding.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-workload-integration
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { defineModelInfoTool } from './tools/model-info.ts'
import { defineExistingModelsIndexTool } from './tools/existing-models-index.ts'
import { defineWorkloadAuditTool } from './tools/workload-audit.ts'

export const name = 'tool-workload-integration'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
}

/** Schemastery configuration for the buckyball plugin. */
export const Config: z<Config> = z.object({
  // `.required()`: the schemastery fork only rejects missing keys carrying
  // meta.required, and repoPath is load-bearing — without it every tool would
  // resolve a bogus repoPath instead of failing at load time.
  repoPath: z.string().required(),
  fetchTimeoutMs: z.number().default(30000),
})

/**
 * Register the prompt section and workload tools. Both registries dispose their
 * contributions with the calling fiber, so plain calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.systemPrompt.section({
    name: 'buckyball:workload',
    order: 60,
    text: playbookText(config.repoPath),
  })
  ctx.tools.register(defineModelInfoTool(config))
  ctx.tools.register(defineExistingModelsIndexTool(config))
  ctx.tools.register(defineWorkloadAuditTool(config))
}
