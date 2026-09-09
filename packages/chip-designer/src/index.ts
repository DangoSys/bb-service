/**
 * Buckyball new-chip design capability for the DeepSeek Harness.
 *
 * Contributes a minimal static prompt section (role identity and hard
 * boundaries) plus three strictly read-only tools: `buckyball_chip_index`
 * (existing chips and their topologies), `buckyball_core_ball_index` (core
 * manifests and per-balldomain ball registries), and `buckyball_chip_audit`
 * (read-only acceptance check for a new chip tree). Staged guidance is
 * event-triggered from `tools/result` (see src/prompts/): hints after the
 * index tools succeed, the delivery recipe after an audit ACCEPT, the failure
 * playbook after an audit REQUIRES FIX or a failed delivery/build command,
 * and the verification checklist around `git push` / `gh pr` delivery
 * commands. This is the slim variant of the plugin: it carries NO execution
 * tools — builds and simulations happen in the CI-triggered verify-runner
 * session, and this plugin's delivery endpoint is `gh pr create`.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-chip-designer
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { corePromptText } from './prompt.ts'
import { hintsPromptText } from './prompts/0-hints.prompts.js'
import { succExpPromptText } from './prompts/1.0-succ-exp.prompts.js'
import { failExpPromptText } from './prompts/1.1-fail-exp.prompts.js'
import { verifyPromptText } from './prompts/2-verify.prompts.js'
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

/** Delivery commands whose result gates the round (verify on success, failure playbook on error). */
const DELIVERY_COMMAND = /\bgh\s+pr\s+(?:create|edit|ready)\b|\bgit\s+push\b/
/** Build/simulation commands this plugin never runs itself — a failure means the workflow drifted. */
const BUILD_COMMAND = /\b(?:pnpm|npm|make|cmake|ninja|ctest|bebop-bemu)\b/

/**
 * Read the audit verdict out of the tool's canonical value (a JSON string,
 * per the tool's `output.schema`). Anything unexpected yields `undefined`.
 */
function auditVerdict(result: ToolExecutionResult): 'ACCEPT' | 'REQUIRES FIX' | undefined {
  if (result.isError || typeof result.value !== 'string') return undefined
  try {
    const parsed = JSON.parse(result.value) as { result?: unknown }
    return parsed.result === 'ACCEPT' || parsed.result === 'REQUIRES FIX' ? parsed.result : undefined
  } catch {
    return undefined
  }
}

/**
 * Register the prompt section, the event-triggered prompt injections, and the
 * read-only grounding/audit tools. Both registries dispose their
 * contributions with the calling fiber, so plain calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.systemPrompt.section({
    name: 'buckyball:chip-designer',
    order: 61,
    text: corePromptText(config.repoPath),
  })
  ctx.tools.register(defineChipIndexTool(config))
  ctx.tools.register(defineCoreBallIndexTool(config))
  ctx.tools.register(defineChipAuditTool(config))

  ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
    if (!exec.agent) return
    const agent = exec.agent
    const prepend = (text: string): void => {
      agent.inbox.prepend(
        'next-step',
        createUserMessage({
          content: [{ type: 'text', text }],
          source: { kind: 'plugin', plugin: 'chip-designer' },
        }),
      )
    }

    // [verify prompt] on a delivery command's success; [fail-exp prompt] on
    // its failure, and on any failed build-ish command (this plugin runs no
    // builds — a failing one means the workflow drifted off-script).
    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      if (DELIVERY_COMMAND.test(command)) {
        prepend(
          result.isError ? failExpPromptText(config.repoPath, command) : verifyPromptText(config.repoPath, command),
        )
      } else if (result.isError && BUILD_COMMAND.test(command)) {
        prepend(failExpPromptText(config.repoPath, command))
      }
      return
    }

    // [hints prompt] after a grounding index tool succeeds.
    if (exec.name === 'buckyball_chip_index' || exec.name === 'buckyball_core_ball_index') {
      if (!result.isError) prepend(hintsPromptText(exec.name, config.repoPath))
      return
    }

    // [succ-exp prompt] after an audit ACCEPT; [fail-exp prompt] after a
    // REQUIRES FIX or an errored audit.
    if (exec.name !== 'buckyball_chip_audit') return
    const { chip } = exec.arguments as { chip: string }
    const verdict = auditVerdict(result)
    prepend(
      verdict === 'ACCEPT'
        ? succExpPromptText(config.repoPath, chip)
        : failExpPromptText(config.repoPath, `buckyball_chip_audit(${chip})`),
    )
  })
}
