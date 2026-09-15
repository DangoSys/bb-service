import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchBbdevTask, readTaskRecord } from '../../src/tools/bbdev-common.ts'

describe('bbdev launch', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'bbdev-launch-'))
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })

  it('fails when bbdev is absent even when nix is available', async () => {
    await symlink('/bin/true', join(root, 'nix'))
    vi.stubEnv('PATH', root)
    const taskDir = join(root, 'tasks')
    await expect(
      launchBbdevTask({ repoPath: root, taskDir }, { command: 'config', operation: 'install', args: '' }),
    ).rejects.toMatchObject({ code: 'ENOENT', path: 'bbdev' })
    expect(await readdir(taskDir)).toEqual([])
  })

  it('launches an explicit runner with one intact sub-argument and persists its terminal state', async () => {
    const taskDir = join(root, 'tasks')
    const { record } = await launchBbdevTask(
      { repoPath: root, taskDir, bbdevRunner: '/bin/true' },
      { command: 'workload', operation: 'build', args: '--chip toy --model LeNet' },
    )
    expect(record.argv).toEqual(['workload', '--build', '--chip toy --model LeNet'])
    await expect.poll(async () => (await readTaskRecord(taskDir, record.taskId))?.exitCode).toBe(0)
  })
})
