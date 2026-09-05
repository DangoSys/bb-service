import type { IncomingMessage, ServerResponse } from 'node:http'
import { Context, Service } from '@deepseek-ai/cordis'
import type { AuthorizationInteraction, AuthorizationSession } from '@deepseek-ai/dsh-authorization'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { defineTool } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const KEY = credentialKey('role', 'github')

export interface Config {
  clientId: string
  repos: string[]
  scopes: string
  apiBaseUrl: string
  oauthBaseUrl: string
}

type GrantPayload = { accessToken: string }

declare module '@deepseek-ai/cordis' {
  interface Context {
    role: Role
  }
}

export function isMaintainer(permission: string): boolean {
  return permission === 'admin' || permission === 'maintain'
}

export function parsePermission(body: unknown): string {
  if (body === null || typeof body !== 'object') {
    throw new Error('role: permission response is not an object')
  }
  const permission = (body as { permission?: unknown }).permission
  if (typeof permission !== 'string' || permission.length === 0) {
    throw new Error('role: permission field missing')
  }
  return permission
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('aborted'))
      return
    }
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(signal.reason ?? new Error('aborted'))
    }, { once: true })
  })
}

export default class Role extends Service {
  static inject = ['tools', 'authorization', 'credentials', 'webServer']
  static Config: z<Config> = z.object({
    clientId: z.string().default('Ov23lixMRqTArZkZ92EI'),
    repos: z.array(z.string()).default(['DangoSys/buckyball', 'DangoSys/harness']),
    scopes: z.string().default('read:user repo'),
    apiBaseUrl: z.string().default('https://api.github.com'),
    oauthBaseUrl: z.string().default('https://github.com'),
  })

  private readonly config: Config

  get repos(): readonly string[] {
    return this.config.repos
  }

