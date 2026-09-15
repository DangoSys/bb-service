import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentObserver from '../../../src/index.ts'

describe('agent observer session isolation', () => {
  it('preserves other sessions and observations arriving while a report is pending', async () => {
    const ctx = new Context()
    const reports: string[] = []
    let finish!: () => void
    ctx.provide('tools', { register: () => {} } as never)
    ctx.provide('githubBot', {
      createIssue: async ({ body }: { body: string }) => {
        reports.push(body)
        await new Promise<void>(resolve => {
          finish = resolve
        })
        return { number: 1, url: 'https://example.test/1' }
      },
    } as never)
    const observer = new AgentObserver(ctx, { org: 'org', repo: 'org/repo' })
    const record = (id: string, name: string) =>
      ctx.emit(
        'tools/result',
        { agent: { id }, name, arguments: {} } as never,
        { isError: false, content: [{ type: 'text', text: name }] } as never,
      )
    record('a', 'first-a')
    record('b', 'first-b')
    const first = observer.flush('a')
    record('a', 'second-a')
    await expect(observer.flush('a')).rejects.toThrow('already running')
    finish()
    await first
    const second = observer.flush('a')
    finish()
    await second
    const third = observer.flush('b')
    finish()
    await third
    expect(reports[0]).toContain('first-a')
    expect(reports[0]).not.toContain('first-b')
    expect(reports[1]).toContain('second-a')
    expect(reports[1]).not.toContain('first-a')
    expect(reports[2]).toContain('first-b')
    await expect(observer.flush('a')).resolves.toBeUndefined()
  })
})
