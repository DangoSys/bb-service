/**
 * Buckyball workload-construction capability for the DeepSeek Harness.
 *
 * Contributes three tools — `buckyball_model_info` (fetch a HuggingFace model
 * repo snapshot), `buckyball_existing_models_index` (list existing local e2e
 * models), and `buckyball_workload_audit` (read-only completion checks) — and
 * injects event-triggered prompts (hints / success-experience / failure
 * playbook / pre-delivery verify) off `tools/result`, following the
 * env-builder convention. Domain knowledge loads on demand via skills.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-workload-integration
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { hintsPromptText } from './prompts/0-hints.prompts.ts'
import { succExpPromptText } from './prompts/1.0-succ-exp.prompts.ts'
import { failExpPromptText } from './prompts/1.1-fail-exp.prompts.ts'
import { verifyPromptText } from './prompts/2-verify.prompts.ts'
import { defineModelInfoTool } from './tools/model-info.ts'
import { defineExistingModelsIndexTool } from './tools/existing-models-index.ts'
import { defineWorkloadAuditTool } from './tools/workload-audit.ts'

export const name = 'tool-workload-integration'
export const inject = ['tools']

export interface Config {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
  /** HuggingFace Read token; wins over the HF_TOKEN env var when non-empty. */
  hfToken?: string
  /** HuggingFace API base URL; wins over the HF_ENDPOINT env var when non-empty. */
  hfEndpoint?: string
}

/** Schemastery configuration for the buckyball plugin. */
export const Config: z<Config> = z.object({
  // `.required()`: the schemastery fork only rejects missing keys carrying
  // meta.required, and repoPath is load-bearing — without it every tool would
  // resolve a bogus repoPath instead of failing at load time.
  repoPath: z.string().required(),
  fetchTimeoutMs: z.number().default(30000),
  // hfToken / hfEndpoint stay optional: the live headless CI profile passes
  // the token through the HF_TOKEN env var instead, so requiring the config
  // key would break that flow. The key names match the upstream
  // config.yml.example row; resolution order (config key wins, env var
  // documented) is explicit in the model-info tool.
  hfToken: z.string().description('HuggingFace Read token (gated/private models); overrides the HF_TOKEN env var'),
  hfEndpoint: z.string().description('HuggingFace API base URL; overrides the HF_ENDPOINT env var'),
})

/** Grounding tools whose success injects the hints prompt. */
const HINT_TOOLS = new Set(['buckyball_model_info', 'buckyball_existing_models_index'])

/** Bash commands whose failure injects the failure playbook. */
const FAILURE_COMMAND = /huggingface\.co|hf_hub_download|huggingface-cli|\bhf\s+download\b|\bgh\s+pr\s+create\b/

/** Join the settled result's text blocks for ACCEPT / REQUIRES FIX matching. */
function resultText(result: ToolExecutionResult): string {
  return result.content.flatMap(block => (block.type === 'text' ? [block.text] : [])).join('\n')
}

/**
 * Register the workload tools and the `tools/result` prompt triggers. Both
 * registries dispose their contributions with the calling fiber, so plain
 * calls suffice here.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.tools.register(defineModelInfoTool(config))
  ctx.tools.register(defineExistingModelsIndexTool(config))
  ctx.tools.register(defineWorkloadAuditTool(config))

  ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
    const agent = exec.agent
    if (!agent) return
    const injectPrompt = (text: string): void => {
      agent.inbox.prepend(
        'next-step',
        createUserMessage({
          content: [{ type: 'text', text }],
          source: { kind: 'plugin', plugin: 'workload-integration' },
        }),
      )
    }

    // [fail-exp prompt] after a failed HuggingFace download or `gh pr create`
    if (exec.name === 'bash') {
      if (!result.isError) return
      const { command } = exec.arguments as { command: string }
      if (FAILURE_COMMAND.test(command)) injectPrompt(failExpPromptText(command))
      return
    }

    // [hints prompt] after a grounding tool success; [fail-exp] on its error
    if (HINT_TOOLS.has(exec.name)) {
      injectPrompt(
        result.isError
          ? failExpPromptText(`${exec.name} ${JSON.stringify(exec.arguments)}`)
          : hintsPromptText(config.repoPath),
      )
      return
    }

    if (exec.name !== 'buckyball_workload_audit') return
    // [fail-exp prompt] when the audit tool itself throws
    if (result.isError) {
      injectPrompt(failExpPromptText(`${exec.name} ${JSON.stringify(exec.arguments)}`))
      return
    }
    const { model } = exec.arguments as { model: string }
    const text = resultText(result)
    // [verify prompt] after audit ACCEPT; [succ-exp prompt] after REQUIRES FIX
    if (text.includes('result: ACCEPT')) injectPrompt(verifyPromptText(config.repoPath, model))
    else if (text.includes('result: REQUIRES FIX')) injectPrompt(succExpPromptText(model))
  })
}
