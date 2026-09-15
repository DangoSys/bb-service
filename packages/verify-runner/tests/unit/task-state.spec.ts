import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineBbdevStatusTool } from '../../src/tools/bbdev-status.ts'
import { defineBbdevCancelTool } from '../../src/tools/bbdev-cancel.ts'

describe('bbdev task state', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'bbdev-state-'))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })
  function exec(cwd = root) {
    return { signal: new AbortController().signal, agent: { session: { header: { cwd } } } } as never
  }

  it('rejects status and cancellation of a task that was never submitted', async () => {
    const config = { taskDir: root }
    await expect(defineBbdevStatusTool(config).execute({ taskId: 'missing' }, exec())).rejects.toMatchObject({
      code: 'ENOENT',
    })
    await expect(defineBbdevCancelTool(config).execute({ taskId: 'missing' }, exec())).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('rejects a missing log instead of returning an empty tail for a successful task', async () => {
    await writeFile(
      join(root, 'finished.json'),
      JSON.stringify({ taskId: 'finished', exitCode: 0, logPath: join(root, 'missing.log'), repoPath: root }),
    )
    const tool = defineBbdevStatusTool({ taskDir: root })
    await expect(tool.execute({ taskId: 'finished' }, exec())).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects a vanished process without inventing a terminal state', async () => {
    await writeFile(
      join(root, 'orphan.json'),
      JSON.stringify({ taskId: 'orphan', pid: 2147483647, logPath: join(root, 'orphan.log'), repoPath: root }),
    )
    const tool = defineBbdevStatusTool({ taskDir: root })
    await expect(tool.execute({ taskId: 'orphan' }, exec())).rejects.toThrow('gone without a terminal record')
    expect(JSON.parse(await readFile(join(root, 'orphan.json'), 'utf8'))).not.toHaveProperty('exitCode')
  })

  it('returns a recorded terminal result with its actual log', async () => {
    await writeFile(join(root, 'finished.log'), 'line 1\nline 2\n')
    await writeFile(
      join(root, 'finished.json'),
      JSON.stringify({ taskId: 'finished', exitCode: 0, logPath: join(root, 'finished.log'), repoPath: root }),
    )
    const tool = defineBbdevStatusTool({ taskDir: root })
    const result = await tool.execute({ taskId: 'finished', tailLines: 1 }, exec())
    expect(JSON.parse(result)).toMatchObject({ state: 'success', exitCode: 0, logTail: 'line 2' })
  })

  it('rejects status from another repository', async () => {
    await writeFile(join(root, 'finished.log'), 'done\n')
    await writeFile(
      join(root, 'finished.json'),
      JSON.stringify({ taskId: 'finished', exitCode: 0, logPath: join(root, 'finished.log'), repoPath: root }),
    )
    await expect(
      defineBbdevStatusTool({ taskDir: root }).execute({ taskId: 'finished' }, exec('/other')),
    ).rejects.toThrow('belongs to another repository')
  })
})
