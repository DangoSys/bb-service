import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, Service } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { EnvStore } from './store.ts'

const HARNESS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const ENV_ROOT = join(HARNESS_ROOT, 'environment')

declare module '@deepseek-ai/cordis' {
  interface Context {
    envBuilder: EnvBuilder
  }
}

function write(res: ServerResponse, status: number, type: string, body: string) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(body)
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

export default class EnvBuilder extends Service {
  static inject = ['tools', 'webServer']
  readonly store = new EnvStore(ENV_ROOT)

  constructor(ctx: Context) {
    super(ctx, 'envBuilder')

    const text = (value: string) => [{ type: 'text' as const, text: value }]

    ctx.tools.register(
      defineTool({
        name: 'env_list',
        description: 'List environments and their GitHub components under environment/projectN.',
        parameters: {},
        output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
        execute: async () => JSON.stringify(this.store.list(), null, 2),
      }),
    )

    ctx.tools.register(
      defineTool({
        name: 'env_create',
        description: 'Create an empty environment directory environment/projectN and register it.',
        parameters: {},
        output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
        execute: async () => JSON.stringify(this.store.create()),
      }),
    )

    ctx.tools.register(
      defineTool({
        name: 'env_add_component',
        description: 'Clone owner/repo or GitHub URL into an environment as a component.',
        parameters: {
          env: { type: 'string', required: true, description: 'Environment id, e.g. project1' },
          repo: { type: 'string', required: true, description: 'owner/repo or https://github.com/owner/repo' },
        },
        output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
        execute: async args => this.store.addComponent(args.env, args.repo),
      }),
    )

    ctx.tools.register(
      defineTool({
        name: 'env_reset',
        description: 'git reset --hard && git clean -fd for every component in the environment.',
        parameters: {
          env: { type: 'string', required: true, description: 'Environment id' },
        },
        output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
        execute: async args => {
          this.store.reset(args.env)
          return `reset ${args.env}`
        },
      }),
    )

    ctx.tools.register(
      defineTool({
        name: 'env_delete',
        description: 'Delete an environment directory and remove it from the manifest.',
        parameters: {
          env: { type: 'string', required: true, description: 'Environment id' },
        },
        output: { schema: { type: 'string' }, render: (_a, v) => text(v) },
        execute: async args => {
          this.store.delete(args.env)
          return `deleted ${args.env}`
        },
      }),
    )

    ctx.effect(
      () =>
        ctx.webServer.register({
          kind: 'prefix',
          path: '/integrations/env-builder',
          handler: async (req, res) => {
            try {
              await this.handle(req, res)
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err)
              write(res, 500, 'text/plain; charset=utf-8', message)
            }
          },
        }),
      'env-builder: api',
    )
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, 'http://local')
    const base = '/integrations/env-builder'
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (method === 'GET' && path === `${base}/environments`) {
      write(res, 200, 'application/json; charset=utf-8', JSON.stringify(this.store.list()))
      return
    }

    if (method === 'POST' && path === `${base}/environments`) {
      write(res, 200, 'application/json; charset=utf-8', JSON.stringify(this.store.create()))
      return
    }

    const m = path.match(new RegExp(`^${base}/environments/([^/]+)(?:/(components|reset))?$`))
    if (!m) throw new Error(`env-builder: bad path ${path}`)
    const id = decodeURIComponent(m[1])
    const action = m[2]

    if (method === 'DELETE' && !action) {
      this.store.delete(id)
      write(res, 200, 'text/plain; charset=utf-8', `deleted ${id}`)
      return
    }

    if (method === 'POST' && action === 'reset') {
      this.store.reset(id)
      write(res, 200, 'text/plain; charset=utf-8', `reset ${id}`)
      return
    }

    if (method === 'POST' && action === 'components') {
      const body = JSON.parse(await readBody(req)) as { repo?: string }
      if (!body.repo) throw new Error('env-builder: missing repo')
      const dir = this.store.addComponent(id, body.repo)
      write(res, 200, 'application/json; charset=utf-8', JSON.stringify({ path: dir }))
      return
    }

    throw new Error(`env-builder: bad path ${path}`)
  }
}
