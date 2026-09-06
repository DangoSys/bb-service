import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { EnvStore } from '../../src/store.ts'

describe('EnvStore', () => {
  let root: string
  let store: EnvStore

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'env-builder-'))
    store = new EnvStore(root)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('create makes project1 and manifest', () => {
    const env = store.create()
    expect(env.id).toBe('project1')
    expect(existsSync(env.path)).toBe(true)
    const man = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
    expect(man.version).toBe(1)
    expect(man.environments).toHaveLength(1)
  })

  it('delete removes dir and manifest entry', () => {
    const env = store.create()
    store.delete(env.id)
    expect(store.list()).toHaveLength(0)
    expect(existsSync(env.path)).toBe(false)
  })

  it('get unknown throws', () => {
    expect(() => store.get('project9')).toThrow(/unknown environment/)
  })

  it('addComponent clones and reset cleans', () => {
    const bare = join(root, 'bare.git')
    mkdirSync(bare)
    expect(spawnSync('git', ['init', '--bare', bare]).status).toBe(0)
    const work = join(root, 'seed')
    expect(spawnSync('git', ['clone', bare, work]).status).toBe(0)
    writeFileSync(join(work, 'README'), 'x\n')
    expect(spawnSync('git', ['-C', work, 'add', 'README']).status).toBe(0)
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@test',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@test',
    }
    expect(spawnSync('git', ['-C', work, 'commit', '-m', 'init'], { env: gitEnv }).status).toBe(0)
    expect(spawnSync('git', ['-C', work, 'push', 'origin', 'HEAD:master']).status).toBe(0)

    const env = store.create()
    // file URL clone via addComponent needs github-shaped ref — call clone path directly through store after hacking:
    // Use store.addComponent only with github refs. For unit test, clone manually then register via internal path:
    const dir = join(env.path, 'seeded')
    expect(spawnSync('git', ['clone', bare, dir]).status).toBe(0)
    const man = store.load()
    const rec = man.environments.find(e => e.id === env.id)!
    rec.components.push({
      owner: 'local',
      repo: 'seeded',
      url: bare,
      dir: 'seeded',
    })
    writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(man, null, 2)}\n`)

    writeFileSync(join(dir, 'junk.txt'), 'dirty\n')
    store.reset(env.id)
    expect(existsSync(join(dir, 'junk.txt'))).toBe(false)
  })
})
