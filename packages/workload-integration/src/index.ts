/**
 * Buckyball workload-construction capability for the DeepSeek Harness.
 *
 * Contributes three tools — `buckyball_model_info` (fetch a HuggingFace model
 * repo snapshot), `buckyball_existing_models_index` (list existing local e2e
 * models), and `buckyball_workload_audit` (read-only completion checks) — and
 * injects event-triggered prompts off `tools/result`, following the
 * env-builder convention: hints after a grounding-tool success, the
 * network-download playbook after a failed HuggingFace fetch, the
 * audit-reject playbook after a REQUIRES FIX verdict, success experience
 * plus the pre-delivery checklist after an ACCEPT, and the delivery-failure
 * playbook after a failed `gh pr create`. Domain knowledge loads on demand
 * via skills.
 *
 * Named exports preserve loader injection metadata; no default export.
 * @module dsh-workload-integration
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { hintsPromptText } from './prompts/0-hints.prompts.ts'
import { auditAcceptPromptText } from './prompts/1.0-audit-accept.prompts.ts'
import { networkDownloadPromptText } from './prompts/1.1-network-download.prompts.ts'
import { auditRejectPromptText } from './prompts/1.2-audit-reject.prompts.ts'
import { deliveryFailurePromptText } from './prompts/1.3-delivery-failure.prompts.ts'
import { verifyPromptText } from './prompts/2-verify.prompts.ts'
import { tryResolveRepoPath } from './repo-path.ts'
import { defineModelInfoTool } from './tools/model-info.ts'
import { defineExistingModelsIndexTool } from './tools/existing-models-index.ts'
import { defineWorkloadAuditTool } from './tools/workload-audit.ts'

export const name = 'tool-workload-integration'
export const inject = ['tools']

export interface Config {
  /** Explicit buckyball checkout path for headless/CI profiles; the env-builder selection supplies it otherwise. */
  repoPath?: string
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
  /** HuggingFace Read token; anonymous access when unset or empty. */
  hfToken?: string
  /** HuggingFace API base URL; https://huggingface.co when unset or empty. */
  hfEndpoint?: string
}

/** Schemastery configuration for the buckyball plugin. */
export const Config: z<Config> = z.object({
  // repoPath stays optional: interactive sessions resolve the checkout from
  // the env-builder selection at tool-call time; the key is the explicit
  // override for headless/CI profiles without env-builder.
  repoPath: z.string().description('buckyball checkout path override for headless/CI profiles'),
  fetchTimeoutMs: z.number().default(30000),
  // hfToken / hfEndpoint stay optional: anonymous HuggingFace access works
  // for public models, so a missing token must not fail plugin load. The key
  // names match the upstream config.yml.example row; resolution is
  // config-only (the plugin never reads HF_TOKEN / HF_ENDPOINT env vars).
  hfToken: z.string().description('HuggingFace Read token (gated/private models); set hfToken in config.yml'),
  hfEndpoint: z.string().description('HuggingFace API base URL; set hfEndpoint in config.yml'),
})

/** Grounding tools whose success injects the hints prompt. */
const HINT_TOOLS = new Set(['buckyball_model_info', 'buckyball_existing_models_index'])

/** Failed bash commands matching this pattern get the network-download playbook. */
const HF_DOWNLOAD_COMMAND = /huggingface\.co|hf_hub_download|huggingface-cli|\bhf\s+download\b/

/** Failed bash commands matching this pattern get the delivery-failure playbook. */
const DELIVERY_COMMAND = /\bgh\s+pr\s+create\b/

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
  ctx.tools.register(defineExistingModelsIndexTool(ctx, config))
  ctx.tools.register(defineWorkloadAuditTool(ctx, config))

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

    // [1.1 network-download] after a failed HuggingFace download;
    // [1.3 delivery-failure] after a failed `gh pr create`. Other bash
    // failures carry no injection.
    if (exec.name === 'bash') {
      if (!result.isError) return
      const { command } = exec.arguments as { command: string }
      if (HF_DOWNLOAD_COMMAND.test(command)) injectPrompt(networkDownloadPromptText(command))
      else if (DELIVERY_COMMAND.test(command)) injectPrompt(deliveryFailurePromptText(command))
      return
    }

    // [0 hints] after a grounding-tool success. A model_info error is a
    // HuggingFace fetch failure and gets [1.1 network-download]; an
    // existing_models_index error is self-describing (its message names the
    // missing tree or the checkout-selection fix) and gets nothing.
    if (HINT_TOOLS.has(exec.name)) {
      if (result.isError) {
        if (exec.name === 'buckyball_model_info') {
          injectPrompt(networkDownloadPromptText(`${exec.name} ${JSON.stringify(exec.arguments)}`))
        }
        return
      }
      injectPrompt(hintsPromptText(tryResolveRepoPath(ctx, config) ?? '$BB'))
      return
    }

    if (exec.name !== 'buckyball_workload_audit') return
    // An errored audit is self-describing (bad arguments or an unresolved
    // checkout) and gets nothing. REQUIRES FIX gets [1.2 audit-reject];
    // ACCEPT gets [1.0 audit-accept] and the [2 verify] checklist — prepended
    // verify-first so the audit-accept orientation is read ahead of the
    // checklist (each prepend lands at the front of next-step).
    if (result.isError) return
    const { model } = exec.arguments as { model: string }
    const text = resultText(result)
    if (text.includes('result: REQUIRES FIX')) {
      injectPrompt(auditRejectPromptText(model))
    } else if (text.includes('result: ACCEPT')) {
      injectPrompt(verifyPromptText(tryResolveRepoPath(ctx, config) ?? '$BB', model))
      injectPrompt(auditAcceptPromptText(model))
    }
  })
}
