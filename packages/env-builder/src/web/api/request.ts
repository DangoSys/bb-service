import type { IncomingMessage, ServerResponse } from 'node:http'
import { PATH } from '../../constants.ts'
import type { EnvStore } from '../../service/store.ts'
import { HttpError, readJson, write } from '../libs/http.ts'

export async function handleRequest(store: EnvStore, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url!, 'http://local')
  const path = url.pathname
  const method = req.method
  const json = 'application/json; charset=utf-8'
  const plain = 'text/plain; charset=utf-8'

  if (method === 'GET' && path === `${PATH}/environments`) {
    write(res, 200, json, JSON.stringify(store.list()))
    return
  }
  if (method === 'GET' && path === `${PATH}/selected`) {
    const env = store.selected()
    const repo = store.selectedRepo()
    write(
      res,
      200,
      json,
      JSON.stringify(env ? { id: env.id, repo, running: env.running, sessionIds: env.sessionIds } : null),
    )
    return
  }
  if (method === 'POST' && path === `${PATH}/selected-repo`) {
    const body = await readJson<{ env?: string; repo?: string }>(req)
    if (!body.env) throw new HttpError('env-builder: missing env', 400)
    if (!body.repo) throw new HttpError('env-builder: missing repo', 400)
    write(res, 200, json, JSON.stringify({ repo: store.selectRepo(body.env, body.repo) }))
    return
  }
  const m = path.match(
    new RegExp(
      `^${PATH}/environments/([^/]+)(?:/(components|component-status|component-session|sessions|reset|select|running|rename))?$`,
    ),
  )
  if (!m) throw new HttpError(`env-builder: bad path ${path}`, 404)
  const id = decodeURIComponent(m[1]!)
  const action = m[2]

  if (method === 'DELETE' && !action) {
    store.delete(id)
    write(res, 200, plain, `deleted ${id}`)
    return
  }
  if (method === 'POST' && action === 'select') {
    write(res, 200, json, JSON.stringify(store.select(id)))
    return
  }
  if (method === 'POST' && action === 'reset') {
    store.reset(id)
    write(res, 200, plain, `reset ${id}`)
    return
  }
  if (method === 'POST' && action === 'running') {
    const body = await readJson<{ running?: boolean }>(req)
    if (typeof body.running !== 'boolean') throw new HttpError('env-builder: running must be boolean', 400)
    write(res, 200, json, JSON.stringify(store.setRunning(id, body.running)))
    return
  }
  if (method === 'DELETE' && action === 'components') {
    const body = await readJson<{ repo?: string }>(req)
    if (!body.repo) throw new HttpError('env-builder: missing repo', 400)
    store.removeComponent(id, body.repo)
    write(res, 200, plain, `removed ${body.repo}`)
    return
  }
  if (method === 'POST' && action === 'component-status') {
    const body = await readJson<{ repo?: string; status?: unknown }>(req)
    if (!body.repo) throw new HttpError('env-builder: missing repo', 400)
    write(res, 200, json, JSON.stringify(store.setComponentStatus(id, body.repo, body.status)))
    return
  }
  if (method === 'POST' && action === 'rename') {
    const body = await readJson<{ id?: string }>(req)
    if (!body.id) throw new HttpError('env-builder: missing new environment id', 400)
    write(res, 200, json, JSON.stringify(store.rename(id, body.id)))
    return
  }
  if (method === 'POST' && action === 'component-session') {
    const body = await readJson<{ repo?: string; sessionId?: string }>(req)
    if (!body.repo) throw new HttpError('env-builder: missing repo', 400)
    if (!body.sessionId) throw new HttpError('env-builder: missing session id', 400)
    write(res, 200, json, JSON.stringify(store.bindComponentSession(id, body.repo, body.sessionId)))
    return
  }
  if (method === 'POST' && action === 'sessions') {
    const body = await readJson<{ sessionId?: string }>(req)
    if (!body.sessionId) throw new HttpError('env-builder: missing session id', 400)
    write(res, 200, json, JSON.stringify(store.attachSession(id, body.sessionId)))
    return
  }
  if (method === 'DELETE' && action === 'sessions') {
    const body = await readJson<{ sessionId?: string }>(req)
    if (!body.sessionId) throw new HttpError('env-builder: missing session id', 400)
    write(res, 200, json, JSON.stringify(store.detachSession(id, body.sessionId)))
    return
  }

  throw new HttpError(`env-builder: bad path ${path}`, 404)
}
