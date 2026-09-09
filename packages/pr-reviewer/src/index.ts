/**
 * Buckyball PR pre-submission content-review capability for the DeepSeek Harness.
 *
 * Pure prompt plugin: contributes the review playbook as one system-prompt
 * section and registers no tools. The agent executes the four `review-<stage>`
 * skills against the diff and stage supplied by the caller; this plugin only
 * supplies the playbook discipline and the live-repo path.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-pr-reviewer
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'

export const name = 'pr-reviewer'
export const inject = ['systemPrompt']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** Schemastery configuration for the pr-reviewer plugin. */
export const Config: z<Config> = z.object({
  // `.required()`: repoPath is load-bearing — the playbook grounds out-of-diff
  // facts in the live repo, so a missing key fails at load time instead of
  // letting every review run against a bogus path.
  repoPath: z.string().required(),
})

/**
 * Register the review playbook prompt section.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.systemPrompt.section({
    name: 'buckyball:pr-review',
    order: 90,
    text: playbookText(config.repoPath),
  })
}
