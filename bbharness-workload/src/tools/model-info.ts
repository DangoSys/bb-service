/**
 * `buckyball_model_info` tool: fetch a HuggingFace model's metadata and
 * config.json so the agent can ground its op-mapping decisions in the real
 * layer shapes instead of guessing.
 *
 * One endpoint (HF_ENDPOINT, default https://huggingface.co), one token
 * (HF_TOKEN), one fetch per document. Any failure throws.
 * @module bb-buckyball-agent-plugin/tools/model-info
 */

import { defineTool } from '@deepseek-ai/dsh-tools'

/** Plugin config slice this tool needs. */
export interface ModelInfoConfig {
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
}

/**
 * Extract a HuggingFace model id from a URL or a bare id.
 * @param input - e.g. "https://huggingface.co/google/alexnet" or "google/alexnet".
 * @returns the normalized "<owner>/<name>" or single-segment id.
 */
function parseModelId(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '').replace(/\.git$/, '')
  let path = trimmed
  try {
    path = new URL(trimmed).pathname.replace(/^\/+/, '')
  } catch {
    // A bare owner/model id is the normal non-URL input.
  }
  // Keep "<owner>/<name>"; drop trailing hub paths like /tree/main or /resolve/main/file.
  return path.split('/').slice(0, 2).join('/')
}

/**
 * GET one HuggingFace URL as text.
 * @param url - URL to fetch.
 * @param config - plugin config.
 * @param signal - tool execution cancellation signal.
 * @returns the response body.
 * @throws on any non-2xx status or network failure.
 */
async function fetchText(url: string, config: ModelInfoConfig, signal: AbortSignal): Promise<string> {
  const token = process.env.HF_TOKEN
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(config.fetchTimeoutMs)]),
    headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  })
  if (response.status === 401) {
    throw new Error(
      `HuggingFace returned 401 Authentication required for ${url}: `
      + 'export HF_TOKEN (a Read token) in the dsh launch environment and retry',
    )
  }
  if (response.status === 404) throw new Error(`not found on HuggingFace: ${url}`)
  if (!response.ok) throw new Error(`HuggingFace fetch failed with HTTP ${response.status} for ${url}`)
  return response.text()
}

/**
 * Build the `buckyball_model_info` tool definition.
 * @param config - plugin configuration.
 * @returns the registry-ready tool definition.
 */
export function defineModelInfoTool(config: ModelInfoConfig) {
  return defineTool({
    name: 'buckyball_model_info',
    description:
      'Fetch a HuggingFace model\'s metadata and config.json. Use this FIRST when the user '
      + 'gives a model link: the config reveals the layer types and dimensions you must map '
      + 'onto an existing Buckyball compiler target. Accepts a full URL or a bare model id. '
      + 'Requests go to HF_ENDPOINT (default https://huggingface.co) and authenticate with '
      + 'the ambient HF_TOKEN when one is set; any fetch failure is reported as an error.',
    parameters: {
      model: {
        type: 'string',
        required: true,
        description: 'HuggingFace model id (e.g. "timm/resnet50") or full URL',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const id = parseModelId(args.model)
      if (!id || id.includes('..')) throw new Error(`cannot parse a HuggingFace model id from: ${args.model}`)
      const endpoint = (process.env.HF_ENDPOINT ?? 'https://huggingface.co').replace(/\/+$/, '')

      const info = JSON.parse(await fetchText(`${endpoint}/api/models/${id}`, config, exec.signal)) as Record<string, unknown>
      const siblings = Array.isArray(info.siblings)
        ? (info.siblings as { rfilename: string }[]).map(sibling => sibling.rfilename)
        : []
      const configText = await fetchText(`${endpoint}/${id}/raw/main/config.json`, config, exec.signal)

      return [
        `model: ${id}`,
        `url: https://huggingface.co/${id}`,
        `pipeline_tag: ${String(info.pipeline_tag ?? 'unknown')}`,
        `library: ${String(info.library_name ?? 'unknown')}`,
        `files: ${siblings.join(', ')}`,
        `config.json:\n${configText}`,
      ].join('\n')
    },
  })
}
