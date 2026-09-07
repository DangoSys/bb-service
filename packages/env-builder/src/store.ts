import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nextProjectId } from './ids.ts'
import { parseRepoRef } from './parse.ts'
import type { EnvManifest, EnvRecord } from './types.ts'
import { cloneRepo, resetRepo } from './git.ts'

export class EnvStore {
  constructor(readonly root: string) {}

  private manifestPath(): string {
    return join(this.root, 'manifest.json')
  }

  private projectDirs(): string[] {
    if (!existsSync(this.root)) return []
    return readdirSync(this.root, { withFileTypes: true })
      .filter(e => e.isDirectory() && /^project\d+$/.test(e.name))
      .map(e => e.name)
  }

  load(): EnvManifest {
    const path = this.manifestPath()
    const dirs = this.projectDirs()
    if (!existsSync(path)) {
      if (dirs.length > 0) {
        throw new Error(`env-builder: project dirs exist without manifest under ${this.root}`)
      }
      return { version: 1, environments: [] }
    }
    const raw = JSON.parse(readFileSync(path, 'utf8')) as EnvManifest
    if (raw.version !== 1 || !Array.isArray(raw.environments)) {
      throw new Error(`env-builder: invalid manifest at ${path}`)
    }
    for (const env of raw.environments) {
      if (typeof env.running !== 'boolean') {
        throw new Error(`env-builder: environment ${env.id} missing boolean running`)
      }
    }
    return raw
  }

  private save(manifest: EnvManifest): void {
    mkdirSync(this.root, { recursive: true })
    writeFileSync(this.manifestPath(), `${JSON.stringify(manifest, null, 2)}\n`)
  }

  list(): EnvRecord[] {
    return this.load().environments
  }

  get(id: string): EnvRecord {
    const env = this.load().environments.find(e => e.id === id)
    if (!env) throw new Error(`env-builder: unknown environment ${id}`)
    return env
  }

  create(): EnvRecord {
    const manifest = this.load()
    const id = nextProjectId(manifest.environments.map(e => e.id))
    const path = join(this.root, id)
    mkdirSync(path, { recursive: true })
    const env: EnvRecord = { id, path, components: [], running: false }
    manifest.environments.push(env)
    this.save(manifest)
    return env
  }

  delete(id: string): void {
    const manifest = this.load()
    const idx = manifest.environments.findIndex(e => e.id === id)
    if (idx < 0) throw new Error(`env-builder: unknown environment ${id}`)
    const env = manifest.environments[idx]
    rmSync(env.path, { recursive: true, force: true })
    manifest.environments.splice(idx, 1)
    if (manifest.selectedId === id) {
      delete manifest.selectedId
      delete manifest.selectedRepoRef
    }
    this.save(manifest)
  }

  select(id: string): EnvRecord {
    const manifest = this.load()
    const env = manifest.environments.find(e => e.id === id)
    if (!env) throw new Error(`env-builder: unknown environment ${id}`)
    if (manifest.selectedId !== id) delete manifest.selectedRepoRef
    manifest.selectedId = id
    this.save(manifest)
    return env
  }

  selected(): EnvRecord | undefined {
    const manifest = this.load()
    if (!manifest.selectedId) return undefined
    const env = manifest.environments.find(e => e.id === manifest.selectedId)
    if (!env) throw new Error(`env-builder: selected environment missing ${manifest.selectedId}`)
    return env
  }

  selectRepo(ref: string): string {
    const env = this.selected()
    if (!env) throw new Error('env-builder: no environment selected')
    const comp = env.components.find(c => `${c.owner}/${c.repo}` === ref)
    if (!comp) throw new Error(`env-builder: environment ${env.id} has no component ${ref}`)
    const manifest = this.load()
    manifest.selectedRepoRef = ref
    this.save(manifest)
    return ref
  }

  selectedRepo(): string | undefined {
    const manifest = this.load()
    if (!manifest.selectedRepoRef) return undefined
    const env = this.selected()
    if (!env) throw new Error(`env-builder: selectedRepoRef set without selected environment`)
    const comp = env.components.find(c => `${c.owner}/${c.repo}` === manifest.selectedRepoRef)
    if (!comp) throw new Error(`env-builder: selected repository missing ${manifest.selectedRepoRef}`)
    return manifest.selectedRepoRef
  }

  componentPath(name: string): string {
    const env = this.selected()
    if (!env) throw new Error('env-builder: no environment selected')
    const comp = env.components.find(c => c.repo === name)
    if (!comp) throw new Error(`env-builder: environment ${env.id} has no component ${name}`)
    return join(env.path, comp.dir)
  }

  ensureComponent(name: string): string {
    const repo = this.selectedRepo()
    if (repo === undefined) throw new Error('env-builder: no repository selected')
    if (repo.split('/')[1] !== name) throw new Error(`env-builder: selected repository is ${repo}, not */${name}`)
    const dir = this.componentPath(name)
    if (!existsSync(join(dir, '.git'))) throw new Error(`env-builder: component not cloned: ${name}`)
    return dir
  }

  addComponent(envId: string, ref: string): string {
    const parsed = parseRepoRef(ref)
    const manifest = this.load()
    const env = manifest.environments.find(e => e.id === envId)
    if (!env) throw new Error(`env-builder: unknown environment ${envId}`)
    if (env.components.some(c => c.dir === parsed.dir)) {
      throw new Error(`env-builder: duplicate component dir ${parsed.dir} in ${envId}`)
    }
    const dir = join(env.path, parsed.dir)
    cloneRepo(parsed.url, dir)
    env.components.push(parsed)
    this.save(manifest)
    return dir
  }

  setRunning(id: string, running: boolean): EnvRecord {
    if (typeof running !== 'boolean') throw new Error('env-builder: running must be boolean')
    const manifest = this.load()
    const env = manifest.environments.find(e => e.id === id)
    if (!env) throw new Error(`env-builder: unknown environment ${id}`)
    env.running = running
    this.save(manifest)
    return env
  }

    reset(envId: string): void {
    const env = this.get(envId)
    for (const c of env.components) {
      resetRepo(join(env.path, c.dir))
    }
  }
}
