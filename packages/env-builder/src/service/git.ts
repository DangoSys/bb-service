import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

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

export function remoteOriginUrl(dir: string): string {
  const r = spawnSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`env-builder: git remote get-url origin failed in ${dir}`)
  const url = (r.stdout || '').trim()
  if (!url) throw new Error(`env-builder: empty origin remote in ${dir}`)
  return url
}