  constructor(ctx: Context, config: Config) {
    super(ctx, 'role')
    if (!config.clientId) throw new Error('role: clientId required')
    if (config.repos.length === 0) throw new Error('role: repos must be non-empty')
    for (const repo of config.repos) {
      if (!/^[^/]+\/[^/]+$/.test(repo)) throw new Error(`role: bad repo ${repo}`)
    }
    this.config = config

    ctx.authorization.registerFlow({
      key: KEY,
      label: 'GitHub (role)',
      methods: [{ id: 'oauth', label: 'Sign in with GitHub' }],
      run: async (session) => this.runDeviceFlow(session),
    })

    ctx.tools.register(defineTool({
      name: 'role_whoami',
      description: 'Return GitHub login and maintainer map for configured repos. Throws if not logged in.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          properties: {
            login: { type: 'string', required: true },
            maintainers: { type: 'json', required: true },
          },
          additionalProperties: false,
        },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: async () => this.whoami(),
    }))

    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: '/integrations/role/login',
      handler: (req, res) => void this.handleLogin(req, res),
    }), 'role: login')
  }

  private async handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('POST only')
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    })
    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    const ac = new AbortController()
    req.on('close', () => ac.abort())
    try {
      const { login } = await this.login({
        notify: (n) => send('notice', n),
        prompt: async () => {
          throw new Error('role: device flow does not prompt')
        },
      }, ac.signal)
      send('done', { login })
    } catch (err) {
      send('error', { message: err instanceof Error ? err.message : String(err) })
    }
    res.end()
  }

  async login(interaction: AuthorizationInteraction, signal?: AbortSignal): Promise<{ login: string }> {
    const outcome = await this.ctx.authorization.begin({
      key: KEY,
      method: 'oauth',
      interaction,
      signal,
    })
    if (outcome.status !== 'authorized') {
      throw new Error(`role: login ${outcome.status}`)
    }
    const user = await this.githubJson('/user')
    const login = (user as { login?: unknown }).login
    if (typeof login !== 'string' || login.length === 0) {
      throw new Error('role: /user missing login')
    }
    return { login }
  }

  async whoami(): Promise<{ login: string; maintainers: Record<string, boolean> }> {
    const user = await this.githubJson('/user')
    const login = (user as { login?: unknown }).login
    if (typeof login !== 'string' || login.length === 0) {
      throw new Error('role: /user missing login')
    }
    const maintainers: Record<string, boolean> = {}
    for (const repo of this.config.repos) {
      const [owner, name] = repo.split('/')
      const body = await this.githubJson(
        `/repos/${owner}/${name}/collaborators/${login}/permission`,
      )
      maintainers[repo] = isMaintainer(parsePermission(body))
    }
    return { login, maintainers }
  }

  async githubJson(path: string, init?: RequestInit): Promise<unknown> {
    return this.ghJson(path, await this.accessToken(), init)
  }

  private async accessToken(): Promise<string> {
    const record = await this.ctx.credentials.readRecord(KEY)
    if (record === undefined) throw new Error('not logged in')
    if (record.kind !== 'grant') throw new Error('role: credential is not a grant')
    const payload = record.payload as GrantPayload
    if (typeof payload?.accessToken !== 'string' || payload.accessToken.length === 0) {
      throw new Error('role: grant missing accessToken')
    }
    return payload.accessToken
  }

  private async runDeviceFlow(session: AuthorizationSession): Promise<void> {
    const codeUrl = `${this.config.oauthBaseUrl.replace(/\/+$/, '')}/login/device/code`
    const codeRes = await fetch(codeUrl, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: this.config.clientId, scope: this.config.scopes }),
      signal: session.signal,
    })
    const codeBody = await codeRes.json() as Record<string, unknown>
    if (!codeRes.ok) {
      throw new Error(`role: device code HTTP ${codeRes.status}: ${JSON.stringify(codeBody)}`)
    }
    const deviceCode = codeBody.device_code
    const userCode = codeBody.user_code
    const verificationUri = codeBody.verification_uri
    let interval = Number(codeBody.interval ?? 5)
    const expiresIn = Number(codeBody.expires_in)
    if (typeof deviceCode !== 'string' || typeof userCode !== 'string' || typeof verificationUri !== 'string') {
      throw new Error(`role: bad device code response: ${JSON.stringify(codeBody)}`)
    }
    if (!Number.isFinite(interval) || interval <= 0 || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error(`role: bad device code timing: ${JSON.stringify(codeBody)}`)
    }

    session.notify({
      message: 'Enter this code on the verification page to finish signing in.',
      url: verificationUri,
      code: userCode,
    })

    const tokenUrl = `${this.config.oauthBaseUrl.replace(/\/+$/, '')}/login/oauth/access_token`
    const deadline = Date.now() + expiresIn * 1000
    while (Date.now() < deadline) {
      await sleep(interval * 1000, session.signal)
      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: this.config.clientId,
          device_code: deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }),
        signal: session.signal,
      })
      const tokenBody = await tokenRes.json() as Record<string, unknown>
      if (typeof tokenBody.access_token === 'string' && tokenBody.access_token.length > 0) {
        await this.ctx.credentials.modifyRecord(KEY, async () => ({
          kind: 'grant',
          payload: { accessToken: tokenBody.access_token },
        }))
        return
      }
      const err = tokenBody.error
      if (err === 'authorization_pending') continue
      if (err === 'slow_down') {
        interval += 5
        continue
      }
      if (err === 'access_denied' || err === 'expired_token') {
        throw new Error(`role: device flow ${err}`)
      }
      throw new Error(`role: device flow poll failed: ${JSON.stringify(tokenBody)}`)
    }
    throw new Error('role: device flow expired')
  }

  private async ghJson(path: string, token: string, init?: RequestInit): Promise<unknown> {
    const url = `${this.config.apiBaseUrl.replace(/\/+$/, '')}${path}`
    const headers = new Headers(init?.headers)
    headers.set('Accept', 'application/vnd.github+json')
    headers.set('Authorization', `Bearer ${token}`)
    headers.set('X-GitHub-Api-Version', '2022-11-28')
    headers.set('User-Agent', 'dsh-role')
    const res = await fetch(url, { ...init, headers })
    const text = await res.text()
    if (!res.ok) {
      throw new Error(`GitHub ${res.status}: ${text}`)
    }
    return text.length === 0 ? null : JSON.parse(text)
  }
}
