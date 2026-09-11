/**
 * Buckyball PR verification capability for the DeepSeek Harness (CI agent).
 *
 * Contributes the static core of the verification playbook as a system-prompt
 * section (role, CI verdict-block consumption, verdict carriage, termination
 * contract — the parts that must hold before any tool event exists) plus the
 * bbdev execution trio (`buckyball_bbdev_submit` / `buckyball_bbdev_status` /
 * `buckyball_bbdev_cancel`), a thin wrapper over the official bbdev CLI, and
 * four read-only tools: `buckyball_bbdev_plan` (the single stage×phase×layer
 * → command-sequence form), `buckyball_bbdev_junit_read` (nextest JUnit
 * facts), `buckyball_bbdev_probe_logdir` (the probe round's ONE log-dir,
 * glob+mtime-filtered, no guessing) and `buckyball_bbdev_probe_read`
 * (bdb.ndjson trace tallies). The
 * plugin is loaded ONLY in CI-triggered headless verification sessions; the
 * coding-side plugins (chip-designer etc.) carry no execution tools so their
 * context never holds simulation polling or log reads.
 *
 * Event-triggered prompts follow the upstream env-builder convention
 * (`ctx.on('tools/result')` + `inbox.prepend('next-step', …)`), one situation
 * per prompt file under `src/prompts/`: hints after `buckyball_bbdev_plan`
 * succeeds, run-succeeded after a status poll reports `state == "success"`,
 * run-failed after a failed/unknown terminal state, input-rejected after a
 * plan/submit rejection, probe-evidence-missing after a probe locator/reader
 * error, the verify checklist after a `gh pr review|comment` success, and
 * post-back-failed after its failure. Status/cancel/junit tool errors (a bad
 * taskId, an unexpected fs failure) and running/budget-cancelled polls inject
 * nothing — the error text or the next poll already carries the fact.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-verify-runner
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { defineBbdevCancelTool } from './tools/bbdev-cancel.ts'
import { defineBbdevJunitReadTool } from './tools/bbdev-junit-read.ts'
import { defineBbdevPlanTool } from './tools/bbdev-plan.ts'
import { defineBbdevProbeLogdirTool } from './tools/bbdev-probe-logdir.ts'
import { defineBbdevProbeReadTool } from './tools/bbdev-probe-read.ts'
import { defineBbdevStatusTool } from './tools/bbdev-status.ts'
import { defineBbdevSubmitTool } from './tools/bbdev-submit.ts'
import { hintsPromptText } from './prompts/0-hints.prompts.ts'
import { runSucceededPromptText } from './prompts/1.0-run-succeeded.prompts.ts'
import { runFailedPromptText } from './prompts/1.1-run-failed.prompts.ts'
import { inputRejectedPromptText } from './prompts/1.2-input-rejected.prompts.ts'
import { probeEvidenceMissingPromptText } from './prompts/1.3-probe-evidence-missing.prompts.ts'
import { postBackFailedPromptText } from './prompts/1.4-post-back-failed.prompts.ts'
import { verifyPromptText } from './prompts/2-verify.prompts.ts'
import { playbookText } from './prompt.ts'

export const name = 'tool-verify-runner'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
  /** Directory for bbdev task logs and registries; defaults to a tmpdir. */
  taskDir?: string
  /** bbdev executable (or stub for testing) overriding the PATH lookup. */
  bbdevRunner?: string
}

/** Schemastery configuration for the verify-runner plugin. */
export const Config: z<Config> = z.object({
  // `.required()`: the schemastery fork only rejects missing keys carrying
  // meta.required, and repoPath is load-bearing — the playbook and every
  // bbdev error path reference it, so a missing value must fail at load time.
  repoPath: z.string().required(),
  // Optional keys carry no meta.required, so absence already accepts them;
  // optionality is expressed by the `Config` interface (fields stay
  // `undefined` at runtime and `apply` normalizes the taskDir default).
  taskDir: z.string(),
  bbdevRunner: z.string(),
})

/** Bash commands that post the verdict back to the PR (PASS review or FAIL comment). */
const GH_POSTBACK = /\bgh\s+pr\s+(review|comment)\b/

