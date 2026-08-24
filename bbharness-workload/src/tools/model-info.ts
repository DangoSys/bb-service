/**
 * `buckyball_model_info` tool: fetch a HuggingFace model's metadata and
 * config.json so the agent can ground its op-mapping decisions in the real
 * layer shapes instead of guessing.
 *
 * The tool honors HF_ENDPOINT and defaults to hf-mirror.com. An ambient token
 * is sent for gated/private models, and curl fallback bypasses a general proxy
 * for the mirror to match the workload shell environment contract.
 * @module bb-buckyball-agent-plugin/tools/model-info
 */

import { execFile } from 'node:child_process'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Plugin config slice this tool needs. */
export interface ModelInfoConfig {
  /** HuggingFace fetch timeout in milliseconds. */
  fetchTimeoutMs: number
}

/** Largest response body returned to the model, in characters. */
const MAX_OUTPUT_CHARS = 20000

/** One fetched URL's outcome: HTTP status plus the body on a 2xx response. */
interface FetchResult {
  status: number
  body?: string
}

const DEFAULT_HF_ENDPOINT = 'https://hf-mirror.com'

/** Endpoints in configured order, without duplicate trailing-slash variants. */
function hfEndpoints(): string[] {
  const configured = (process.env.HF_ENDPOINT ?? DEFAULT_HF_ENDPOINT).replace(/\/+$/, '')
  return [...new Set([configured, DEFAULT_HF_ENDPOINT])]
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

/** The ambient HuggingFace token, when one is exported for this session. */
function hfToken(): string | undefined {
  return process.env.HF_TOKEN ?? process.env.HUGGING_FACE_HUB_TOKEN
}

/** Authorization headers for HF requests; empty when no token is ambient. */
function authHeaders(): Record<string, string> {
  const token = hfToken()
  return token ? { authorization: `Bearer ${token}` } : {}
}

/**
 * Fetch one URL with curl, which honors the HTTP(S)_PROXY/ALL_PROXY
 * environment (including socks5h://) that Node's global fetch ignores.
 * @param url - URL to fetch.
 * @param config - plugin config.
 * @param signal - tool execution cancellation signal.
 * @returns the HTTP status and the body text on a 2xx response.
 */
function curlText(url: string, config: ModelInfoConfig, signal: AbortSignal): Promise<FetchResult> {
  const args = ['-sSL', '-m', String(Math.ceil(config.fetchTimeoutMs / 1000)), '-w', '\n%{http_code}', url]
  for (const [name, value] of Object.entries(authHeaders())) args.unshift('-H', `${name}: ${value}`)
  const env = { ...process.env }
  if (new URL(url).hostname === 'hf-mirror.com') {
    const inherited = env.NO_PROXY ?? env.no_proxy ?? ''
    const noProxy = [inherited, 'hf-mirror.com', '.hf-mirror.com'].filter(Boolean).join(',')
    env.NO_PROXY = noProxy
    env.no_proxy = noProxy
  }
  return new Promise((resolve, reject) => {
    execFile(
      'curl',
      args,
      { signal, env, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return reject(error)
        const split = stdout.lastIndexOf('\n')
        const status = Number(stdout.slice(split + 1))
        const body = stdout.slice(0, split)
        resolve({ status, body: status >= 200 && status < 300 ? body : undefined })
      },
    )
  })
}

/**
 * Fetch one URL as text with the plugin timeout and the caller's cancellation,
 * falling back to curl when Node's fetch cannot reach the network (proxied
 * or DNS-poisoned environments).
 * @param url - URL to fetch.
 * @param config - plugin config.
 * @param signal - tool execution cancellation signal.
 * @returns the HTTP status and the body text on a 2xx response.
 */
async function fetchText(url: string, config: ModelInfoConfig, signal: AbortSignal): Promise<FetchResult> {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(config.fetchTimeoutMs)])
  try {
    const response = await fetch(url, { signal: combined, headers: { accept: 'application/json', ...authHeaders() } })
    return { status: response.status, body: response.ok ? await response.text() : undefined }
  } catch (error) {
    if (signal.aborted) throw error
    // Node's fetch ignores proxy environment variables and polluted DNS;
    // curl with the ambient proxy env reaches HuggingFace where fetch cannot.
    return curlText(url, config, signal)
  }
}

/** A per-endpoint message for the two failures an agent can act on. */
function hfFailure(what: string, id: string, status: number): Error {
  if (status === 401) {
    return new Error(`HuggingFace returned 401 Authentication required for ${what}: export HF_TOKEN (a Read token) in the dsh launch environment and retry`)
  }
  if (status === 404) return new Error(`model not found on HuggingFace: ${id} (${what})`)
  return new Error(`HuggingFace ${what} fetch failed with HTTP ${status}`)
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
      + 'onto an existing Buckyball compiler target. Accepts a full URL or a bare model id. Authenticates with the '
      + 'ambient HF_TOKEN when one is set and honors HF_ENDPOINT, defaulting to the '
      + 'direct hf-mirror.com route used by workload shell initialization.',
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

      /** Try every endpoint; a network failure moves to the next, an HTTP
       *  status is an answer (404/401 do not need the mirror). */
      const fetchPath = async (path: string): Promise<FetchResult> => {
        let networkError: unknown
        for (const endpoint of hfEndpoints()) {
          try {
            return await fetchText(endpoint + path, config, exec.signal)
          } catch (error) {
            if (exec.signal.aborted) throw error
            networkError = error
          }
        }
        throw networkError
      }

      const sections: string[] = [`model: ${id}`, `url: https://huggingface.co/${id}`]

      const meta = await fetchPath(`/api/models/${id}`)
      if (meta.body === undefined) throw hfFailure('metadata', id, meta.status)
      let info: Record<string, unknown>
      try {
        info = JSON.parse(meta.body) as Record<string, unknown>
      } catch {
        throw new Error(
          `HuggingFace metadata for ${id} was HTTP ${meta.status} but not valid JSON; `
          + 'the endpoint may have returned an error page — check mirror reachability',
        )
      }
      sections.push(`pipeline_tag: ${String(info.pipeline_tag ?? 'unknown')}`)
      sections.push(`library: ${String(info.library_name ?? 'unknown')}`)
      const siblings = Array.isArray(info.siblings)
        ? (info.siblings as { rfilename: string }[]).map(s => s.rfilename)
        : []
      sections.push(`files: ${siblings.join(', ')}`)

      const configText = await fetchPath(`/${id}/raw/main/config.json`)
      if (configText.body === undefined) {
        if (configText.status !== 404) throw hfFailure('config.json', id, configText.status)
        sections.push('config.json: NOT FOUND — inspect the file list and fetch the architecture description from the model card instead')
      } else {
        sections.push(`config.json:\n${configText.body}`)
      }

      const out = sections.join('\n')
      return out.length > MAX_OUTPUT_CHARS ? `${out.slice(0, MAX_OUTPUT_CHARS)}\n...(truncated)` : out
    },
  })
}
