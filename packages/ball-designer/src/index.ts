/**
 * Buckyball new-ball design capability for the DeepSeek Harness.
 *
 * Contributes the ball-designer playbook as a system-prompt section plus three
 * strictly read-only tools: `buckyball_ball_index` (existing balls and their
 * artifact/registration layout), `buckyball_isa_occupancy` (the 7-bit funct7
 * occupancy map), and `buckyball_ball_audit` (read-only acceptance check for a
 * ball against its target core). This is the slim variant of the plugin: it
 * carries NO execution tools — builds and simulations happen in the
 * CI-triggered verify-runner session, and this plugin's delivery endpoint is
 * `gh pr create`.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-ball-designer
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { defineBallAuditTool } from './tools/ball-audit.ts'
import { defineBallIndexTool } from './tools/ball-index.ts'
import { defineIsaOccupancyTool } from './tools/isa-occupancy.ts'

export const name = 'tool-ball-designer'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** Schemastery configuration for the ball-designer plugin. */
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
    name: 'buckyball:ball-designer',
    // Order 62: the workload band sits at 60 and chip-designer at 61, so the
    // ball-designer playbook lands directly after its upstream consumer.
    // (The verify-runner CI-session section also carries 62; the two plugins
    // target different session types and are not composed in one session.)
    order: 62,
    text: playbookText(config.repoPath),
  })
  ctx.tools.register(defineBallIndexTool(config))
  ctx.tools.register(defineIsaOccupancyTool(config))
  ctx.tools.register(defineBallAuditTool(config))
}