/** Prepend one plugin-sourced next-step message to the executing agent's inbox. */
function prependPrompt(exec: ToolExecution, text: string): void {
  exec.agent?.inbox.prepend(
    'next-step',
    createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'plugin', plugin: 'verify-runner' },
    }),
  )
}

/**
 * Terminal state parsed from a `buckyball_bbdev_status` result's rendered
 * content (the tool renders one text block holding a JSON string);
 * `undefined` when the content is not parseable — the honest reaction is to
 * inject nothing rather than guess a state.
 */
function statusStateOf(result: ToolExecutionResult): string | undefined {
  if (result.isError) return undefined
  const text = result.content.map(block => (block.type === 'text' ? block.text : '')).join('\n')
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const { state } = parsed as { state?: unknown }
    return typeof state === 'string' ? state : undefined
  } catch {
    return undefined
  }
}

/**
 * Register the static playbook core, the bbdev tools, and the event-triggered
 * prompts. Both registries dispose their contributions with the calling fiber,
 * so plain calls suffice. Config normalization (the taskDir default) happens
 * here, once, so the tools receive concrete values.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const toolConfig = {
    repoPath: config.repoPath,
    taskDir: config.taskDir ?? join(tmpdir(), 'dsh-verify-runner'),
    bbdevRunner: config.bbdevRunner,
  }
  ctx.systemPrompt.section({
    name: 'buckyball:verify-runner',
    order: 62,
    text: playbookText(config.repoPath),
  })
  ctx.tools.register(defineBbdevSubmitTool(toolConfig))
  ctx.tools.register(defineBbdevStatusTool(toolConfig))
  ctx.tools.register(defineBbdevCancelTool(toolConfig))
  ctx.tools.register(defineBbdevPlanTool(toolConfig))
  ctx.tools.register(defineBbdevJunitReadTool(toolConfig))
  ctx.tools.register(defineBbdevProbeLogdirTool(toolConfig))
  ctx.tools.register(defineBbdevProbeReadTool())

  ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
    if (!exec.agent) return

    // [hints] after [bbdev_plan success] — the command sequence exists,
    // execution discipline and skill discovery apply from here on;
    // [input-rejected] after a [bbdev_plan rejection] (bad stage/phase/layer/
    // stems/models/probes input).
    if (exec.name === 'buckyball_bbdev_plan') {
      prependPrompt(exec, result.isError ? inputRejectedPromptText() : hintsPromptText())
      return
    }

    // [input-rejected] after a [bbdev_submit rejection] — whitelist, args-free
    // violation, unbackfilled placeholder, same-chip conflict, or a spawn-level
    // environment failure all surface here.
    if (exec.name === 'buckyball_bbdev_submit') {
      if (result.isError) prependPrompt(exec, inputRejectedPromptText())
      return
    }

    // [run-succeeded] after a [status poll reporting success];
    // [run-failed] after a [status poll reporting failed/unknown].
    // `running` and probe-budget `cancelled` polls inject nothing: the former
    // is normal polling, the latter is expected probe truncation. A status
    // call error is a bad taskId — self-explanatory, no injection.
    if (exec.name === 'buckyball_bbdev_status') {
      const state = statusStateOf(result)
      if (state === 'success') prependPrompt(exec, runSucceededPromptText())
      else if (state === 'failed' || state === 'unknown') prependPrompt(exec, runFailedPromptText())
      return
    }

    // [probe-evidence-missing] after a [probe locator/reader error] — the
    // round's artifact did not materialize; never a silent fallback.
    if (
      (exec.name === 'buckyball_bbdev_probe_logdir' || exec.name === 'buckyball_bbdev_probe_read') &&
      result.isError
    ) {
      prependPrompt(exec, probeEvidenceMissingPromptText())
      return
    }

    // [verify] after a [gh post-back success]; [post-back-failed] after a
    // [gh post-back failure] — a verdict that never lands is a failed task.
    if (exec.name === 'bash') {
      const { command } = exec.arguments as { command: string }
      if (!GH_POSTBACK.test(command)) return
      prependPrompt(exec, result.isError ? postBackFailedPromptText() : verifyPromptText())
    }
  })
}
