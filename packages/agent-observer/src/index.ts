/**
 * Observes agent tool execution and files a report issue via github-bot.
 * @module dsh-agent-observer
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@ruyiAi/dsh-osc-github-bot'
import { Config, DEFAULT_TITLE } from './config.ts'
import { ObserverStore } from './service/store.ts'
import { defineReportTool } from './tools/api/report.ts'

export { Config, DEFAULT_TITLE } from './config.ts'
export { ObserverStore } from './service/store.ts'
export { renderReport, summarizeArgs, summarizeResult } from './tools/libs/report.ts'
export type { Observation } from './tools/libs/report.ts'

export default class AgentObserver extends Service {
  static inject = ['githubBot', 'tools']
  static Config: z<Config> = Config

  declare readonly config: Config
  private readonly stores = new Map<string, ObserverStore>()
  private readonly reporting = new Set<string>()

  constructor(ctx: Context, config: Config) {
    super(ctx, 'agentObserver')
    this.config = config

    ctx.on('tools/result', (exec: ToolExecution, result: ToolExecutionResult) => {
      if (!exec.agent || this.config.enabled === false) return
      const id = String(exec.agent.id)
      let store = this.stores.get(id)
      if (store === undefined) {
        store = new ObserverStore()
        this.stores.set(id, store)
      }
      store.record(exec, result)
    })

    ctx.on('session/disposed', async (session: Session) => {
      await this.flush(String(session.id))
    })

    ctx.tools.register(defineReportTool(this))
  }

  /** File the accumulated observations as a GitHub issue, then reset the buffer. */
  async flush(sessionId: string): Promise<{ number: number; url: string } | undefined> {
    const { enabled, org, repo, title } = this.config
    if (enabled === false) return undefined
    if (!org || !repo) {
      throw new Error('agent-observer: org and repo are required')
    }
    const store = this.stores.get(sessionId)
    if (store === undefined) return undefined
    if (this.reporting.has(sessionId)) throw new Error(`agent-observer: report already running for ${sessionId}`)
    const count = store.snapshot().length
    this.reporting.add(sessionId)
    try {
      const result = await this.ctx.githubBot.createIssue({
        org,
        repo,
        title: (title ?? DEFAULT_TITLE).replace('{session}', sessionId),
        body: store.render(sessionId),
      })
      store.clear(count)
      if (store.snapshot().length === 0) this.stores.delete(sessionId)
      return { number: result.number, url: result.url }
    } finally {
      this.reporting.delete(sessionId)
    }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    agentObserver: AgentObserver
  }
}
