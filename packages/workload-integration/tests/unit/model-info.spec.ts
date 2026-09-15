import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineModelInfoTool } from '../../src/tools/model-info.ts'

const { fetch, destroy } = vi.hoisted(() => ({ fetch: vi.fn(), destroy: vi.fn() }))
vi.mock('undici', () => {
  class Dispatcher {
    destroy = destroy
  }
  return { fetch, EnvHttpProxyAgent: Dispatcher, ProxyAgent: Dispatcher, Socks5ProxyAgent: Dispatcher }
})

describe('model-info connection ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
      vi.stubEnv(name, '')
    }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    [200, '{"siblings":[{"rfilename":"config.json"}]}', undefined],
    [200, 'invalid-json', 'Unexpected token'],
    [401, '', 'Authentication required'],
  ])('releases its dispatcher after HTTP %s with %s', async (status, body, error) => {
    fetch.mockResolvedValue({ status, ok: status === 200, text: async () => body })
    const tool = defineModelInfoTool({ fetchTimeoutMs: 1000 })
    const execution = tool.execute({ model: 'example/model' }, { signal: new AbortController().signal } as never)
    if (error) await expect(execution).rejects.toThrow(error)
    else await expect(execution).resolves.toContain('files: config.json')
    expect(destroy).toHaveBeenCalledOnce()
  })
})
