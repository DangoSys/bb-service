/**
 * Buckyball new-chip design capability for the DeepSeek Harness.
 *
 * Contributes the chip-designer playbook as a system-prompt section plus three
 * strictly read-only tools: `buckyball_chip_index` (existing chips and their
 * topologies), `buckyball_core_ball_index` (core manifests and per-balldomain
 * ball registries), and `buckyball_chip_audit` (read-only acceptance check for
 * a new chip tree). This is the slim variant of the plugin: it carries NO
 * execution tools — builds and simulations happen in the CI-triggered
 * verify-runner session, and this plugin's delivery endpoint is `gh pr create`.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-chip-designer
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { defineChipAuditTool } from './tools/chip-audit.ts'
import { defineChipIndexTool } from './tools/chip-index.ts'
import { defineCoreBallIndexTool } from './tools/core-ball-index.ts'

export const name = 'tool-chip-designer'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** Schemastery configuration for the chip-designer plugin. */
export const Config: z<Config> = z.object({
  // `.required()`: the schemastery fork only rejects missing keys carrying
  // meta.required, and repoPath is load-bearing — without it every tool would
  // resolve a bogus repoPath instead of failing at load time.
  repoPath: z.string().required(),
})

/**
 * Register the prompt section and the read-only grounding/audit tools. Both
 * registries dispose their contributions with the calling fiber, so plain
 * calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.systemPrompt.section({
    name: 'buckyball:chip-designer',
    order: 61,
    text: playbookText(config.repoPath),
  })
  ctx.tools.register(defineChipIndexTool(config))
  ctx.tools.register(defineCoreBallIndexTool(config))
  ctx.tools.register(defineChipAuditTool(config))
}
