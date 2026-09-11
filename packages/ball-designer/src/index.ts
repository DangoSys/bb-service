/**
 * Buckyball new-ball design capability for the DeepSeek Harness.
 *
 * Contributes a minimal always-on prompt core (role identity and hard
 * boundaries) plus event-triggered prompts under `src/prompts/` — one
 * situation per file, each with its own trigger: hints after the grounding
 * tools succeed, success experience on audit ACCEPT and on a read-back CI
 * PASS, failure experience per failure situation (audit REQUIRES FIX, audit
 * tool error, delivery command failure, CI FAIL, manifest PRE-FAIL), and a
 * verification checklist on the delivery path — and three strictly read-only
 * tools: `buckyball_ball_index` (existing balls and their artifact/
 * registration layout), `buckyball_isa_occupancy` (the 7-bit funct7 occupancy
 * map), and `buckyball_ball_audit` (read-only acceptance check for a ball
 * against its target core). This is the slim variant of the plugin: it
 * carries NO execution tools — builds and simulations happen in the
 * CI-triggered verify-runner session, and this plugin's delivery endpoint is
 * `gh pr create`.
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
import { auditAcceptPromptText } from './prompts/1.0-audit-accept.prompts.ts'
import { ciPassPromptText } from './prompts/1.1-ci-pass.prompts.ts'
import { auditRejectPromptText } from './prompts/1.2-audit-reject.prompts.ts'
import { auditErrorPromptText } from './prompts/1.3-audit-error.prompts.ts'
import { deliveryFailPromptText } from './prompts/1.4-delivery-failure.prompts.ts'
import { ciFailPromptText } from './prompts/1.5-ci-fail.prompts.ts'
import { manifestPreFailPromptText } from './prompts/1.6-manifest-pre-fail.prompts.ts'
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

/** Delivery-path commands: pushing and opening/editing/readying the PR. */
const DELIVERY_COMMAND = /\bgit\s+push\b|\bgh\s+pr\s+(create|edit|ready)\b/

/**
 * Commands that read the PR thread back: the CI verification report arrives
 * as a PR review/comment, so these are how the verdict enters the session.
 * The verdict markers in the output (`PRE-FAIL` / `VERDICT: FAIL|PASS`) do
 * the precise gating; this pattern only names the lookup channel.
 */
const REPORT_LOOKUP = /\bgh\s+pr\s+view\b|\bgh\s+api\b[\s\S]*\/(comments|reviews)\b/

/** Extract the text payload of a tool result. */
function resultText(result: ToolExecutionResult): string {
  return result.content.map(block => (block.type === 'text' ? block.text : '')).join('\n')
}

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

    // [audit-accept prompt] after [audit ACCEPT]; [audit-reject prompt] after
    // [audit REQUIRES FIX]; [audit-error prompt] after [audit tool error] —
    // the check never ran, so the fix is in the invocation, not the ball.
    if (exec.name === 'buckyball_ball_audit') {
      const { ball, core } = exec.arguments as { ball?: string; core?: string }
      if (result.isError) {
        injectPrompt(auditErrorPromptText(ball ?? '<ball>', core ?? '<core>'))
        return
      }
      const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
      if (/"result"\s*:\s*"ACCEPT"/.test(resultText(result))) {
        injectPrompt(auditAcceptPromptText(repoPath, ball ?? '<ball>', core ?? '<core>'))
      } else {
        injectPrompt(auditRejectPromptText(repoPath, ball ?? '<ball>', core ?? '<core>'))
      }
      return
    }

    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      // [verify prompt] after a [successful delivery-path command];
      // [delivery-failure prompt] after a [failed one]. `git push` /
      // `gh pr edit` are the documented pre-`gh pr create` steps, so the
      // checklist lands before the PR is opened.
      if (DELIVERY_COMMAND.test(command)) {
        injectPrompt(result.isError ? deliveryFailPromptText(command) : verifyPromptText())
        return
      }
      // [report-consumption prompts] after [reading the PR thread back]: the
      // CI verdict marker in the report selects the experience — PRE-FAIL is
      // a manifest machine-check rejection, VERDICT: FAIL a run failure,
      // VERDICT: PASS a pass.
      if (result.isError || !REPORT_LOOKUP.test(command)) return
      const text = resultText(result)
      if (text.includes('PRE-FAIL')) injectPrompt(manifestPreFailPromptText())
      else if (text.includes('VERDICT: FAIL')) injectPrompt(ciFailPromptText(tryResolveRepoPath(ctx, config) ?? '$BB'))
      else if (text.includes('VERDICT: PASS')) injectPrompt(ciPassPromptText())
    }
  })
}
