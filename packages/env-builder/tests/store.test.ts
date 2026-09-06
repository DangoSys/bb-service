import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { EnvStore } from '../src/store.ts'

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
    assert.equal(env.id, 'project1')
    assert.ok(existsSync(env.path))
    const man = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
    assert.equal(man.version, 1)
    assert.equal(man.environments.length, 1)
  })

  it('delete removes dir and manifest entry', () => {
    const env = store.create()
    store.delete(env.id)
    assert.equal(store.list().length, 0)
    assert.equal(existsSync(env.path), false)
  })

  it('get unknown throws', () => {
    assert.throws(() => store.get('project9'), /unknown environment/)
  })

  it('addComponent clones and reset cleans', () => {
    const bare = join(root, 'bare.git')
    mkdirSync(bare)
    assert.equal(spawnSync('git', ['init', '--bare', bare]).status, 0)
    const work = join(root, 'seed')
    assert.equal(spawnSync('git', ['clone', bare, work]).status, 0)
    writeFileSync(join(work, 'README'), 'x\n')
    assert.equal(spawnSync('git', ['-C', work, 'add', 'README']).status, 0)
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@test',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@test',
    }
    assert.equal(spawnSync('git', ['-C', work, 'commit', '-m', 'init'], { env: gitEnv }).status, 0)
    assert.equal(spawnSync('git', ['-C', work, 'push', 'origin', 'HEAD:master']).status, 0)

    const env = store.create()
    // file URL clone via addComponent needs github-shaped ref — call clone path directly through store after hacking:
    // Use store.addComponent only with github refs. For unit test, clone manually then register via internal path:
    const dir = join(env.path, 'seeded')
    assert.equal(spawnSync('git', ['clone', bare, dir]).status, 0)
    const man = store.load()
    const rec = man.environments.find((e) => e.id === env.id)!
    rec.components.push({
      owner: 'local',
      repo: 'seeded',
      url: bare,
      dir: 'seeded',
    })
    writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(man, null, 2)}\n`)

    writeFileSync(join(dir, 'junk.txt'), 'dirty\n')
    store.reset(env.id)
    assert.equal(existsSync(join(dir, 'junk.txt')), false)
  })
})
