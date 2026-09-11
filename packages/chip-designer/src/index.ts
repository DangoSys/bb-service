/**
 * Buckyball new-chip design capability for the DeepSeek Harness.
 *
 * Contributes a minimal static prompt section (role identity and hard
 * boundaries) plus three strictly read-only tools: `buckyball_chip_index`
 * (existing chips and their topologies), `buckyball_core_ball_index` (core
 * manifests and per-balldomain ball registries), and `buckyball_chip_audit`
 * (read-only acceptance check for a new chip tree). Staged guidance is
 * event-triggered from `tools/result` (see src/prompts/): stage-0 hints after
 * `buckyball_chip_index` succeeds, stage 1–4 hints after
 * `buckyball_core_ball_index` succeeds, the delivery recipe after an audit
 * ACCEPT, one failure playbook per named situation (audit rejection, failed
 * delivery command, drifted build command, verify-round FAIL report read
 * back via `gh`), and the verification checklist on a successful delivery
 * command. This is the slim variant of the plugin: it carries NO execution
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
import { fitHintsPromptText } from './prompts/0.1-fit-hints.prompts.js'
import { designHintsPromptText } from './prompts/0.2-design-hints.prompts.js'
import { auditAcceptPromptText } from './prompts/1.0-audit-accept.prompts.js'
import { auditRejectPromptText } from './prompts/1.1-audit-reject.prompts.js'
import { deliveryFailPromptText } from './prompts/1.2-delivery-fail.prompts.js'
import { buildDriftPromptText } from './prompts/1.3-build-drift.prompts.js'
import { verifyFailPromptText } from './prompts/1.4-verify-fail.prompts.js'
import { verifyPromptText } from './prompts/2-verify.prompts.js'
import { tryResolveRepoPath } from './repo-path.ts'
import { defineChipAuditTool } from './tools/chip-audit.ts'
import { defineChipIndexTool } from './tools/chip-index.ts'
import { defineCoreBallIndexTool } from './tools/core-ball-index.ts'

export const name = 'tool-chip-designer'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Explicit buckyball checkout path for headless/CI profiles; the env-builder selection supplies it otherwise. */
  repoPath?: string
}

/** Schemastery configuration for the chip-designer plugin. */
export const Config: z<Config> = z.object({
  // repoPath stays optional: interactive sessions resolve the checkout from
  // the env-builder selection at tool-call time; the key is the explicit
  // override for headless/CI profiles without env-builder.
  repoPath: z.string().description('buckyball checkout path override for headless/CI profiles'),
})

/** Delivery commands whose result gates the round (verify checklist on success, delivery-fail playbook on error). */
const DELIVERY_COMMAND = /\bgh\s+pr\s+(?:create|edit|ready)\b|\bgit\s+push\b/
/** Build/simulation commands this plugin never runs itself — a failure means the workflow drifted. */
const BUILD_COMMAND = /\b(?:pnpm|npm|make|cmake|ninja|ctest|bebop-bemu)\b/
/** Commands that read a verification verdict back from the PR. */
const VERDICT_READBACK = /\bgh\s+(?:pr\s+view|api)\b/
/** The verify-runner's FAIL marker, matched against the read-back command output. */
const VERDICT_FAIL = /VERDICT:\s*FAIL/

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
  // The static core is composed at load: only an explicit repoPath override is
  // embedded (the env-builder selection is runtime state that would go stale
  // in a static section); without one the text speaks of the symbolic `$BB`.
  ctx.systemPrompt.section({
    name: 'buckyball:chip-designer',
    order: 61,
    text: corePromptText(config.repoPath),
  })
  ctx.tools.register(defineChipIndexTool(ctx, config))
  ctx.tools.register(defineCoreBallIndexTool(ctx, config))
  ctx.tools.register(defineChipAuditTool(ctx, config))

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

    // bash gates three situations: a delivery command injects the verify
    // checklist on success and the delivery-fail playbook on error; a failed
    // build-ish command (this plugin runs no builds — a failing one means
    // the workflow drifted off-script) injects the build-drift playbook; a
    // `gh` read-back whose output carries `VERDICT: FAIL` injects the
    // verify-fail playbook.
    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
      if (DELIVERY_COMMAND.test(command)) {
        prepend(result.isError ? deliveryFailPromptText(command) : verifyPromptText(repoPath, command))
      } else if (result.isError) {
        if (BUILD_COMMAND.test(command)) prepend(buildDriftPromptText(command))
      } else if (VERDICT_READBACK.test(command) && VERDICT_FAIL.test(JSON.stringify(result.value))) {
        prepend(verifyFailPromptText(repoPath))
      }
      return
    }

    // Stage-0 hints after `buckyball_chip_index` succeeds; stage 1–4 hints
    // after `buckyball_core_ball_index` succeeds. Errored index calls carry
    // their own tool feedback.
    if (exec.name === 'buckyball_chip_index' || exec.name === 'buckyball_core_ball_index') {
      if (result.isError) return
      const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
      prepend(exec.name === 'buckyball_chip_index' ? fitHintsPromptText(repoPath) : designHintsPromptText(repoPath))
      return
    }

    // [audit-accept prompt] after an audit ACCEPT; [audit-reject prompt] after a
    // REQUIRES FIX or an errored audit.
    if (exec.name !== 'buckyball_chip_audit') return
    const { chip } = exec.arguments as { chip: string }
    const verdict = auditVerdict(result)
    const repoPath = tryResolveRepoPath(ctx, config) ?? '$BB'
    prepend(verdict === 'ACCEPT' ? auditAcceptPromptText(repoPath, chip) : auditRejectPromptText(repoPath, chip))
  })
}
