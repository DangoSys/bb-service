import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export function cloneRepo(url: string, dir: string): void {
  if (existsSync(dir)) throw new Error(`env-builder: path exists ${dir}`)
  const r = spawnSync('git', ['clone', url, dir], { stdio: 'inherit' })
  if (r.status !== 0) {
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    throw new Error(`env-builder: git clone failed for ${url}`)
  }
}

export function resetRepo(dir: string): void {
  if (!existsSync(join(dir, '.git'))) throw new Error(`env-builder: not a git repo ${dir}`)
  for (const args of [
    ['reset', '--hard'],
    ['clean', '-fd'],
  ] as const) {
    const r = spawnSync('git', [...args], { cwd: dir, stdio: 'inherit' })
    if (r.status !== 0) {
      throw new Error(`env-builder: git ${args.join(' ')} failed in ${dir}`)
    }
  }
}
