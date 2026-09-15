import { Context } from '@deepseek-ai/cordis'
import { beforeEach, expect, it, vi } from 'vitest'
import EnvBuilder from '../../src/index.ts'

let ctx: Context
let builder: EnvBuilder

beforeEach(() => {
  ctx = new Context()
  ctx.provide('tools', { register: () => {} } as never)
  ctx.provide('webServer', { register: () => () => {} } as never)
  builder = new EnvBuilder(ctx)
  vi.spyOn(builder.store, 'list').mockReturnValue([
    { id: 'project1', path: '/unused', components: [], running: false, sessionIds: ['env-worker'] },
  ])
})

it('does not inject environment installation steps into unrelated clone sessions', () => {
  const prepend = vi.fn()
  ctx.emit(
    'tools/result',
    {
      name: 'bash',
      arguments: { command: 'git clone https://github.com/acme/widget.git' },
      agent: { id: 'ordinary-session', inbox: { prepend } },
    } as never,
    { isError: false } as never,
  )
  expect(prepend).not.toHaveBeenCalled()
})

it('injects build guidance after a clone in an environment-bound session', () => {
  const prepend = vi.fn()
  ctx.emit(
    'tools/result',
    {
      name: 'bash',
      arguments: { command: 'git clone https://github.com/acme/widget.git' },
      agent: { id: 'env-worker', inbox: { prepend } },
    } as never,
    { isError: false } as never,
  )
  expect(prepend).toHaveBeenCalledOnce()
  expect(JSON.stringify(prepend.mock.calls[0])).toContain('env_register_component')
})

it('injects verification with the target environment, canonical repository and actual caller binding', () => {
  const prepend = vi.fn()
  ctx.emit(
    'tools/result',
    {
      name: 'env_register_component',
      arguments: { env: 'project2', repo: 'https://github.com/acme/widget.git' },
      agent: { id: 'install-worker', inbox: { prepend } },
    } as never,
    { isError: false } as never,
  )
  const prompt = prepend.mock.calls[0][1].content[0].text
  expect(prompt).toContain('env_select_repo({ env: "project2", repo: "acme/widget" })')
  expect(prompt).toContain('env_attach_session({ env: "project2", sessionId: "install-worker" })')
  expect(prompt).toContain('env_ensure_component({ name: "widget" })')
  expect(prompt).not.toContain('env_select({')
})
