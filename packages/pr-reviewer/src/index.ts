/**
 * Buckyball PR pre-submission content-review capability for the DeepSeek Harness.
 *
 * Prompt-first plugin: contributes the static core of the review playbook as
 * one system-prompt section and registers no tools. The agent executes the
 * four `review-<stage>` skills against the diff and stage supplied by the
 * caller; this plugin supplies the playbook discipline and the live-repo path.
 *
 * Event-triggered prompts follow the upstream env-builder convention
 * (`ctx.on('tools/result')` + `inbox.prepend('next-step', …)`). The observable
 * events of a review are the `skill` loads and the read-only live-repo lookups
 * (the review request itself arrives as plain prompt text, and the VERDICT
 * leaves as the final answer — neither is a tool event, which is why the
 * input/output contract stays in the static core): hints after a
 * `review-<stage>` skill loads, success-experience after a green
 * `git show`/`git ls-tree` cross-check, failure-experience after a failed
 * skill load or lookup.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-pr-reviewer
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { hintsPromptText } from './prompts/0-hints.prompts.ts'
import { succExpPromptText } from './prompts/1.0-succ-exp.prompts.ts'
import { failExpPromptText } from './prompts/1.1-fail-exp.prompts.ts'
import { playbookText } from './prompt.ts'

export const name = 'pr-reviewer'
export const inject = ['systemPrompt', 'tools']

export interface Config {
  /** Explicit buckyball checkout path for headless/CI profiles; the env-builder selection supplies it otherwise. */
  repoPath?: string
}

/** Schemastery configuration for the pr-reviewer plugin. */
export const Config: z<Config> = z.object({
  // repoPath stays optional: interactive sessions take the checkout from the
  // env-builder selection (the playbook speaks of the symbolic `$BB`); the key
  // is the explicit override for headless/CI profiles without env-builder.
  repoPath: z.string().description('buckyball checkout path override for headless/CI profiles'),
})

/** The four stage skills of the review flow. */
const REVIEW_SKILL = /^review-(workload|chip|ball|verify)$/

/**
 * Read-only live-repo cross-check commands the playbook allows. `grep`/`find`
 * exit 1 on no match, which surfaces as an error result — handled as the fact
 * "not present" by the fail-exp prompt, not as a failure.
 */
const LIVE_REPO_LOOKUP = /^\s*(git\s+(show|ls-tree|log|diff)\b|grep\b|sed\b|find\b|cat\b)/

/** Narrower subset whose success means an out-of-diff fact was produced. */
const FACT_LOOKUP = /^\s*git\s+(show|ls-tree)\b/

/** Prepend one plugin-sourced next-step message to the executing agent's inbox. */
function prependPrompt(exec: ToolExecution, text: string): void {
  exec.agent?.inbox.prepend(
    'next-step',
    createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'plugin', plugin: 'pr-reviewer' },
    }),
  )
}

/**
 * Register the static review playbook core and the event-triggered prompts.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.systemPrompt.section({
    name: 'buckyball:pr-review',
    order: 90,
    text: playbookText(config.repoPath),
  })

  ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
    if (!exec.agent) return

    // [hints prompt] after a [review-<stage> skill load success] — the checks
    // are in context, execution discipline applies from here;
    // [fail-exp prompt] after a [skill load failure].
    if (exec.name === 'skill') {
      const { name: skillName } = exec.arguments as { name: string }
      if (!REVIEW_SKILL.test(skillName)) return
      prependPrompt(
        exec,
        result.isError ? failExpPromptText(`skill(${skillName}) 加载失败`) : hintsPromptText(skillName),
      )
      return
    }

    // [succ-exp prompt] after a [git show / git ls-tree success] — an
    // out-of-diff fact was produced, record it verbatim for the report;
    // [fail-exp prompt] after a [read-only lookup failure] — a grep/find
    // no-match included: it is the fact "not present", never a guess license.
    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      if (result.isError) {
        if (LIVE_REPO_LOOKUP.test(command)) prependPrompt(exec, failExpPromptText(`只读核对失败：${command}`))
        return
      }
      if (FACT_LOOKUP.test(command)) prependPrompt(exec, succExpPromptText())
    }
  })
}
