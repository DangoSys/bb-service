import { mkdtempSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { EnvStore } from '../../src/service/store.ts'
import { handleRequest } from '../../src/web/api/request.ts'

let root: string
let store: EnvStore

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'env-builder-http-'))
  store = new EnvStore(root)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

async function request(method: string, path: string, body?: unknown) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method,
    url: `/integrations/env-builder${path}`,
  }) as IncomingMessage
  const response = { status: 0, type: '', body: '' }
  const res = {
    writeHead(status: number, headers: Record<string, string>) {
      response.status = status
      response.type = headers['content-type']
    },
    end(text: string) {
      response.body = text
    },
  } as ServerResponse
  await handleRequest(store, req, res)
  return response.type.startsWith('application/json') ? JSON.parse(response.body) : response.body
}

it('addresses environment selection and preserves session ownership through HTTP', async () => {
  const a = store.create()
  const b = store.create()
  store.planComponent(a.id, 'acme/widget')
  expect(await request('GET', '/environments')).toHaveLength(2)
  expect(await request('GET', '/selected')).toBeNull()
  await request('POST', `/environments/${b.id}/select`)
  await request('POST', '/selected-repo', { env: a.id, repo: 'acme/widget' })
  expect(await request('GET', '/selected')).toMatchObject({ id: a.id, repo: 'acme/widget' })
  await expect(request('POST', '/selected-repo', { repo: 'acme/widget' })).rejects.toMatchObject({ status: 400 })

  await request('POST', `/environments/${b.id}/sessions`, { sessionId: 'worker' })
  await expect(request('POST', `/environments/${b.id}/rename`, { id: 'new name' })).rejects.toThrow(/bound sessions/)
  await request('DELETE', `/environments/${b.id}/sessions`, { sessionId: 'worker' })
  await request('POST', `/environments/${b.id}/rename`, { id: 'new name' })
  expect(await request('POST', '/environments/new%20name/running', { running: true })).toMatchObject({ running: true })
  expect(await request('POST', '/environments/new%20name/reset')).toBe('reset new name')
  expect(await request('DELETE', '/environments/new%20name')).toBe('deleted new name')
  await expect(request('PATCH', '/environments/project1')).rejects.toMatchObject({ status: 404 })
})

it('routes component state, bindings and deletion to the addressed environment', async () => {
  const env = store.create()
  store.planComponent(env.id, 'acme/widget')
  expect(
    await request('POST', `/environments/${env.id}/component-status`, { repo: 'acme/widget', status: 'modified' }),
  ).toMatchObject({ status: 'modified' })
  expect(
    await request('POST', `/environments/${env.id}/component-session`, { repo: 'acme/widget', sessionId: 'worker' }),
  ).toMatchObject({ sessionId: 'worker' })
  await expect(request('DELETE', `/environments/${env.id}`)).rejects.toThrow(/bound sessions/)
  await request('DELETE', `/environments/${env.id}/components`, { repo: 'acme/widget' })
  expect(store.get(env.id)).toMatchObject({ components: [], sessionIds: [] })
})
