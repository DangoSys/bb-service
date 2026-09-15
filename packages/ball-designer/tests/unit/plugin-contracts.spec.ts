import { describe, expect, it, vi } from 'vitest'
import { resolveRepoPath as ballRepo } from '../../src/repo-path.ts'
import { resolveRepoPath as chipRepo } from '../../../chip-designer/src/repo-path.ts'
import { resolveRepoPath as workloadRepo } from '../../../workload-integration/src/repo-path.ts'
import { apply as ballPlugin } from '../../src/index.ts'
import { apply as chipPlugin } from '../../../chip-designer/src/index.ts'
import { apply as workloadPlugin } from '../../../workload-integration/src/index.ts'
import { apply as verifyPlugin } from '../../../verify-runner/src/index.ts'

describe.each([
  ['ball', ballRepo],
  ['chip', chipRepo],
  ['workload', workloadRepo],
] as const)('%s checkout resolution', (_name, resolveRepoPath) => {
  it('uses the caller session and propagates the environment error unchanged', () => {
    const error = new Error('environment A component origin mismatch')
    const ensureComponent = vi.fn(() => {
      throw error
    })
    const ctx = { envBuilder: { store: { ensureComponent } } }
    expect(() => resolveRepoPath(ctx as never, 'session-A')).toThrow(error)
    expect(ensureComponent).toHaveBeenCalledWith('buckyball', 'session-A')
  })

  it('resolves different calling sessions independently', () => {
    const ensureComponent = vi.fn((_name: string, sessionId: string) => `/env/${sessionId}/buckyball`)
    const ctx = { envBuilder: { store: { ensureComponent } } }
    expect(resolveRepoPath(ctx as never, 'session-A')).toBe('/env/session-A/buckyball')
    expect(resolveRepoPath(ctx as never, 'session-B')).toBe('/env/session-B/buckyball')
  })
})

describe.each([
  ['ball', ballPlugin, 'buckyball_ball_audit', { ball: 'relu', core: 'toy' }, '{"result":"ACCEPT"}'],
  ['chip', chipPlugin, 'buckyball_chip_audit', { chip: 'toy' }, '{"result":"ACCEPT"}'],
  ['workload', workloadPlugin, 'buckyball_workload_audit', { model: 'Toy' }, '# audit\nresult: ACCEPT'],
  ['verify', verifyPlugin, 'buckyball_bbdev_status', { taskId: 'task-a' }, '{"state":"success"}'],
] as const)('%s result contract', (_name, apply, toolName, args, accepted) => {
  function load() {
    let handle!: (exec: unknown, result: unknown) => void
    const ctx = {
      tools: { register: vi.fn() },
      systemPrompt: { section: vi.fn() },
      on: (_event: string, callback: typeof handle) => {
        handle = callback
      },
      envBuilder: { store: { ensureComponent: vi.fn(() => '/checkout/buckyball') } },
    }
    apply(ctx as never, { fetchTimeoutMs: 1000 })
    const prepend = vi.fn()
    const exec = { name: toolName, arguments: args, agent: { id: 'session-a', inbox: { prepend } } }
    return { handle, exec, prepend, ctx }
  }

  it('uses the canonical result value, independently of rendered text', () => {
    const { handle, exec, prepend } = load()
    handle(exec, { isError: false, value: accepted, content: [{ type: 'text', text: 'presentation only' }] })
    expect(prepend).toHaveBeenCalled()
  })

  it('rejects malformed successful results', () => {
    const { handle, exec, prepend } = load()
    expect(() => handle(exec, { isError: false, value: 'invalid', content: [] })).toThrow()
    expect(prepend).not.toHaveBeenCalled()
    expect(() => handle(exec, { isError: false, value: '{}', content: [] })).toThrow()
  })

  it('does not resolve a checkout for unrelated bash results', () => {
    const { handle, exec, prepend, ctx } = load()
    handle({ ...exec, name: 'bash', arguments: { command: 'pwd' } }, { isError: false, value: '/tmp', content: [] })
    expect(prepend).not.toHaveBeenCalled()
    expect(ctx.envBuilder.store.ensureComponent).not.toHaveBeenCalled()
  })
})
