/**
 * Buckyball PR verification capability for the DeepSeek Harness (CI agent).
 *
 * Contributes the verification playbook as a system-prompt section plus the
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
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-verify-runner
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.systemPrompt` Context augmentation into the
// TS program without adding a runtime edge.
import type {} from '@deepseek-ai/dsh-system-prompt'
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

/**
 * Register the prompt section and the bbdev execution trio. Both registries
 * dispose their contributions with the calling fiber, so plain calls suffice.
 * Config normalization (the taskDir default) happens here, once, so the tools
 * receive concrete values.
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
}
