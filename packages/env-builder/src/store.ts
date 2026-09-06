import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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
      .filter((e) => e.isDirectory() && /^project\d+$/.test(e.name))
      .map((e) => e.name)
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
    const env = this.load().environments.find((e) => e.id === id)
    if (!env) throw new Error(`env-builder: unknown environment ${id}`)
    return env
  }

  create(): EnvRecord {
    const manifest = this.load()
    const id = nextProjectId(manifest.environments.map((e) => e.id))
    const path = join(this.root, id)
    mkdirSync(path, { recursive: true })
    const env: EnvRecord = { id, path, components: [] }
    manifest.environments.push(env)
    this.save(manifest)
    return env
  }

  delete(id: string): void {
    const manifest = this.load()
    const idx = manifest.environments.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`env-builder: unknown environment ${id}`)
    const env = manifest.environments[idx]
    rmSync(env.path, { recursive: true, force: true })
    manifest.environments.splice(idx, 1)
    this.save(manifest)
  }

  addComponent(envId: string, ref: string): string {
    const parsed = parseRepoRef(ref)
    const manifest = this.load()
    const env = manifest.environments.find((e) => e.id === envId)
    if (!env) throw new Error(`env-builder: unknown environment ${envId}`)
    if (env.components.some((c) => c.dir === parsed.dir)) {
      throw new Error(`env-builder: duplicate component dir ${parsed.dir} in ${envId}`)
    }
    const dir = join(env.path, parsed.dir)
    cloneRepo(parsed.url, dir)
    env.components.push(parsed)
    this.save(manifest)
    return dir
  }

  reset(envId: string): void {
    const env = this.get(envId)
    for (const c of env.components) {
      resetRepo(join(env.path, c.dir))
    }
  }
}
