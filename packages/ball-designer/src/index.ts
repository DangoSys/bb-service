/**
 * Buckyball new-ball design capability for the DeepSeek Harness.
 *
 * Contributes a minimal always-on prompt core (role identity and hard
 * boundaries) plus event-triggered prompts under `src/prompts/` — hints after
 * the grounding tools succeed, success/failure experience around
 * `buckyball_ball_audit`, and a verification checklist on the delivery path —
 * and three strictly read-only tools: `buckyball_ball_index` (existing balls
 * and their artifact/registration layout), `buckyball_isa_occupancy` (the
 * 7-bit funct7 occupancy map), and `buckyball_ball_audit` (read-only
 * acceptance check for a ball against its target core). This is the slim
 * variant of the plugin: it carries NO execution tools — builds and
 * simulations happen in the CI-triggered verify-runner session, and this
 * plugin's delivery endpoint is `gh pr create`.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-ball-designer
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { playbookText } from './prompt.ts'
import { hintsPromptText } from './prompts/0-hints.prompts.ts'
import { succExpPromptText } from './prompts/1.0-succ-exp.prompts.ts'
import { failExpPromptText } from './prompts/1.1-fail-exp.prompts.ts'
import { verifyPromptText } from './prompts/2-verify.prompts.ts'
import { tryResolveRepoPath } from './repo-path.ts'
import { defineBallAuditTool } from './tools/ball-audit.ts'
import { defineBallIndexTool } from './tools/ball-index.ts'
import { defineIsaOccupancyTool } from './tools/isa-occupancy.ts'

export const name = 'tool-ball-designer'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Explicit buckyball checkout path for headless/CI profiles; the env-builder selection supplies it otherwise. */
  repoPath?: string
}

/** Schemastery configuration for the ball-designer plugin. */
export const Config: z<Config> = z.object({
  // repoPath stays optional: interactive sessions resolve the checkout from
  // the env-builder selection at tool-call time; the key is the explicit
  // override for headless/CI profiles without env-builder.
  repoPath: z.string().description('buckyball checkout path override for headless/CI profiles'),
})

/**
 * Register the static prompt core, the event-triggered prompts, and the
 * read-only grounding/audit tools. Both registries dispose their contributions
 * with the calling fiber, so plain calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  // The static core is composed at load: only an explicit repoPath override is
  // embedded (the env-builder selection is runtime state that would go stale
  // in a static section); without one the text speaks of the symbolic `$BB`.
  ctx.systemPrompt.section({
    name: 'buckyball:ball-designer',
    // Order 62: the workload band sits at 60 and chip-designer at 61, so the
    // ball-designer core lands directly after its upstream consumer.
    // (The verify-runner CI-session section also carries 62; the two plugins
    // target different session types and are not composed in one session.)
    order: 62,
    text: playbookText(config.repoPath),
  })
  ctx.tools.register(defineBallIndexTool(ctx, config))
  ctx.tools.register(defineIsaOccupancyTool(ctx, config))
  ctx.tools.register(defineBallAuditTool(ctx, config))

  ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
    if (!exec.agent) return
    const agent = exec.agent
    const injectPrompt = (text: string): void => {
      agent.inbox.prepend(
        'next-step',
        createUserMessage({
          content: [{ type: 'text', text }],
          source: { kind: 'plugin', plugin: 'ball-designer' },
        }),
      )
    }

    // [hints prompt] after a [grounding tool success]: the inventory/occupancy
    // facts are in, so the next step is skill discovery plus the stage-0
    // contract lock and the stage map.
    if (exec.name === 'buckyball_ball_index' || exec.name === 'buckyball_isa_occupancy') {
      if (result.isError) return
      injectPrompt(hintsPromptText(tryResolveRepoPath(ctx, config) ?? '$BB'))
      return
    }

    // [succ-exp prompt] after [audit ACCEPT]; [fail-exp prompt] after
    // [audit REQUIRES FIX or tool error].
    if (exec.name === 'buckyball_ball_audit') {
      const { ball, core } = exec.arguments as { ball?: string; core?: string }
      const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
      if (result.isError) {
        injectPrompt(failExpPromptText(repoPath, `buckyball_ball_audit(${ball}, ${core})`))
        return
      }
      const text = result.content.map(block => (block.type === 'text' ? block.text : '')).join('\n')
      if (/"result"\s*:\s*"ACCEPT"/.test(text)) {
        injectPrompt(succExpPromptText(repoPath, ball ?? '<ball>', core ?? '<core>'))
      } else {
        injectPrompt(failExpPromptText(repoPath, `buckyball_ball_audit REQUIRES FIX (${ball}, ${core})`))
      }
      return
    }

    // [verify prompt] after a [successful delivery-path command];
    // [fail-exp prompt] after a [failed one]. `git push` / `gh pr edit` are
    // the documented pre-`gh pr create` steps, so the checklist lands before
    // the PR is opened; a failed delivery command gets the failure playbook.
    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      if (!/\bgit\s+push\b/.test(command) && !/\bgh\s+pr\s+(create|edit|ready)\b/.test(command)) return
      const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
      injectPrompt(result.isError ? failExpPromptText(repoPath, command) : verifyPromptText())
    }
  })
}
